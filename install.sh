#!/usr/bin/env bash
# JUUG SHOP — установка бота на сервер (Ubuntu 22.04 / 24.04, Debian 11/12).
# Запуск от root:  bash install.sh
set -e

REPO="https://github.com/zomplyda-lab/juggshop.git"
DIR="/opt/juggshop"
SERVICE="juggshop"

if [ "$(id -u)" -ne 0 ]; then
  echo "Запусти скрипт от root (в консоли сервера ты уже root)."
  exit 1
fi

echo
echo "=== JUUG SHOP: установка бота ==="
echo

# 1. Токен. Вводится скрыто, нигде не сохраняется, кроме config.json на этом сервере.
if [ -f "$DIR/bot/config.json" ]; then
  echo "Бот уже установлен. Ключ и пароли оставляю как есть, обновляю только файлы."
  KEEP_CONFIG=1
else
  KEEP_CONFIG=0
  echo "Вставь ключ бота от @BotFather (поле API Token) и нажми Enter."
  echo "Вводимые символы не видны, это нормально."
  read -rsp "Ключ бота: " BOT_TOKEN </dev/tty
  echo
  if ! echo "$BOT_TOKEN" | grep -Eq '^[0-9]{6,}:[A-Za-z0-9_-]{30,}$'; then
    echo "Это не похоже на ключ бота (должно быть вида 123456789:AAAA...). Запусти скрипт снова."
    exit 1
  fi
fi

# 2. Пакеты и часовой пояс (чтобы заказы и смены считались по местному времени)
export DEBIAN_FRONTEND=noninteractive
echo "Устанавливаю пакеты..."
apt-get update -y >/dev/null
apt-get install -y python3 git ca-certificates >/dev/null
timedatectl set-timezone Asia/Yekaterinburg || true

# 3. Файлы бота
mkdir -p "$DIR"
if [ -d "$DIR/repo/.git" ]; then
  git -C "$DIR/repo" pull --ff-only
else
  rm -rf "$DIR/repo"
  git clone --depth 1 "$REPO" "$DIR/repo"
fi

mkdir -p "$DIR/bot/images" "$DIR/bot/data"
cp "$DIR/repo/bot.py" "$DIR/repo/catalog.json" "$DIR/repo/zones.json" "$DIR/bot/"
cp "$DIR/repo/"*.jpg "$DIR/repo/"*.png "$DIR/bot/images/"

# 4. Настройки (создаются один раз; при обновлении не трогаются)
if [ "$KEEP_CONFIG" -eq 0 ]; then
  ADMIN_PW="jugg-$(tr -dc '0-9' </dev/urandom | head -c 6)"
  COURIER_PW="kurier-$(tr -dc '0-9' </dev/urandom | head -c 6)"
  BOT_TOKEN="$BOT_TOKEN" ADMIN_PW="$ADMIN_PW" COURIER_PW="$COURIER_PW" python3 - <<'PY'
import json, os
cfg = {
    "bot_token": os.environ["BOT_TOKEN"],
    "webapp_url": "https://zomplyda-lab.github.io/juggshop/",
    "admin_password": os.environ["ADMIN_PW"],
    "courier_password": os.environ["COURIER_PW"],
    "courier_per_item": 100,
    "courier_shift_fee": 600,
    "admin_ids": [],
    "orders_chat_id": "",
    "proxy": "",
    "shop": {
        "name": "JUUG SHOP",
        "tagline": "Жидкости · одноразки · поды · снюс · расходники",
        "pickup_contact": "Juug_shopp",
        "delivery_contact": "juug_delivery",
        "reviews_url": "https://t.me/+kWxgCPHBziswYWMy",
        "announcement": ""
    }
}
with open("/opt/juggshop/bot/config.json", "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, indent=2)
PY
  chmod 600 "$DIR/bot/config.json"
fi

# 5. Автозапуск: бот стартует сам при включении сервера и перезапускается при сбое
cat > /etc/systemd/system/$SERVICE.service <<EOF
[Unit]
Description=JUUG SHOP Telegram bot
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=$DIR/bot
ExecStart=/usr/bin/python3 -u $DIR/bot/bot.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# 6. Команда обновления: juggshop-update
cat > /usr/local/bin/juggshop-update <<'EOF'
#!/usr/bin/env bash
set -e
D=/opt/juggshop
git -C $D/repo pull --ff-only
cp $D/repo/bot.py $D/repo/catalog.json $D/repo/zones.json $D/bot/
cp $D/repo/*.jpg $D/repo/*.png $D/bot/images/
systemctl restart juggshop
echo "Бот обновлён и перезапущен."
EOF
chmod +x /usr/local/bin/juggshop-update

systemctl daemon-reload
systemctl enable $SERVICE >/dev/null 2>&1
systemctl restart $SERVICE
sleep 4

echo
if systemctl is-active --quiet $SERVICE; then
  echo "=== Готово: бот запущен ==="
  echo "Последние строки журнала:"
  journalctl -u $SERVICE -n 6 --no-pager | sed 's/^/   /'
else
  echo "=== Бот не запустился. Пришли разработчику этот текст: ==="
  journalctl -u $SERVICE -n 30 --no-pager
  exit 1
fi

if [ "$KEEP_CONFIG" -eq 0 ]; then
  echo
  echo "ЗАПИШИ ПАРОЛИ (они нужны один раз):"
  echo "  Админ:   /admin   $ADMIN_PW"
  echo "  Курьеры: /courier $COURIER_PW"
  echo "Отправь боту в Telegram:  /admin $ADMIN_PW"
  echo "Пароли лежат в файле $DIR/bot/config.json и там же меняются."
fi
echo
echo "Полезное:"
echo "  Статус бота:       systemctl status juggshop"
echo "  Журнал:            journalctl -u juggshop -f   (выход: Ctrl+C)"
echo "  Обновить бота:     juggshop-update"
