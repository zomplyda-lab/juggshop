#!/usr/bin/env bash
# JUUG SHOP — обновление бота одной командой:  juggshop-update
# При первом запуске ещё настраивает прямую связь с кабинетом курьера (https через Caddy), чтобы кабинет не закрывался.
D="${JUGG_DIR:-/opt/juggshop}"
PORT=8099
CF="${JUGG_CADDY:-/etc/caddy/Caddyfile}"
[ "$(id -u)" -eq 0 ] || { echo "Запусти от root."; exit 1; }

echo "=== 1/3. Обновляю бота ==="
python3 -m py_compile "$D/repo/bot.py" || { echo "❌ В новой версии ошибка, старый бот продолжает работать. Пришли этот текст разработчику."; exit 1; }
rm -rf "$D/bot/data.bak"; cp -r "$D/bot/data" "$D/bot/data.bak"      # заказы и клиенты — запасная копия
systemctl stop juggshop
cp "$D/repo/bot.py" "$D/repo/catalog.json" "$D/repo/zones.json" "$D/bot/"
mkdir -p "$D/bot/images"; cp "$D/repo/"*.jpg "$D/repo/"*.png "$D/bot/images/" 2>/dev/null
systemctl start juggshop
printf '#!/usr/bin/env bash\ngit -C %s/repo pull --ff-only && exec bash %s/repo/update.sh\n' "$D" "$D" > /usr/local/bin/juggshop-update
chmod +x /usr/local/bin/juggshop-update

setcfg() { python3 - "$D/bot/config.json" "$1" <<'PY'
import json, os, sys
p, url = sys.argv[1:3]
c = json.load(open(p, encoding="utf-8-sig"))
c["api_url"] = url
t = p + ".tmp"
with open(t, "w", encoding="utf-8") as f:
    json.dump(c, f, ensure_ascii=False, indent=2)
os.chmod(t, os.stat(p).st_mode & 0o777)
os.replace(t, p)
PY
}
getcfg() { python3 -c "import json,sys;print(json.load(open(sys.argv[1],encoding='utf-8-sig')).get('api_url',''))" "$D/bot/config.json"; }
ping_api() { curl -fsS -m 8 "$1/api/ping" 2>/dev/null | grep -q '"ok":1'; }
fail_api() { echo "⚠️ $1"; API=""; }

echo "=== 2/3. Связь с кабинетом курьера ==="
sleep 4
API="$(getcfg)"
if [ -n "$API" ] && ping_api "$API"; then
  echo "Уже настроена: $API"
else
  API=""
  IP="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
  case "$IP" in ""|10.*|127.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) IP="$(curl -4 -fsS -m 10 https://api.ipify.org 2>/dev/null)";; esac
  BUSY="$(ss -ltnpH '( sport = :80 or sport = :443 )' 2>/dev/null | grep -v caddy)"
  if ! echo "$IP" | grep -Eq '^[0-9]+(\.[0-9]+){3}$'; then fail_api "Не смог узнать адрес сервера."
  elif [ -n "$BUSY" ]; then fail_api "Порты 80/443 уже занял другой сайт на этом сервере, его не трогаю:"; echo "$BUSY"
  elif command -v caddy >/dev/null && [ -f "$CF" ] && ! grep -qE "JUUG SHOP|The Caddyfile is an easy way" "$CF"; then
    fail_api "На сервере уже есть Caddy с другим сайтом, его настройки не трогаю."
  else
    if ! command -v caddy >/dev/null; then
      echo "Ставлю веб-сервер Caddy (1–2 минуты)..."
      export DEBIAN_FRONTEND=noninteractive
      apt-get update -qq >/dev/null 2>&1
      apt-get install -y -qq curl gpg debian-keyring debian-archive-keyring apt-transport-https >/dev/null 2>&1 || apt-get install -y -qq curl gpg >/dev/null 2>&1
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg &&
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list || rm -f /etc/apt/sources.list.d/caddy-stable.list
      chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list 2>/dev/null
      apt-get update -qq >/dev/null 2>&1
      apt-get install -y -qq caddy >/tmp/caddy-install.log 2>&1
    fi
    if ! command -v caddy >/dev/null; then fail_api "Caddy не установился:"; tail -5 /tmp/caddy-install.log
    else
      N="$(echo "$IP" | tr . -)"
      if [ -f "$CF" ] && ! grep -q "JUUG SHOP" "$CF"; then cp "$CF" "$CF.before-juug"; fi
      cat > "$CF" <<CADDY
# JUUG SHOP: наружу открыт только адрес кабинета курьера
$N.sslip.io, $N.nip.io {
	handle /api/* {
		reverse_proxy 127.0.0.1:$PORT
	}
	handle {
		respond 404
	}
}
CADDY
      if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
      systemctl enable caddy >/dev/null 2>&1
      systemctl restart caddy
      echo "Жду сертификат безопасности (до 2 минут)..."
      for i in $(seq 1 ${JUGG_TRIES:-24}); do
        for H in sslip.io nip.io; do if ping_api "https://$N.$H"; then API="https://$N.$H"; break 2; fi; done
        sleep 5
      done
      if [ -n "$API" ]; then setcfg "$API"; systemctl restart juggshop; sleep 4; echo "Готово: $API"
      else fail_api "Адрес пока не отвечает. Последние строки журнала:"; journalctl -u caddy -n 8 --no-pager 2>/dev/null | cut -c1-400; fi
    fi
  fi
fi

echo "=== 3/3. Проверка ==="
if systemctl is-active --quiet juggshop; then
  journalctl -u juggshop -n 3 --no-pager
  echo
  echo "✅ Бот обновлён и работает."
  if [ -n "$API" ]; then echo "✅ Кабинет курьера больше не закрывается после отметки."
  else echo "⚠️ Кабинет работает, но пока закрывается, как раньше. Пришли разработчику весь этот текст."; fi
  echo "Теперь нажми /start в боте."
else
  echo "❌ Бот не запустился. Пришли разработчику этот текст:"
  journalctl -u juggshop -n 30 --no-pager
  exit 1
fi
