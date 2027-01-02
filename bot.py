# -*- coding: utf-8 -*-
"""
JUUG SHOP — Telegram-бот магазина + данные для Mini App (витрина, админка, кабинет курьера).
Чистый Python 3.8+, без сторонних библиотек.  Запуск: python bot.py  (или start.bat)
"""
import base64
import hashlib
import hmac
import html
import json
import math
import mimetypes
import os
import re
import secrets
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, "data")
IMAGES = os.path.join(BASE, "images")
os.makedirs(DATA, exist_ok=True)

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass


# ───────────────────────── хранилище ─────────────────────────
def load_json(path, default):
    try:
        with open(path, encoding="utf-8-sig") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


CONFIG = load_json(os.path.join(BASE, "config.json"), {})
TOKEN = (CONFIG.get("bot_token") or "").strip()
SHOP = CONFIG.get("shop", {})
SHOP_NAME = SHOP.get("name", "JUUG SHOP")
PER_ITEM = int(CONFIG.get("courier_per_item", 100))     # курьеру с каждой проданной штуки
SHIFT_FEE = int(CONFIG.get("courier_shift_fee", 600))   # курьеру за выход (смену)
RESULTS_HOUR = int(CONFIG.get("top_results_hour", 12))    # во сколько (по часам сервера) 1-го числа разослать итоги месяца
GHETTO_SUM = int(CONFIG.get("ghetto_theme_sum", 30000))
GHETTO_DISCOUNT = int(CONFIG.get("ghetto_discount", 5))    # скидка в % на все заказы тем, кому открыта «Гетто ЧБ» (0 — выключить)   # тема «Гетто ЧБ» открывается за столько ₽ доставленных покупок

STATE_PATH = os.path.join(DATA, "state.json")
ORDERS_PATH = os.path.join(DATA, "orders.json")
STOCK_PATH = os.path.join(DATA, "stock.json")
FILEIDS_PATH = os.path.join(DATA, "file_ids.json")

STATE = load_json(STATE_PATH, {})
STATE.setdefault("users", {})
STATE.setdefault("admins", [])
STATE.setdefault("couriers", {})
STATE.setdefault("offset", 0)
STATE.setdefault("theme_keys", {})
STATE.setdefault("img", {})       # pid -> путь картинки в репозитории витрины (img/....jpg)
STATE.setdefault("photo_fid", {}) # pid -> file_id фото в Telegram (для объявлений)
STATE.setdefault("pr", {})        # pid -> {"p": цена за шт, "pk": цена пачки, "t": [цены ступеней]} — правки цен из админки
STATE.setdefault("bc", {})        # admin uid -> черновик рассылки {"text", "photo"}
STATE.setdefault("hp", [])        # товары из catalog.json, которые админ удалил из продажи (можно вернуть)
STATE.setdefault("dl", {})        # pid -> стоимость доставки, ₽ (за заказ берётся самая большая из товаров в корзине)
STATE.setdefault("ban", {})       # uid -> {"name", "un", "ph", "oid", "ts"} — кому закрыто оформление заказов
STATE.setdefault("xv", {})        # pid -> новые вкусы, добавленные к товарам из catalog.json
ORDERS = load_json(ORDERS_PATH, {"next": 1001, "items": {}})
# заказы от прошлых версий бота — дописываем недостающие поля
for _o in ORDERS.get("items", {}).values():
    for _k, _v in (("courier", None), ("msgs", []), ("geo", None), ("comment", ""), ("pay", None),
                   ("change", 0), ("address", ""), ("username", None), ("phone", ""), ("name", "")):
        _o.setdefault(_k, _v)
STOCK = load_json(STOCK_PATH, {})          # "pid:vi" -> {"off": bool, "stock": int}
FILE_IDS = load_json(FILEIDS_PATH, {})
ZONES = load_json(os.path.join(BASE, "zones.json"), {"zones": []}).get("zones", [])

CATALOG, PRODUCTS, CATS, IDX = {}, {}, {}, {}
EXTRA_PATH = os.path.join(DATA, "extra_products.json")   # товары, добавленные в админке
EXTRA = load_json(EXTRA_PATH, [])
BOT_USERNAME = ""


VT_BY_CAT = {"pods": "Цвета", "parts": "Варианты"}
VT_ONE = {"Цвета": "цвет", "Цвет": "цвет", "Вкусы": "вкус", "Варианты": "вариант", "Вариант": "вариант",
          "Тип": "вариант", "Сопротивление": "вариант"}


def vt_for(cat):
    """Как называть варианты товара: у подов — цвета, у жидкостей, одноразок и снюса — вкусы."""
    return VT_BY_CAT.get(cat, "Вкусы")


def vt_one(p):
    return VT_ONE.get(p.get("variants_title") or vt_for(p.get("cat")), "вариант")


def apply_price(p):
    """Цены, которые админ поменял в панели, поверх catalog.json."""
    o = STATE.get("pr", {}).get(p["id"])
    if not o:
        return
    if o.get("p"):
        p["price"] = int(o["p"])
    if o.get("pk") and p.get("pack"):
        p["pack"] = dict(p["pack"], price=int(o["pk"]))
    if o.get("t") and p.get("tiers") and len(o["t"]) == len(p["tiers"]):
        p["tiers"] = [[t[0], int(v)] for t, v in zip(p["tiers"], o["t"])]


def load_catalog():
    global CATALOG, PRODUCTS, CATS, IDX
    for x in EXTRA:   # раньше всем новым товарам писалось «Вкусы» — у подов это цвета
        if x.get("variants_title") in (None, "Вкусы") and vt_for(x.get("cat")) != "Вкусы":
            x["variants_title"] = vt_for(x.get("cat"))
    CATALOG = load_json(os.path.join(BASE, "catalog.json"), {"categories": [], "products": []})
    base_ids = set(p["id"] for p in CATALOG["products"])
    for x in EXTRA:
        if x.get("id") and x["id"] not in base_ids:
            CATALOG["products"].append(x)
    for p in CATALOG["products"]:
        if p.get("custom"):
            continue
        for n in STATE.get("xv", {}).get(p["id"], []):
            p["variants"].append({"name": n, "stock": 0})
    for p in CATALOG["products"]:
        apply_price(p)
    PRODUCTS = {p["id"]: p for p in CATALOG["products"]}
    CATS = {c["id"]: c for c in CATALOG["categories"]}
    IDX = {p["id"]: i for i, p in enumerate(CATALOG["products"])}


def clean_tagline(text):
    """Без снюса и никотина в приветствии (/start)."""
    parts = [p.strip() for p in re.split(r"\s*·\s*|,\s*", text or "") if p.strip()]
    parts = [p for p in parts if not re.search(r"снюс|никотин", p, re.I)]
    return " · ".join(parts) or "Жидкости · одноразки · поды · расходники"


load_catalog()


def catalog_version():
    return "%d-%d" % (len(CATALOG["products"]), sum(len(p["variants"]) for p in CATALOG["products"]))


def persist():
    save_json(STATE_PATH, STATE)
    save_json(ORDERS_PATH, ORDERS)
    save_json(STOCK_PATH, STOCK)


def admins():
    ids = set(int(x) for x in CONFIG.get("admin_ids", []) if str(x).strip())
    ids |= set(int(x) for x in STATE.get("admins", []))
    return ids


def couriers():
    return STATE["couriers"]


def is_courier(uid):
    return str(uid) in couriers()


def user(uid):
    u = STATE["users"].setdefault(str(uid), {})
    u.setdefault("cart", [])
    u.setdefault("orders", [])
    return u


# ── блокировка покупателей: по аккаунту Telegram и по номеру телефона из заказа ──
BAN_TEXT = "Оформление заказов для вас недоступно."


def phone_key(ph):
    """Последние 10 цифр: +7…, 8… и пробелы — один и тот же номер. Не номер — пустая строка."""
    d = re.sub(r"\D", "", str(ph or ""))[-10:]
    return d if len(d) == 10 and len(set(d)) > 1 else ""


def is_staff(uid):
    return int(uid) in admins() or is_courier(uid)


def is_banned(uid, phone=None):
    if is_staff(uid):
        return False
    k = phone_key(phone)
    return str(uid) in STATE["ban"] or bool(k and any(b.get("ph") == k for b in STATE["ban"].values()))


def ban_by_order(o):
    """Блокирует покупателя этого заказа. Сами заказы не трогает. Возвращает строку отчёта для админа."""
    uid, name = str(o["uid"]), esc(o.get("name") or "Покупатель")
    if is_staff(uid):
        return "⚠️ %s — админ или курьер, заблокировать нельзя." % name
    if uid in STATE["ban"]:
        return "🚫 %s уже заблокирован." % name
    STATE["ban"][uid] = {"name": o.get("name") or "", "un": o.get("username") or "", "ph": phone_key(o.get("phone")),
                         "oid": o["id"], "ts": time.time()}
    act = ["№%s" % x["id"] for x in ORDERS["items"].values() if str(x.get("uid")) == uid and x["status"] in ACTIVE]
    return "🚫 %s заблокирован: заказать больше не сможет, рассылки не придут.%s" % (
        name, ("\n⚠️ Ещё в работе: %s. Если везти не нужно — отмени." % ", ".join(act)) if act else "")


def unban(uid):
    b = STATE["ban"].pop(str(uid), None)
    if not b:
        return None
    for x in STATE["ban"].values():          # второй аккаунт с тем же номером остаётся закрыт сам, но не держит этот
        if b.get("ph") and x.get("ph") == b["ph"]:
            x["ph"] = ""
    return "✅ %s разблокирован и снова может заказывать." % esc(b.get("name") or "Покупатель")


def ban_rows(limit=None):
    """[[uid, имя, username, телефон, дата]] — новые сверху."""
    rows = sorted(STATE["ban"].items(), key=lambda kv: -float(kv[1].get("ts") or 0))[:limit]
    return [[int(u), (b.get("name") or "")[:20], (b.get("un") or "")[:32], b.get("ph") or "",
             datetime.fromtimestamp(float(b.get("ts") or 0)).strftime("%d.%m")] for u, b in rows]


def closed_rows(limit):
    """Последние закрытые заказы, по одному на покупателя: заказа в списке уже нет, а заблокировать ещё можно."""
    out, seen = [], set()
    for o in sorted((o for o in ORDERS["items"].values() if o["status"] not in ACTIVE),
                    key=lambda o: -float(o.get("done_ts") or o.get("cx_ts") or order_ts(o))):
        uid = str(o.get("uid"))
        if len(out) >= limit:
            break
        if uid in seen or uid in STATE["ban"] or is_staff(uid):
            continue
        seen.add(uid)
        out.append([o["id"], (o.get("name") or "")[:20], 1 if o["status"] == "done" else 0, o["date"][:5]])
    return out


def ban_marks(rows):
    """Какие из показанных заказов — от заблокированных."""
    return [r[0] for r in rows if str(ORDERS["items"][str(r[0])].get("uid")) in STATE["ban"]]


def audience(skip=None):
    """Кому идут рассылки: все, кто писал боту, кроме заблокированных."""
    return [int(k) for k in list(STATE["users"].keys())
            if str(k).lstrip("-").isdigit() and int(k) != skip and (str(k) not in STATE["ban"] or is_staff(k))]


def short_name(frm):
    first = (frm.get("first_name") or "").strip()
    last = (frm.get("last_name") or "").strip()
    name = first or ("@" + frm["username"] if frm.get("username") else "Покупатель")
    if last:
        name += " " + last[0] + "."
    return name[:24]


# ───────────────────────── Telegram API ─────────────────────────
_opener = None


def opener():
    global _opener
    if _opener is None:
        handlers = []
        proxy = (CONFIG.get("proxy") or "").strip()
        if proxy:
            handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
        _opener = urllib.request.build_opener(*handlers)
    return _opener


class TgError(Exception):
    pass


def api(method, params=None, files=None, timeout=40):
    url = "https://api.telegram.org/bot%s/%s" % (TOKEN, method)
    params = dict(params or {})
    for k, val in list(params.items()):
        if isinstance(val, (dict, list)):
            params[k] = json.dumps(val, ensure_ascii=False)
        elif val is None:
            del params[k]
    if files:
        boundary = uuid.uuid4().hex
        body = bytearray()
        for k, val in params.items():
            body += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n"
                     % (boundary, k, val)).encode("utf-8")
        for field, path in files.items():
            name = os.path.basename(path)
            ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
            with open(path, "rb") as f:
                content = f.read()
            body += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\n"
                     "Content-Type: %s\r\n\r\n" % (boundary, field, name, ctype)).encode("utf-8")
            body += content + b"\r\n"
        body += ("--%s--\r\n" % boundary).encode()
        req = urllib.request.Request(url, data=bytes(body),
                                     headers={"Content-Type": "multipart/form-data; boundary=" + boundary})
    else:
        req = urllib.request.Request(url, data=urllib.parse.urlencode(params).encode("utf-8"))
    try:
        with opener().open(req, timeout=timeout) as r:
            res = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            res = json.loads(e.read().decode("utf-8"))
        except Exception:
            raise TgError("HTTP %s" % e.code)
    if not res.get("ok"):
        raise TgError(res.get("description", "unknown error"))
    return res["result"]


class _Err(threading.local):
    """Последняя ошибка Telegram — своя у каждого потока (рассылка не путает ошибки с основным циклом)."""
    def __init__(self):
        self.d = {"nm": False, "e": ""}

    def __getitem__(self, k):
        return self.d[k]

    def __setitem__(self, k, v):
        self.d[k] = v

    def get(self, k, default=None):
        return self.d.get(k, default)


_LAST_ERR = _Err()
LOCK = threading.RLock()     # заказы меняет либо основной цикл, либо кабинет курьера — по очереди


def safe(method, params=None, files=None):
    """Вызов API без падения бота; запоминает ошибку «message is not modified»."""
    _LAST_ERR["nm"] = False
    _LAST_ERR["e"] = ""
    try:
        return api(method, params, files)
    except TgError as e:
        _LAST_ERR["e"] = str(e)
        if "message is not modified" in str(e):
            _LAST_ERR["nm"] = True
        else:
            log("API %s: %s" % (method, e))
        return None
    except Exception as e:
        log("API %s: %s" % (method, e))
        return None


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def photo_ref(name):
    if name in FILE_IDS:
        return FILE_IDS[name], None
    path = os.path.join(IMAGES, name)
    if not os.path.exists(path):
        path = os.path.join(IMAGES, "logo.jpg")
    return "attach://photo", {"photo": path}


def remember_photo(name, msg):
    if msg and msg.get("photo") and name not in FILE_IDS and os.path.exists(os.path.join(IMAGES, name)):
        FILE_IDS[name] = msg["photo"][-1]["file_id"]
        save_json(FILEIDS_PATH, FILE_IDS)


# ───────────────────────── утилиты ─────────────────────────
def esc(s):
    return html.escape(str(s), quote=False)


def rub(n):
    return "{:,}".format(int(n)).replace(",", " ") + " ₽"


def btn(text, data=None, url=None):
    b = {"text": text}
    if url:
        b["url"] = url
    else:
        b["callback_data"] = data
    return b


def kb(rows):
    return {"inline_keyboard": [r for r in rows if r]}


def variant_state(pid, vi):
    """(скрыт?, остаток). Остаток всегда число."""
    p = PRODUCTS[pid]
    base = p["variants"][vi]
    st = STOCK.get("%s:%d" % (pid, vi), {})
    stock = st.get("stock", base.get("stock"))
    stock = 0 if stock is None else int(stock)
    return bool(st.get("off", False)) or pid in STATE.get("hp", []), stock


def variant_available(pid, vi):
    off, stock = variant_state(pid, vi)
    return (not off) and stock > 0


def available_variants(pid):
    return [i for i in range(len(PRODUCTS[pid]["variants"])) if variant_available(pid, i)]


def set_stock(pid, vi, stock=None, off=None):
    ent = STOCK.setdefault("%s:%d" % (pid, vi), {})
    if stock is not None:
        ent["stock"] = max(0, int(stock))
    if off is not None:
        ent["off"] = bool(off)


def change_stock(pid, vi, delta):
    if pid not in PRODUCTS or vi >= len(PRODUCTS[pid]["variants"]):
        return
    _, stock = variant_state(pid, vi)
    set_stock(pid, vi, stock=stock + delta)


def price_for(p, qty):
    if p.get("tiers"):
        unit = p["price"]
        for mn, up in sorted(p["tiers"], key=lambda t: -t[0]):
            if qty >= mn:
                unit = up
                break
        return unit * qty
    if p.get("pack"):
        q, pp = p["pack"]["qty"], p["pack"]["price"]
        return (qty // q) * pp + (qty % q) * p["price"]
    return p["price"] * qty


def min_qty(p):
    return int(p.get("min_qty", 1))


def price_label(p):
    if p.get("tiers"):
        return "от %s" % rub(min(t[1] for t in p["tiers"]))
    return rub(p["price"])


def lines_of(items):
    out = []
    for it in items:
        p = PRODUCTS.get(it["pid"])
        if not p or it["vi"] >= len(p["variants"]):
            continue
        out.append((it, p, p["variants"][it["vi"]]["name"], price_for(p, it["qty"])))
    return out


def cart_total(u):
    lines = lines_of(u["cart"])
    return sum(l[0]["qty"] for l in lines), sum(l[3] for l in lines)


# ───────────────────────── зона доставки ─────────────────────────
def _dist_m(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def blocked_zone(address="", geo=None):
    """Название зоны, куда не возим, или None."""
    low = (address or "").lower().replace("ё", "е")
    for z in ZONES:
        for pat in z.get("kw", []):
            try:
                if re.search(pat.replace("ё", "е"), low):
                    return z["name"]
            except re.error:
                if pat in low:
                    return z["name"]
    if geo and len(geo) == 2:
        try:
            lat, lon = float(geo[0]), float(geo[1])
            for z in ZONES:
                if z.get("lat") is not None and z.get("r"):
                    if _dist_m(lat, lon, z["lat"], z["lon"]) <= z["r"]:
                        return z["name"]
        except (TypeError, ValueError):
            pass
    return None


def zone_names():
    return ", ".join(z["name"] for z in ZONES)


# ───────────────────────── статусы и заказы ─────────────────────────
STATUS = {
    "new": "🆕 Новый",
    "taken": "🛵 Курьер взял",
    "delivering": "🚗 Курьер в пути",
    "done": "🏁 Доставлен",
    "canceled": "❌ Отменён",
    # старые статусы из прошлой версии
    "accepted": "✅ Принят", "ready": "📦 Собран",
}
ACTIVE = ("new", "taken", "delivering", "accepted", "ready")


def order_ts(o):
    if o.get("ts"):
        return float(o["ts"])
    try:  # старые заказы: "дд.мм ЧЧ:ММ"
        d = datetime.strptime(o["date"] + " " + str(datetime.now().year), "%d.%m %H:%M %Y")
        if d > datetime.now() + timedelta(days=1):
            d = d.replace(year=d.year - 1)
        return d.timestamp()
    except Exception:
        return 0.0


def items_count(o):
    return sum(int(it.get("qty", 0)) for it in o.get("items", []))


def items_short(o, limit=120):
    parts = []
    for it, p, vname, _ in lines_of(o.get("items", [])):
        parts.append("%s %s×%d" % (p["name"], vname, it["qty"]))
    s = "; ".join(parts)
    return s if len(s) <= limit else s[:limit - 1] + "…"


def courier_name(cuid):
    c = couriers().get(str(cuid))
    return c["name"] if c else "курьер"


def pay_line(co):
    if co.get("pay") == "transfer":
        return "💳 Переводом"
    if co.get("pay") == "cash":
        ch = co.get("change") or 0
        return "💵 Наличными" + (", сдача с %s" % rub(ch) if ch else ", без сдачи")
    return ""


def delivery_fee(items):
    """Доставка за заказ — самая большая из указанных у товаров в корзине (0 — бесплатно)."""
    fees = [int(STATE["dl"].get(it["pid"], 0) or 0) for it in items]
    return max(fees) if fees else 0


def order_summary(items, co, pct=0, fee=None):
    lines = lines_of(items)
    n = sum(l[0]["qty"] for l in lines)
    total = sum(l[3] for l in lines)
    if fee is None:
        fee = 0
    out = ["• %s — %s × %d = %s" % (esc(p["name"]), esc(v), it["qty"], rub(sm)) for it, p, v, sm in lines]
    out.append("")
    out.append("🚚 Доставка: <b>%s</b>" % (rub(fee) if fee else "бесплатно"))
    if co.get("address"):
        out.append("Адрес: <b>%s</b>" % esc(co["address"]))
    if co.get("phone"):
        out.append("Телефон: <b>%s</b>" % esc(co["phone"]))
    if pay_line(co):
        out.append("Оплата: <b>%s</b>" % pay_line(co))
    if co.get("comment"):
        out.append("Комментарий: %s" % esc(co["comment"]))
    out.append("")
    if pct:
        d = disc_sum(total, pct)
        out.append("🖤 Скидка «Гетто ЧБ» −%d%%: <b>−%s</b>" % (pct, rub(d)))
        out.append("Итого: <b>%d шт · %s</b> <s>%s</s>" % (n, rub(total - d + fee), rub(total + fee)))
    else:
        out.append("Итого: <b>%d шт · %s</b>" % (n, rub(total + fee)))
    return "\n".join(out)


def check_stock(items):
    for it, p, vname, _ in lines_of(items):
        off, stock = variant_state(p["id"], it["vi"])
        if off or stock < it["qty"]:
            if off or stock <= 0:
                return "«%s — %s» закончился." % (p["name"], vname)
            return "«%s — %s»: осталось только %d шт." % (p["name"], vname, stock)
    return None


def place_order(uid, frm, items, co):
    """Создаёт заказ. Возвращает dict заказа или строку-ошибку."""
    if is_banned(uid, co.get("phone")):
        return BAN_TEXT
    lines = lines_of(items)
    if not lines:
        return "Корзина пустая."
    err = check_stock(items)
    if err:
        return err
    if not co.get("address"):
        return "Не указан адрес доставки."
    z = blocked_zone(co.get("address"), co.get("geo"))
    if z:
        return "В район «%s» доставка не работает. Укажи другой адрес." % z
    sub = sum(l[3] for l in lines)
    pct = ghetto_discount(uid)
    fee = delivery_fee([it for it, _, _, _ in lines])
    total = sub - disc_sum(sub, pct) + fee
    oid = ORDERS["next"]
    ORDERS["next"] += 1
    o = {"id": oid, "uid": uid, "name": short_name(frm), "username": frm.get("username"),
         "date": datetime.now().strftime("%d.%m %H:%M"), "ts": time.time(),
         "items": [{"pid": it["pid"], "vi": it["vi"], "qty": it["qty"]} for it, _, _, _ in lines],
         "total": total, "count": sum(l[0]["qty"] for l in lines),
         "method": "delivery", "address": co.get("address"), "phone": co.get("phone"),
         "geo": co.get("geo"), "comment": co.get("comment"), "pay": co.get("pay"), "change": co.get("change"),
         "status": "new", "courier": None, "msgs": []}
    if pct:
        o["sub"], o["disc_pct"] = sub, pct
    if fee:
        o["dlv"] = fee
    o["summary"] = order_summary(o["items"], co, pct, fee)
    ORDERS["items"][str(oid)] = o
    for it in o["items"]:
        change_stock(it["pid"], it["vi"], -it["qty"])
    user(uid)["orders"].append(oid)
    notify_new_order(o)
    return o


# ── карточки заказа ──
def order_card_text(o, for_courier=False):
    who = esc(o["name"])
    if o.get("username"):
        who += " (@%s)" % esc(o["username"])
    head = "<b>🧾 Заказ №%s</b> · %s\n%s" % (o["id"], o["date"], STATUS.get(o["status"], o["status"]))
    if o.get("courier"):
        head += " · 🛵 %s" % esc(courier_name(o["courier"]))
    body = "\n\n👤 <a href=\"tg://user?id=%s\">%s</a>\n\n%s" % (o["uid"], who, o["summary"])
    if for_courier:
        body += "\n\n💰 Тебе за заказ: <b>%s</b>" % rub(items_count(o) * PER_ITEM)
    return head + body


def admin_card_kb(o):
    oid = o["id"]
    rows = []
    if o["status"] in ACTIVE:
        crow = []
        for cuid, c in couriers().items():
            if str(o.get("courier")) == cuid:
                continue
            crow.append(btn(("🟢 " if c.get("on") else "⚪️ ") + c["name"][:14], "Aa:%s:%s" % (oid, cuid)))
            if len(crow) == 2:
                rows.append(crow)
                crow = []
        if crow:
            rows.append(crow)
        if o.get("courier"):
            rows.append([btn("↩️ Снять курьера", "Aa:%s:0" % oid)])
        rows.append([btn("🏁 Доставлен", "Ao:%s:done" % oid), btn("❌ Отменить", "Ao:%s:canceled" % oid)])
    if o.get("username"):
        rows.append([btn("💬 Написать клиенту", url="https://t.me/" + o["username"])])
    return kb(rows)


def courier_offer_kb(o):
    return kb([[btn("🛵 Взять заказ", "Ct:%s" % o["id"])], [btn("❌ Отменить заказ", "Cx:%s" % o["id"])]])


def courier_confirm_kb(o):
    return kb([[btn("❌ Да, отменить №%s" % o["id"], "Cy:%s" % o["id"])], [btn("← Нет, оставить", "Cn:%s" % o["id"])]])


def courier_can_cancel(uid, o):
    return o["status"] in ACTIVE and (courier_owns(uid, o) or (o["status"] == "new" and not o.get("courier")))


def courier_cancel(uid, o):
    """Курьер отменяет заказ (клиент отказался). Товар возвращается в наличие, админам — уведомление."""
    if not courier_can_cancel(uid, o) or not set_status(o, "canceled"):
        return False
    for a in admins():
        if str(a) != str(uid):
            safe("sendMessage", {"chat_id": a, "parse_mode": "HTML",
                                 "text": "❌ Курьер <b>%s</b> отменил заказ №%s (%s, %s)." % (
                                     esc(courier_name(uid)), o["id"], esc(o.get("name") or ""), rub(int(o["total"])))})
    return True


def courier_mine_kb(o):
    oid = o["id"]
    rows = []
    if o["status"] == "taken":
        rows.append([btn("🚗 Выехал", "Cg:%s" % oid)])
    if o["status"] in ("taken", "delivering"):
        rows.append([btn("✅ Доставлен", "Cd:%s" % oid)])
        rows.append([btn("↩️ Отказаться", "Cr:%s" % oid), btn("❌ Отменить", "Cx:%s" % oid)])
    if o.get("username"):
        rows.append([btn("💬 Написать клиенту", url="https://t.me/" + o["username"])])
    return kb(rows)


def send_card(chat_id, o, kind):
    if kind == "a":
        text, markup = order_card_text(o), admin_card_kb(o)
    elif kind == "m":
        text, markup = order_card_text(o, True), courier_mine_kb(o)
    else:
        text, markup = order_card_text(o, True), courier_offer_kb(o)
    r = safe("sendMessage", {"chat_id": chat_id, "text": text, "parse_mode": "HTML",
                             "reply_markup": markup, "disable_web_page_preview": True})
    if r:
        o.setdefault("msgs", []).append([chat_id, r["message_id"], kind])


def refresh_cards(o):
    """Обновляет все отправленные карточки заказа (у админов и курьеров)."""
    keep = []
    for chat_id, mid, kind in o.get("msgs", []):
        if kind == "a":
            text, markup = order_card_text(o), admin_card_kb(o)
        elif kind == "c":  # предложение курьеру
            if o["status"] == "new" and not o.get("courier"):
                text, markup = order_card_text(o, True), courier_offer_kb(o)
            elif str(o.get("courier")) == str(chat_id):
                text, markup = order_card_text(o, True), courier_mine_kb(o)
                kind = "m"
            else:
                why = "взял %s" % esc(courier_name(o["courier"])) if o.get("courier") else STATUS.get(o["status"], "")
                text, markup = "Заказ №%s — %s." % (o["id"], why), kb([])
        else:  # "m" — заказ этого курьера
            if str(o.get("courier")) == str(chat_id):
                text, markup = order_card_text(o, True), courier_mine_kb(o)
            elif o["status"] == "new" and not o.get("courier"):
                text, markup = order_card_text(o, True), courier_offer_kb(o)
                kind = "c"
            elif o["status"] in ("done", "canceled"):
                text, markup = "Заказ №%s — %s." % (o["id"], STATUS.get(o["status"])), kb([])
            else:
                text, markup = "Заказ №%s передан другому курьеру." % o["id"], kb([])
        safe("editMessageText", {"chat_id": chat_id, "message_id": mid, "text": text, "parse_mode": "HTML",
                                 "reply_markup": markup, "disable_web_page_preview": True})
        keep.append([chat_id, mid, kind])
    o["msgs"] = keep


def notify_new_order(o):
    """Новый заказ уходит курьерам на смене. Админам — только если взять его некому
    (админ видит все заказы в «⚙️ Админке», а в чат ему приходят итоги выполненных)."""
    on = [cuid for cuid, c in couriers().items() if c.get("on")]
    for cuid in on:
        send_card(int(cuid), o, "c")
    targets = set()
    if CONFIG.get("orders_chat_id"):
        targets.add(int(CONFIG["orders_chat_id"]))
    if not on:
        targets |= set(admins())
    for t in targets:
        send_card(t, o, "a")
    if not targets and not on:
        log("ВНИМАНИЕ: заказ №%s никому не отправлен — нет курьеров на смене и админов." % o["id"])


def notify_done(o):
    """Админам — коротко о выполненном заказе: сколько штук и на какую сумму."""
    today = [x for x in ORDERS["items"].values() if x["status"] == "done"
             and datetime.fromtimestamp(x.get("done_ts") or 0).date() == datetime.now().date()]
    t = ("✅ <b>Заказ №%s выполнен</b>\n📦 %d шт · 💰 %s · %s\n🛵 %s · 📍 %s\n\n"
         "За сегодня: <b>%d</b> заказ. · <b>%d шт</b> · <b>%s</b>") % (
        o["id"], items_count(o), rub(o["total"]), "переводом" if o.get("pay") == "transfer" else "наличными",
        esc(courier_name(o["courier"])) if o.get("courier") else "без курьера", esc(o.get("address") or "—"),
        len(today), sum(items_count(x) for x in today), rub(sum(int(x["total"]) for x in today)))
    for a in admins():
        safe("sendMessage", {"chat_id": a, "text": t, "parse_mode": "HTML", "disable_notification": False})


CUSTOMER_TEXT = {
    "taken": "🛵 Курьер <b>%s</b> взял твой заказ №%s.",
    "delivering": "🚗 Курьер <b>%s</b> выехал с заказом №%s.",
    "done": "🏁 Заказ №%s доставлен. Спасибо, что выбрал %s 🖤",
    "canceled": "❌ Заказ №%s отменён. Вопросы — @%s",
    "new": "↩️ Заказ №%s снова ищет курьера.",
}


def tell_customer(o, st):
    if st in ("taken", "delivering"):
        text = CUSTOMER_TEXT[st] % (esc(courier_name(o.get("courier"))), o["id"])
    elif st == "done":
        text = CUSTOMER_TEXT[st] % (o["id"], esc(SHOP_NAME))
    elif st == "canceled":
        text = CUSTOMER_TEXT[st] % (o["id"], SHOP.get("pickup_contact", "Juug_shopp"))
    elif st == "new":
        text = CUSTOMER_TEXT[st] % o["id"]
    else:
        return
    rm = None
    if st == "done" and SHOP.get("reviews_url"):
        rm = kb([[btn("⭐️ Оставить отзыв", url=SHOP["reviews_url"])]])
    if rm is None and st in ("done", "canceled"):
        try:
            rm = keyboard_for(int(o["uid"]))  # свежая кнопка витрины — в профиле сразу новые цифры
        except Exception:
            rm = None
    if st in ("taken", "new") and o["status"] in CUSTOMER_CANCELABLE:
        return cancel_offer(o, text)
    safe("sendMessage", {"chat_id": o["uid"], "text": text, "parse_mode": "HTML", "reply_markup": rm})


# ── отмена покупателем прямо из чата: кнопка всегда под самым свежим сообщением о заказе ──
def cancel_kb(o, sure=False):
    if sure:
        return kb([[btn("❌ Да, отменить №%s" % o["id"], "Uy:%s" % o["id"])], [btn("← Нет, оставить", "Un:%s" % o["id"])]])
    return kb([[btn("❌ Отменить заказ №%s" % o["id"], "Ux:%s" % o["id"])]])


def cancel_offer(o, text, temp=False):
    """Сообщение с кнопкой отмены. temp — подсказка, которую потом удаляем; у остальных убираем только кнопку."""
    r = safe("sendMessage", {"chat_id": o["uid"], "text": text, "parse_mode": "HTML", "reply_markup": cancel_kb(o),
                             "disable_notification": temp})
    cancel_clear(o)
    if r:
        o["cxm"] = [[r["message_id"], 1 if temp else 0]]


def cancel_clear(o):
    """Убирает прежние кнопки отмены — в фоне, чтобы курьер не ждал, когда отмечает много заказов сразу."""
    old, uid = o.pop("cxm", None) or [], o["uid"]

    def run():
        for mid, temp in old:
            if not (temp and safe("deleteMessage", {"chat_id": uid, "message_id": mid})):
                safe("editMessageReplyMarkup", {"chat_id": uid, "message_id": mid, "reply_markup": kb([])})
    if old:
        threading.Thread(target=run, daemon=True).start()


def no_cancel_text(o):
    """Почему заказ уже не отменить (простой текст) или пустая строка, если можно."""
    if o["status"] in CUSTOMER_CANCELABLE:
        return ""
    if o["status"] == "delivering":
        return "🚗 Курьер уже едет к тебе с заказом №%s — отменить его кнопкой нельзя. Напиши @%s." % (
            o["id"], SHOP.get("pickup_contact", "Juug_shopp"))
    return "Заказ №%s уже закрыт: %s." % (o["id"], STATUS.get(o["status"], o["status"]))


def cancel_menu(uid):
    """/cancel или «отменить» словами: каждый активный заказ — со своей кнопкой отмены."""
    act = sorted((o for o in ORDERS["items"].values() if str(o.get("uid")) == str(uid) and o["status"] in ACTIVE), key=lambda o: o["id"])
    if not act:
        return send_keyboard(uid, "У тебя нет активных заказов — отменять нечего 🙂")
    for o in act[-8:]:
        why = no_cancel_text(o)
        if why:
            safe("sendMessage", {"chat_id": uid, "text": why})
        else:
            cancel_offer(o, "<b>Заказ №%s</b> от %s · %s\n%s" % (o["id"], o["date"], rub(int(o["total"])), esc(items_short(o, 200))))


# ── очередь доставки: после каждой отметки «Доставлен» остальные клиенты курьера узнают свой номер ──
QUEUE_START = (55.18694, 59.70722)   # точка выдачи — та же, что в маршруте кабинета
QUEUE_WAIT = 5                       # секунд ждём следующую отметку, чтобы не слать подряд
_Q_DUE, _Q_SEND = {}, threading.Lock()


def queue_of(cuid):
    """[(номер, заказ)] по клиентам курьера. Порядок — маршрут из его кабинета; чего там нет — по удалённости в конце."""
    rt = {int(x): i for i, x in enumerate((couriers().get(str(cuid)) or {}).get("rt") or [])}

    def key(o):
        g = o.get("geo")
        far = 10 ** 9
        if isinstance(g, list) and len(g) == 2:
            far = math.hypot(g[0] - QUEUE_START[0], (g[1] - QUEUE_START[1]) * math.cos(math.radians(QUEUE_START[0])))
        return (0, rt[o["id"]], 0) if o["id"] in rt else (1, far, o["id"])
    out, seen = [], set()
    for o in sorted((o for o in my_active(cuid) if o["status"] in ("taken", "delivering")), key=key):
        if str(o["uid"]) not in seen:          # два заказа одного человека — одно место в очереди
            seen.add(str(o["uid"]))
            out.append((len(out) + 1, o))
    return out


def queue_rows(cuid):
    """[[№ заказа, место, что клиент знает]] для панелей: 0 — ещё не сообщали, -1 — не дошло (бот заблокирован),
    иначе номер, который ему отправили. Четвёртое поле 1 — второй заказ того же клиента."""
    q = queue_of(cuid)
    place = {str(o["uid"]): n for n, o in q}
    rows = [[o["id"], n, (o["q"][0] if o["q"][1] else -1) if o.get("q") else 0] for n, o in q]
    main = {r[0] for r in rows}
    return rows + [[o["id"], place[str(o["uid"])], 0, 1] for o in my_active(cuid)
                   if o["id"] not in main and str(o["uid"]) in place]


def save_route(uid, d):
    """Порядок точек из маршрута курьера — по нему считаем очередь."""
    if isinstance(d.get("rt"), list):
        couriers()[str(uid)]["rt"] = [int(x) for x in d["rt"][:300] if isinstance(x, int)]


def queue_text(n, o):
    if n == 1:
        return "🔔 <b>Ты следующий в очереди!</b>\nЗаказ №%s · %s\nПодготовь, пожалуйста, оплату и будь на связи 🙌" % (
            o["id"], esc(o.get("address") or ""))
    return "🛵 Очередь на доставку сдвинулась.\nТы <b>%d-й в очереди</b>, перед тобой: %d.\nЗаказ №%s" % (n, n - 1, o["id"])


def queue_drop(o):
    """Заказ закрыт или ушёл от курьера — старый номер в чате больше не нужен."""
    q = o.pop("q", None)
    if q and q[1]:
        safe("deleteMessage", {"chat_id": o["uid"], "message_id": q[1]})


def queue_touch(cuid, begin=False):
    """begin — курьер что-то доставил; без него (отмена, отказ) обновляем номера, только если их уже присылали."""
    if not cuid or not (begin or any(o.get("q") for o in my_active(cuid))):
        return
    _Q_DUE[str(cuid)] = time.time() + QUEUE_WAIT
    t = threading.Timer(QUEUE_WAIT, queue_flush, (str(cuid),))
    t.daemon = True
    t.start()


def queue_flush(cuid):
    with LOCK:
        if cuid not in _Q_DUE or time.time() < _Q_DUE[cuid] - 0.05:
            return                              # после нас была ещё отметка — разошлёт её таймер
        _Q_DUE.pop(cuid)
    with _Q_SEND:
        with LOCK:
            jobs = [o["id"] for _, o in queue_of(cuid)]
            for o in my_active(cuid):
                if o.get("q") and o["id"] not in jobs:   # второй заказ того же человека
                    queue_drop(o)
        for oid in jobs:
            try:
                with LOCK:                      # номер берём прямо перед отправкой: за это время могли доставить ещё
                    row = [x for x in queue_of(cuid) if x[1]["id"] == oid]
                    if not row:
                        continue
                    n, o = row[0]
                    old, mid = o.get("q") or [0, None]
                if n == old:
                    continue
                msg = {"chat_id": o["uid"], "text": queue_text(n, o), "parse_mode": "HTML"}
                if mid and old < n:             # стал дальше (курьер перестроил маршрут) — правим молча
                    r = safe("editMessageText", dict(msg, message_id=mid)) and {"message_id": mid}
                else:                           # со звуком — первый номер и последние три, остальное тихо
                    r = safe("sendMessage", dict(msg, disable_notification=bool(old) and n > 3))
                gone = re.search(r"blocked|deactivated|chat not found", _LAST_ERR.get("e", ""), re.I)
                with LOCK:
                    if r or gone:
                        o["q"] = [n, r["message_id"] if r else None]
                    if r and str(o.get("courier")) != cuid or o["status"] not in ACTIVE:
                        queue_drop(o)
                if r and mid and mid != r["message_id"]:
                    safe("deleteMessage", {"chat_id": o["uid"], "message_id": mid})
                time.sleep(0.05)
            except Exception:
                traceback.print_exc()
        with LOCK:
            persist()


def set_status(o, st, quiet=False):
    """Меняет статус с учётом остатков; возвращает True, если что-то поменялось."""
    if st not in STATUS or o["status"] == st:
        return False
    if o["status"] in ("done", "canceled") and st in ACTIVE:
        return False  # закрытые заказы не переоткрываем
    cur = o.get("courier")
    if st == "canceled":
        for it in o["items"]:
            change_stock(it["pid"], it["vi"], it["qty"])
        o["cx_ts"] = time.time()
    if st == "done":
        o["done_ts"] = time.time()
    if st == "new":
        o["courier"] = None
    o["status"] = st
    if st not in CUSTOMER_CANCELABLE:
        cancel_clear(o)
    refresh_cards(o)
    if not quiet:
        tell_customer(o, st)
    if st in ("done", "canceled", "new"):
        queue_drop(o)
        queue_touch(cur, st == "done")
    if st == "done":
        notify_done(o)
        try:
            check_ghetto_unlock(o)
        except Exception:
            traceback.print_exc()
    return True


def assign(o, cuid, by_admin=True):
    """Назначает курьера (cuid=0 — снять). True, если поменялось."""
    if o["status"] not in ACTIVE:
        return False
    cuid = str(cuid) if cuid else None
    if cuid and cuid not in couriers():
        return False
    if str(o.get("courier")) == str(cuid) or (not cuid and not o.get("courier")):
        return False
    queue_drop(o)
    was = o.get("courier")
    o["courier"] = int(cuid) if cuid else None
    queue_touch(was)
    if cuid:
        if o["status"] in ("new", "accepted", "ready"):
            o["status"] = "taken"
        has_card = any(str(m[0]) == cuid and m[2] in ("c", "m") for m in o.get("msgs", []))
        refresh_cards(o)
        if not has_card:
            send_card(int(cuid), o, "m")
            if by_admin:
                safe("sendMessage", {"chat_id": int(cuid), "text": "📌 Тебе назначен заказ №%s." % o["id"]})
        tell_customer(o, "taken")
    else:
        o["status"] = "new"
        refresh_cards(o)
        tell_customer(o, "new")
    return True


# ───────────────────────── статистика ─────────────────────────
def _periods():
    now = datetime.now()
    day0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return {"d": day0.timestamp(), "w": (day0 - timedelta(days=6)).timestamp(),
            "m": day0.replace(day=1).timestamp(), "a": 0}


def shop_stats():
    per = _periods()
    out = {k: [0, 0] for k in per}
    for o in ORDERS["items"].values():
        if o["status"] == "canceled":
            continue
        ts = order_ts(o)
        for k, t0 in per.items():
            if ts >= t0:
                out[k][0] += 1
                if o["status"] == "done":
                    out[k][1] += int(o["total"])
    return out


def courier_stats(cuid):
    """{период: [выходы, штук, заказов, продал на]} + история."""
    cuid = str(cuid)
    per = _periods()
    c = couriers().get(cuid, {})
    days = c.get("days", [])
    out = {k: [0, 0, 0, 0] for k in per}
    for dstr in days:
        try:
            ts = datetime.strptime(dstr, "%Y-%m-%d").timestamp()
        except ValueError:
            continue
        for k, t0 in per.items():
            if ts >= t0:
                out[k][0] += 1
    hist = []
    for o in ORDERS["items"].values():
        if str(o.get("courier")) != cuid or o["status"] != "done":
            continue
        ts = float(o.get("done_ts") or order_ts(o))
        n = items_count(o)
        for k, t0 in per.items():
            if ts >= t0:
                out[k][1] += n
                out[k][2] += 1
                out[k][3] += int(o["total"])
        hist.append((ts, o["id"], n, int(o["total"])))
    hist.sort(reverse=True)
    return out, [[i, datetime.fromtimestamp(ts).strftime("%d.%m %H:%M"), n, t] for ts, i, n, t in hist[:12]]


def earned(row):
    return row[0] * SHIFT_FEE + row[1] * PER_ITEM


MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]


def month_key(dt=None):
    return (dt or datetime.now()).strftime("%Y-%m")


def month_bounds(key):
    y, m = map(int, key.split("-"))
    a = datetime(y, m, 1)
    b = datetime(y + (m == 12), m % 12 + 1, 1)
    return a.timestamp(), b.timestamp()


def month_ranking(key=None):
    """Топ месяца: [(uid, имя, сумма, username)] по доставленным заказам, закрытым в этом месяце."""
    t0, t1 = month_bounds(key or month_key())
    t0 = max(t0, float(STATE.get("top_reset") or 0))  # админ обнулил топ — считаем с этого момента
    agg = {}
    for o in sorted(ORDERS["items"].values(), key=lambda o: o["id"]):
        if o["status"] != "done":
            continue
        ts = float(o.get("done_ts") or order_ts(o))
        if not (t0 <= ts < t1):
            continue
        a = agg.setdefault(str(o["uid"]), ["Покупатель", 0, ""])
        a[0] = o.get("name") or a[0]
        a[2] = o.get("username") or a[2]
        a[1] += int(o["total"])
    return sorted(((u, v[0], v[1], v[2]) for u, v in agg.items()), key=lambda r: -r[2])


def top_buyers(limit=10, key=None):
    return [[n[:24], s] for _, n, s, _ in month_ranking(key)[:limit]]


def prizes():
    p = STATE.get("prizes")
    if not isinstance(p, list) or len(p) != 3:
        p = STATE["prizes"] = ["", "", ""]
    return p


MEDALS = ["🥇", "🥈", "🥉"]


def results_text(key, rows, uid=None):
    y, m = map(int, key.split("-"))
    pz = prizes()
    out = ["🏆 <b>Итоги %s в %s</b>" % (MONTHS_GEN[m - 1], esc(SHOP_NAME)), ""]
    for i, (u, n, s, _) in enumerate(rows[:10]):
        line = "%s %s — <b>%s</b>" % (MEDALS[i] if i < 3 else "%d." % (i + 1), esc(n), rub(s))
        if i < 3 and pz[i]:
            line += "\n      🎁 " + esc(pz[i])
        out.append(line)
    if uid is not None:
        me = [i for i, r in enumerate(rows) if r[0] == str(uid)]
        out.append("")
        if me and me[0] < 3:
            out.append("🔥 <b>Ты на %d месте!</b>%s" % (me[0] + 1, (" Твой приз — %s. Скоро напишем, как его забрать." % esc(pz[me[0]])) if pz[me[0]] else ""))
        elif me:
            out.append("Ты на <b>%d месте</b> с суммой %s. В этом месяце можно забраться выше 💪" % (me[0] + 1, rub(rows[me[0]][2])))
        else:
            out.append("Новый месяц — новый топ. Считаются доставленные заказы, топ смотри в витрине 🏆")
    return "\n".join(out)


def send_month_results(key):
    rows = month_ranking(key)
    if not rows:
        for a in admins():
            safe("sendMessage", {"chat_id": a, "text": "🏆 Итоги месяца: доставленных заказов не было, рассылку не делал."})
        return
    targets = audience()

    def run():
        ok = 0
        for t in targets:
            r = safe("sendMessage", {"chat_id": t, "text": results_text(key, rows, t), "parse_mode": "HTML"})
            ok += 1 if r else 0
            time.sleep(0.05)
        pz = prizes()
        win = ["🏆 <b>Итоги разосланы</b> — получили %d из %d.\n\nКому вручить призы:" % (ok, len(targets))]
        for i, (u, n, s, un) in enumerate(rows[:3]):
            win.append("%s %s — %s%s · id %s%s" % (MEDALS[i], esc(n), rub(s), (" · @" + esc(un)) if un else "",
                                                  u, ("\n      🎁 " + esc(pz[i])) if pz[i] else ""))
        win.append("\nПризы на новый месяц меняются в админке → «🏆 Топ».")
        for a in admins():
            safe("sendMessage", {"chat_id": a, "text": "\n".join(win), "parse_mode": "HTML"})
    threading.Thread(target=run, daemon=True).start()


def check_month_results():
    """1-го числа после RESULTS_HOUR рассылает всем итоги прошлого месяца — один раз."""
    now = datetime.now()
    cur = month_key(now)
    last = STATE.get("top_month")
    if not last:
        STATE["top_month"] = cur
        persist()
        return
    if last == cur or (now.day == 1 and now.hour < RESULTS_HOUR):
        return
    STATE["top_month"] = cur
    persist()
    log("Рассылаю итоги месяца %s" % last)
    send_month_results(last)


# ───────────────────────── данные для Mini App ─────────────────────────
def pack(obj):
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    data = co.compress(raw) + co.flush()
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def stock_matrix():
    rows = []
    for p in CATALOG["products"]:
        row = []
        for i in range(len(p["variants"])):
            off, stock = variant_state(p["id"], i)
            row.append(-1 if off else stock)
        rows.append(row)
    return rows


def order_row_admin(o, known=None):
    """known(pid, vi) — панель сама знает название этой позиции: тогда состав текстом не дублируем, ссылка короче."""
    its = o.get("items", [])
    txt = "" if known and its and all(known(it.get("pid"), int(it["vi"])) for it in its) else items_short(o, 90)
    geo = o.get("geo")
    return [o["id"], o["status"], int(o["courier"] or 0), int(o["total"]), items_count(o),
            (o.get("address") or "")[:90], (o.get("phone") or "")[:20], (o.get("name") or "")[:20],
            o["date"], txt, "t" if o.get("pay") == "transfer" else "c", int(o.get("change") or 0),
            [[IDX[it["pid"]], int(it["vi"]), int(it["qty"])] for it in its if it.get("pid") in IDX],
            [round(float(g), 5) for g in geo] if isinstance(geo, list) and len(geo) == 2 else 0,
            (o.get("username") or "")[:32]]


def known_full(pid, vi):
    return pid in IDX and 0 <= vi < len(PRODUCTS[pid]["variants"])


def known_base(pid, vi):
    """Позиция есть в catalog.json на сайте — то есть известна и кнопке, в которую каталог бота не положили."""
    p = PRODUCTS.get(pid)
    return bool(p) and not p.get("custom") and 0 <= vi < len(p["variants"]) - len(STATE["xv"].get(pid) or [])


# ── тема «Гетто ЧБ»: открывается за GHETTO_SUM покупок или по ключу из админки ──
KEY_RE = re.compile(r"^\s*(GH-[A-Z0-9]{4}-[A-Z0-9]{4})\s*$", re.I)
KEY_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def spent_total(uid):
    return sum(int(o["total"]) for o in ORDERS["items"].values() if str(o.get("uid")) == str(uid) and o["status"] == "done")


def ghetto_discount(uid):
    """Скидка в %: только тем, кому тема открылась за покупки или по ключу (у админов доступ служебный — без скидки)."""
    if GHETTO_DISCOUNT <= 0:
        return 0
    u = user(int(uid))
    return GHETTO_DISCOUNT if (u.get("ghetto") or u.get("ghetto_auto") or spent_total(uid) >= GHETTO_SUM) else 0


def disc_sum(sub, pct):
    return int(sub * pct / 100.0 + 0.5) if pct else 0


def ghetto_open(uid):
    uid = int(uid)
    return uid in admins() or bool(user(uid).get("ghetto")) or spent_total(uid) >= GHETTO_SUM


def new_theme_key():
    while True:
        k = "GH-%s-%s" % ("".join(secrets.choice(KEY_ABC) for _ in range(4)), "".join(secrets.choice(KEY_ABC) for _ in range(4)))
        if k not in STATE["theme_keys"]:
            STATE["theme_keys"][k] = {"ts": time.time(), "uid": None, "name": ""}
            return k


def redeem_key(uid, code, frm=None):
    code = (code or "").strip().upper()
    k = STATE["theme_keys"].get(code)
    if not k:
        return send_keyboard(uid, "🔑 Такого ключа нет. Проверь, что ввёл его без ошибок (вид: <code>GH-XXXX-XXXX</code>).")
    if k.get("uid") and int(k["uid"]) != int(uid):
        return send_keyboard(uid, "🔑 Этот ключ уже активировал другой покупатель.")
    u = user(uid)
    u["ghetto"] = True
    k["uid"], k["used_ts"] = int(uid), time.time()
    k["name"] = (short_name(frm) if frm else "") or k.get("name") or str(uid)
    persist()
    send_keyboard(uid, "🖤 <b>Тема «Гетто ЧБ» открыта!</b>\nОткрой витрину → 🎨 справа вверху → «Гетто ЧБ».%s" % (
        ("\n\n💸 И теперь у тебя <b>скидка %d%%</b> на все заказы — она считается сама в корзине." % GHETTO_DISCOUNT) if GHETTO_DISCOUNT else ""))


def check_ghetto_unlock(o):
    """Покупатель перевалил за GHETTO_SUM — поздравляем и даём свежую кнопку витрины."""
    uid = int(o["uid"])
    u = user(uid)
    if u.get("ghetto") or u.get("ghetto_auto"):
        return
    total = spent_total(uid)
    if total >= GHETTO_SUM:
        u["ghetto_auto"] = True
        persist()
        send_keyboard(uid, "🖤 <b>Ты набрал покупок на %s — открыта тема «Гетто ЧБ»!</b>\n"
                           "Открой витрину → 🎨 справа вверху → «Гетто ЧБ».%s" % (rub(total), (
                               "\n\n💸 И теперь у тебя <b>скидка %d%%</b> на все заказы — она считается сама в корзине." % GHETTO_DISCOUNT)
                               if GHETTO_DISCOUNT else ""))


def theme_keys_rows(limit=15):
    items = sorted(STATE["theme_keys"].items(), key=lambda kv: kv[1].get("ts", 0))[-limit:][::-1]
    return [[k, v.get("name") or ("✓" if v.get("uid") else "")] for k, v in items]


def customer_profile(uid, keep=8):
    """Профиль покупателя: сколько заказал (штук и рублей) и последние заказы."""
    mine = sorted((o for o in ORDERS["items"].values() if str(o.get("uid")) == str(uid)), key=lambda o: o["id"])
    done = [o for o in mine if o["status"] == "done"]
    act = [o for o in mine if o["status"] in ACTIVE]
    name = mine[-1].get("name") if mine else ""
    total = sum(int(o["total"]) for o in done)
    rank = [r[0] for r in month_ranking()]
    place = rank.index(str(uid)) + 1 if str(uid) in rank else 0
    return {"n": (name or "")[:20], "c": len(done), "q": sum(items_count(o) for o in done), "t": total,
            "a": len(act), "p": place, "g": 1 if ghetto_open(uid) else 0, "gs": GHETTO_SUM, "d": ghetto_discount(uid), "gd": GHETTO_DISCOUNT, "since": mine[0]["date"][:5] if mine else "",
            "h": [[o["id"], o["date"], items_count(o), int(o["total"]), o["status"], items_short(o, 60)] for o in mine[-keep:][::-1]]}


# ── прямая связь кабинета с ботом: Telegram.sendData всегда закрывает окно, а так оно остаётся открытым ──
API_URL = (CONFIG.get("api_url") or "").strip().rstrip("/")
API_PORT = int(CONFIG.get("api_port", 8099))


def api_sign(uid, exp, kind="cabinet"):
    mac = hmac.new(TOKEN.encode(), ("%s:%d:%d" % (kind, int(uid), int(exp))).encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac[:18]).decode()


def api_access(uid, kind="cabinet"):
    """[адрес, uid, срок, подпись] — пропуск курьера (или админа) на 36 часов; без настроенного адреса — ничего."""
    if not API_URL:
        return None
    exp = (int(time.time()) // 3600 + 36) * 3600
    return [API_URL, int(uid), exp, api_sign(uid, exp, kind)]


def api_works(uid):
    """Телефон этого человека недавно сам забирал данные с сервера — значит, лишние кнопки ему не нужны."""
    return bool(API_URL) and time.time() - float(user(int(uid)).get("api_ok") or 0) < 3 * 86400


def my_active(uid):
    return sorted((o for o in ORDERS["items"].values()
                   if str(o.get("courier")) == str(uid) and o["status"] in ACTIVE), key=lambda o: o["id"])


def courier_payload(uid, trim=0, part=None):
    """Кабинет курьера. Каталог сюда не кладём — он курьеру не нужен, а место в ссылке занимает.
    Взятые заказы никогда не обрезаются молча: не влезли — уходят в отдельные кнопки (part)."""
    c = couriers().get(str(uid), {"name": "Курьер"})
    st, hist = courier_stats(uid)
    my = my_active(uid)
    a, b = part or (0, len(my))
    d = {"v": 2, "r": "k", "cv": catalog_version(), "tm": datetime.now().month,
         "me": {"on": 1 if c.get("on") else 0, "n": c.get("name", "")}, "e": st, "h": hist[:max(4, 12 - trim * 3)],
         "my": [], "rate": [PER_ITEM, SHIFT_FEE]}
    ap = api_access(uid)
    if ap:
        d["ap"] = ap
    for o in my[a:b]:
        row = order_row_admin(o)
        row[12] = 0      # состав по номерам каталога нужен только сборке у админа
        d["my"].append(row)
    ids = {o["id"] for o in my[a:b]}
    d["q"] = [r for r in queue_rows(uid) if r[0] in ids]
    if part:
        d["ch"] = [a, b, len(my)]
    if part and a > 0:   # свободные заказы — только в первой кнопке
        d["av"] = []
        return d
    av_all = sorted((o for o in ORDERS["items"].values() if o["status"] == "new" and not o.get("courier")),
                    key=lambda o: o["id"])
    keep = AV_KEEP[min(trim, len(AV_KEEP) - 1)]
    off = page_off(uid, "k", len(av_all), keep)
    d["av"] = [[o["id"], int(o["total"]), items_count(o), (o.get("address") or "")[:90], o["date"],
                items_short(o, 80)] for o in av_all[off:off + keep]]
    if off or len(d["av"]) < len(av_all):
        d["pg"] = [off, len(av_all), len(d["av"])]
    return d


def build_payload(role, uid, trim=0, part=None, keep=None, slim=0, paged=False):
    """part=(с, по) — кусок заказов для отдельной кнопки. Для курьера часть режет только «Мои заказы»,
    для админа даёт лёгкую панель: только заказы и маршрут.
    Для админки: keep — сколько заказов положить, slim=1 — без фото и описаний, slim=2 — без товаров и наличия,
    paged — остальные заказы листаются внутри (иначе они в соседних кнопках)."""
    if role == "k":
        return courier_payload(uid, trim, part)
    if role == "a" and part:
        act = sorted((o for o in ORDERS["items"].values() if o["status"] in ACTIVE), key=lambda o: o["id"])
        rows = [order_row_admin(o, known_base) for o in act[part[0]:part[1]]]
        return {"v": 2, "r": "a", "lt": 1, "cv": catalog_version(), "tm": datetime.now().month, "oc": len(act),
                "o": rows, "bo": ban_marks(rows), "ch": [part[0], part[1], len(act)],
                "cr": [[int(cu), c["name"][:20], 1 if c.get("on") else 0, 0, 0, 0] for cu, c in couriers().items()],
                "rate": [PER_ITEM, SHIFT_FEE]}
    d = {"v": 2, "r": role, "cv": catalog_version(), "top": top_buyers(10), "tp": prizes(), "tm": datetime.now().month}
    if slim < 2:
        d["s"] = stock_matrix()
    tr = float(STATE.get("top_reset") or 0)
    if tr >= month_bounds(month_key())[0]:
        d["tf"] = datetime.fromtimestamp(tr).strftime("%d.%m")
    if EXTRA and slim < 2:
        d["x"] = [[x["id"], x["cat"], x["name"], x["price"], [v["name"] for v in x["variants"]],
                   "" if slim else "\n".join(x.get("specs") or []), "" if slim else STATE["img"].get(x["id"]) or "", x.get("variants_title") or vt_for(x["cat"])] for x in EXTRA]
    pr = [[pid, o.get("p") or 0, o.get("pk") or 0, o.get("t") or 0] for pid, o in STATE["pr"].items() if pid in PRODUCTS]
    if pr and slim < 2:
        d["pr"] = pr
    hp = [IDX[pid] for pid in STATE["hp"] if pid in IDX]
    if hp and slim < 2:
        d["hp"] = hp
    dl = [[pid, fee] for pid, fee in STATE["dl"].items() if fee and pid in PRODUCTS]
    if dl and slim < 2:
        d["dl"] = dl
    xv = [[IDX[pid], names] for pid, names in STATE["xv"].items() if pid in IDX and names]
    if xv and slim < 2:
        d["xv"] = xv
    im = [[IDX[pid], path] for pid, path in STATE["img"].items() if pid in IDX and not PRODUCTS[pid].get("custom")]
    if im and not slim:
        d["im"] = im
    if role == "c":
        d["me"] = customer_profile(uid, max(3, 8 - trim * 2))
    if role == "a":
        d["g"] = 1
        if slim > 1:
            d["ng"] = 1
        ap = api_access(uid, "admin")
        if ap:
            d["ap"] = ap
        d["gk"] = theme_keys_rows(5 if slim else 12)
        d["gs"] = GHETTO_SUM
        act = sorted((o for o in ORDERS["items"].values() if o["status"] in ACTIVE), key=lambda o: o["id"])
        keep = len(act) if keep is None else min(keep, len(act))
        off = page_off(uid, "a", len(act), keep) if paged else 0
        d["o"] = [order_row_admin(o, known_base if slim > 1 else known_full) for o in act[off:off + keep]]
        d["oc"] = len(act)
        d["bo"] = ban_marks(d["o"])
        d["bn"] = ban_rows((40, 15, 8)[slim])
        d["bnc"] = len(STATE["ban"])
        d["cl"] = closed_rows((10, 5, 3)[slim])
        d["uc"] = len(bc_targets(uid))
        if len(d["o"]) < len(act):
            if paged:
                d["pg"] = [off, len(act), len(d["o"])]
            else:
                d["ch"] = [0, keep, len(act)]
        cr = []
        for cuid, c in couriers().items():
            st, _ = courier_stats(cuid)
            cr.append([int(cuid), c["name"][:20], 1 if c.get("on") else 0, st["d"][2], st["d"][1], earned(st["d"])])
        d["cr"] = cr
        qs = [[int(cu), rows] for cu, rows in ((cu, queue_rows(cu)) for cu in couriers()) if rows]
        d["qs"] = [[cu, len(rows), rows[:30] if slim else rows] for cu, rows in qs]
        d["st"] = shop_stats()
        d["rate"] = [PER_ITEM, SHIFT_FEE]
    return d


AV_KEEP = [300, 60, 30, 16, 10, 6, 3]     # сколько свободных заказов класть курьеру: сначала все, не влезло — меньше
URL_SAFE = 3800                           # витрина покупателя
# Telegram ограничивает не только ссылку, но и вес всех кнопок вместе. (длина одной ссылки, всех кнопок):
# начинаем с просторного, если Telegram не принял — следующий.
LEVELS = [(15000, 15000), (7000, 9500), (3800, 9000), (2600, 9000), (2600, 6800), (1700, 4800)]
for _u in STATE["users"].values():        # отметки прошлых версий
    _u.pop("short_until", None)
STATE.pop("url_big_fail", None)


def page_off(uid, role, total, keep):
    """С какого заказа показывать страницу (админ/курьер листают, если всё не влезло)."""
    off = int(user(int(uid)).get("pg_" + role) or 0)
    if total <= keep:          # всё влезает — листать не нужно
        return 0
    if off >= total:
        off = max(0, total - keep)
    return max(0, off)


def webapp_base():
    return (CONFIG.get("webapp_url") or "").strip()


def panel_url(role, uid, trim=0, part=None, **kw):
    base = webapp_base()
    return base + ("&" if "?" in base else "?") + "m=%s&d=%s&t=%d" % (
        role, pack(build_payload(role, uid, trim, part, **kw)), int(time.time() // 60))


def fit_url(role, uid, cap):
    """(ссылка, уровень урезания): самая полная панель, которая влезает в cap."""
    for trim in range(len(AV_KEEP) if role == "k" else 4):
        url = panel_url(role, uid, trim)
        if len(url) <= cap:
            break
    return url, trim


def webapp_url(role, uid, cap=URL_SAFE):
    return fit_url(role, uid, cap)[0]


def split_urls(role, uid, start, total, cap):
    """Делит заказы на столько кнопок, сколько нужно, чтобы были видны ВСЕ: [(с, по, ссылка)]."""
    size = max(1, total - start)
    while True:
        out = []
        for a in range(start, total, size):
            b = min(total, a + size)
            out.append((a, b, panel_url(role, uid, len(AV_KEEP) - 1, (a, b))))
        if size == 1 or all(len(x[2]) <= cap for x in out):
            return out
        size = max(1, int(size * 0.8))


def web_btn(text, url):
    return {"text": text, "web_app": {"url": url}}


def weight(x):
    return len(json.dumps(x, ensure_ascii=False, separators=(",", ":")))


def pairs(btns):
    return [btns[i:i + 2] for i in range(0, len(btns), 2)]


def most(fits, hi):
    """Наибольшее n от 0 до hi, при котором fits(n) ещё верно (или -1)."""
    lo = -1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if fits(mid):
            lo = mid
        else:
            hi = mid - 1
    return lo


def admin_rows(uid, cap, room):
    """Кнопки админа. «⚙️ Админка» есть ВСЕГДА и всегда первая; заказы, которые в неё не влезли, —
    отдельными кнопками, а если и на них нет места — листаются внутри админки."""
    total = sum(1 for o in ORDERS["items"].values() if o["status"] in ACTIVE)
    lim = min(cap, room - 60)
    main = lambda url: [web_btn("⚙️ Админка", url)]
    for slim in (0, 1):
        url = panel_url("a", uid, slim=slim)
        if len(url) <= lim:
            return [main(url)]
    paged = None
    for slim in (0, 1, 2):
        n = most(lambda k: len(panel_url("a", uid, keep=k, slim=slim)) <= lim, total)
        if n < min(total, 5) and slim < 2:
            continue
        n = max(n, 0)
        extra = []
        if slim == 2:                            # товары не влезли вместе с заказами — им своя кнопка
            for sl in (0, 1):
                url = panel_url("a", uid, keep=0, slim=sl, paged=True)
                if len(url) <= lim:
                    extra = [[web_btn("🧾 Товары и наличие", url)]]
                    break
        if paged is None:
            rows = [main(panel_url("a", uid, keep=n, slim=slim, paged=True))]
            paged = rows + extra if weight(rows + extra) <= room else rows
            if api_works(uid):                   # остальное панель сама заберёт с сервера
                return paged
        rows = [main(panel_url("a", uid, keep=n, slim=slim))]
        if n < total:
            rows += pairs([web_btn("📦 Заказы %d–%d" % (a + 1, b), u)
                           for a, b, u in split_urls("a", uid, n, total, cap)])
        for add in ([extra, []] if extra else [[]]):
            if weight(rows + add) <= room:
                return rows + add
    return paged


def courier_rows(uid, cap, room):
    my, lim = len(my_active(uid)), min(cap, room - 60)
    url = webapp_url("k", uid, lim)
    if len(url) <= lim or not my:
        return [[web_btn("🛵 Кабинет курьера", url)]]
    if not api_works(uid):
        parts = split_urls("k", uid, 0, my, cap)
        rows = [[web_btn("🛵 Кабинет курьера", parts[0][2])]] + pairs(
            [web_btn("🛵 Мои заказы %d–%d" % (a + 1, b), u) for a, b, u in parts[1:]])
        if weight(rows) <= room:
            return rows
    n = max(1, most(lambda k: len(panel_url("k", uid, len(AV_KEEP) - 1, (0, k))) <= lim, my))
    return [[web_btn("🛵 Кабинет курьера", panel_url("k", uid, len(AV_KEEP) - 1, (0, n)))]]


def kb_level(uid):
    """С какого размера кнопок начинать именно для этого человека (отказ Telegram помним 6 часов)."""
    lv = user(int(uid)).get("kl") or [0, 0]
    return min(int(lv[0]), len(LEVELS) - 1) if time.time() < float(lv[1]) else 0


def keyboard_for(uid, level=None):
    if not webapp_base():
        return None
    level = kb_level(uid) if level is None else level
    cap, room = LEVELS[level]
    adm, cour = uid in admins(), is_courier(uid)
    shop = [web_btn("🛍 Витрина", panel_url("c", uid, 3) if (adm or cour) and level else webapp_url("c", uid, URL_SAFE))]
    tail = [shop] + ([[{"text": "🔄 Обновить панель"}]] if adm or cour else [])
    room -= weight(tail) + 60
    rows = []
    if cour:
        rows = courier_rows(uid, cap, room // 2 if adm else room)
        rows.append([{"text": "🔴 Закончить смену" if couriers()[str(uid)].get("on") else "🟢 Начать смену"}])
    if adm:
        rows = admin_rows(uid, cap, room - weight(rows)) + rows
    return {"keyboard": rows + tail, "resize_keyboard": True, "is_persistent": True}


def send_keyboard(uid, text=None, silent=False):
    """Присылает (обновляет) кнопки внизу чата со свежими данными. Не принял Telegram — пробует кнопки полегче."""
    u = user(uid)
    msg = {"chat_id": uid, "parse_mode": "HTML", "disable_notification": silent,
           "text": text or "🛍 <b>Витрина</b> открывается кнопкой внизу 👇"}
    r, prev, first = None, None, kb_level(uid)
    for level in range(first, len(LEVELS)):
        try:
            markup = keyboard_for(uid, level)
        except Exception:
            traceback.print_exc()
            markup = None
        if not markup:
            if text:
                msg.pop("reply_markup", None)
                safe("sendMessage", msg)
            return
        if markup == prev:       # короче не стало — повторять незачем
            continue
        prev = msg["reply_markup"] = markup
        r = safe("sendMessage", msg)
        err = _LAST_ERR.get("e", "")
        if not r and re.search(r"parse entities|message is too long", err, re.I):
            msg.pop("parse_mode", None)           # дело в тексте, а не в кнопках — шлём простым текстом
            msg["text"] = re.sub(r"<[^>]+>", "", msg["text"])[:4000]
            r = safe("sendMessage", msg)
            err = _LAST_ERR.get("e", "")
        if r:
            if level > first:    # лёгкие прошли там, где тяжёлые нет — значит, дело правда в размере
                u["kl"] = [level, time.time() + 6 * 3600]
                log("Кнопки у %s прошли на уровне %d (%d симв.)" % (uid, level, weight(markup)))
            break
        if not re.search(r"bad request|http 4(00|13|14)", err, re.I) or re.search(
                r"chat not found|deactivated|blocked|not enough rights|peer_id", err, re.I):
            break                # человек недоступен или нет связи — размер ни при чём
        log("Telegram не принял кнопки у %s: уровень %d, %d симв." % (uid, level, weight(markup)))
    if not r and text and re.search(r"button|markup|url|http 4(13|14)", _LAST_ERR.get("e", ""), re.I):
        msg.pop("reply_markup", None)             # хотя бы отчёт должен дойти
        safe("sendMessage", msg)
    if r:
        if u.get("kbmid"):
            safe("deleteMessage", {"chat_id": uid, "message_id": u["kbmid"]})
        u["kbmid"] = r["message_id"]


def refresh_staff_keyboards(text="🔄 Данные в панели обновлены.", skip=None):
    """Тихо обновляет панели админов и курьеров (кнопки со свежими данными)."""
    for uid in set(admins()) | set(int(c) for c in couriers()):
        if uid != skip:
            send_keyboard(uid, text, silent=True)


# ───────────────────────── экраны в чате (меню без витрины) ─────────────────────────
def contacts_block():
    return "🚚 Доставка по %s — <b>%s</b>\n💬 Вопросы — @%s" % (
        "Златоусту", "цена в корзине" if any(STATE["dl"].values()) else "бесплатно", SHOP.get("pickup_contact", "Juug_shopp"))


def welcome(uid):
    """Бот — только вход в мини-апп: картинка, пара строк и кнопка «🛍 Витрина» внизу."""
    u = user(uid)
    cap = "\n".join(["<b>🖤 %s</b>" % esc(SHOP_NAME),
                      "<i>%s</i>" % esc(clean_tagline(SHOP.get("tagline", "Жидкости · одноразки · поды · расходники"))), "",
                      "🚚 Доставка по Златоусту — <b>бесплатно</b>",
                      "🔞 Только для совершеннолетних", "",
                      "👇 Открой магазин кнопкой <b>🛍 Витрина</b> внизу экрана"])
    try:
        markup = keyboard_for(uid)
    except Exception:
        traceback.print_exc()
        markup = None
    media_val, files = photo_ref("start.png")
    params = {"chat_id": uid, "caption": cap, "parse_mode": "HTML", "reply_markup": markup}
    if files:
        r = safe("sendPhoto", params, files)
    else:
        params["photo"] = media_val
        r = safe("sendPhoto", params)
    if not r:
        return send_keyboard(uid, cap)
    remember_photo("start.png", r)
    for k in ("kbmid", "mid"):
        if u.get(k):
            safe("deleteMessage", {"chat_id": uid, "message_id": u.pop(k)})
    u["kbmid"] = r["message_id"]


def screen_age():
    cap = ("<b>%s</b>\n\n🔞 Этот бот только для совершеннолетних.\n"
           "Подтверди, что тебе уже исполнилось <b>18 лет</b>." % esc(SHOP_NAME))
    return "start.png", cap, kb([[btn("✅ Мне есть 18", "age:y")], [btn("Мне нет 18", "age:n")]])


def screen_home(u):
    n, total = cart_total(u)
    cap = ["<b>🖤 %s</b>" % esc(SHOP_NAME),
           "<i>%s</i>" % esc(clean_tagline(SHOP.get("tagline", "Жидкости · одноразки · поды · расходники"))), ""]
    if n:
        cap += ["🛒 В корзине: <b>%d шт · %s</b>" % (n, rub(total)), ""]
    cap.append(contacts_block())
    if webapp_base():
        cap += ["", "✨ Витрина с фото, поиском и топом покупателей — кнопка <b>🛍 Витрина</b> внизу чата"]
    if SHOP.get("announcement"):
        cap += ["", "📣 " + esc(SHOP["announcement"])]
    rows = [[btn("🛍 Каталог", "cat")],
            [btn("🛒 Корзина" + (" · %d" % n if n else ""), "cart"), btn("📦 Мои заказы", "orders")],
            [btn("🏆 Топ покупателей", "top"), btn("ℹ️ Доставка", "info")]]
    if SHOP.get("reviews_url"):
        rows.append([btn("⭐️ Отзывы", url=SHOP["reviews_url"]),
                     btn("💬 Менеджер", url="https://t.me/" + SHOP.get("pickup_contact", "Juug_shopp"))])
    if int(u.get("_id", 0)) in admins():
        rows.append([btn("⚙️ Наличие (в чате)", "A")])
    return "start.png", "\n".join(cap), kb(rows)


def screen_categories(u):
    rows, pair = [], []
    for c in CATALOG["categories"]:
        items = [p for p in CATALOG["products"] if p["cat"] == c["id"] and available_variants(p["id"])]
        if not items:
            continue
        pair.append(btn("%s %s · %d" % (c["emoji"], c["title"], len(items)), "c:" + c["id"]))
        if len(pair) == 2:
            rows.append(pair)
            pair = []
    if pair:
        rows.append(pair)
    n, _ = cart_total(u)
    rows.append([btn("← Меню", "home"), btn("🛒 Корзина" + (" · %d" % n if n else ""), "cart")])
    return "logo.jpg", "<b>🛍 Каталог</b>\n\nВыбирай раздел 👇", kb(rows)


def screen_category(u, cid):
    c = CATS.get(cid)
    if not c:
        return screen_categories(u)
    rows = [[btn("%s · %s" % (p["name"], price_label(p)), "p:" + p["id"])]
            for p in CATALOG["products"] if p["cat"] == cid and available_variants(p["id"])]
    n, _ = cart_total(u)
    rows.append([btn("← Разделы", "cat"), btn("🛒 Корзина" + (" · %d" % n if n else ""), "cart")])
    return "logo.jpg", "<b>%s %s</b>\n\nВыбери позицию 👇" % (c["emoji"], esc(c["title"])), kb(rows)


def screen_product(u, pid):
    p = PRODUCTS.get(pid)
    if not p:
        return screen_categories(u)
    cap = ["<b>🪒 %s</b>" % esc(p["name"]), "<i>%s</i>" % esc(CATS.get(p["cat"], {}).get("title", "")), "",
           "💳 <b>%s</b>" % price_label(p)]
    if p.get("pack"):
        cap.append("📦 Пачка %d шт — <b>%s</b>" % (p["pack"]["qty"], rub(p["pack"]["price"])))
    if p.get("tiers"):
        cap += ["", "<blockquote>" + "\n".join("от %d шт — %s/шт" % (mn, rub(up))
                                                for mn, up in sorted(p["tiers"])) + "</blockquote>"]
    if p.get("specs"):
        cap += ["", "<blockquote>" + "\n".join("✦ " + esc(s) for s in p["specs"]) + "</blockquote>"]
    avail = available_variants(pid)
    rows = []
    if avail:
        cap += ["", "👇 <b>%s</b> — выбирай:" % esc(p.get("variants_title", "Вкусы"))]
        pair = []
        for i in avail:
            _, stock = variant_state(pid, i)
            label = p["variants"][i]["name"] + (" · ост. %d" % stock if stock <= 3 else "")
            pair.append(btn(label, "v:%s:%d:%d" % (pid, i, min_qty(p))))
            if len(pair) == 2 or len(label) > 18:
                rows.append(pair)
                pair = []
        if pair:
            rows.append(pair)
    else:
        cap += ["", "😔 Сейчас нет в наличии"]
    n, _ = cart_total(u)
    rows.append([btn("← Назад", "c:" + p["cat"]), btn("🛒 Корзина" + (" · %d" % n if n else ""), "cart")])
    return p["image"], "\n".join(cap)[:1024], kb(rows)


def in_cart(u, pid, vi):
    return sum(it["qty"] for it in u["cart"] if it["pid"] == pid and it["vi"] == vi)


def screen_qty(u, pid, vi, qty):
    p = PRODUCTS.get(pid)
    if not p or vi >= len(p["variants"]):
        return screen_categories(u)
    var = p["variants"][vi]
    _, stock = variant_state(pid, vi)
    room = max(0, stock - in_cart(u, pid, vi))
    mq = min_qty(p)
    qty = max(mq, min(qty, room)) if room >= mq else mq
    total = price_for(p, qty)
    cap = ["<b>🪒 %s</b>" % esc(p["name"]),
           "%s: <b>%s</b>" % (esc(p.get("variants_title", "Вкус")).rstrip("ы").rstrip("а"), esc(var["name"])), "",
           "Количество: <b>%d шт</b>" % qty, "Сумма: <b>%s</b>" % rub(total),
           "<i>В наличии: %d шт%s</i>" % (stock, (", в корзине уже %d" % in_cart(u, pid, vi)) if in_cart(u, pid, vi) else "")]
    if p.get("pack") and qty < p["pack"]["qty"]:
        cap.append("<i>💡 Возьми %d шт — будет %s</i>" % (p["pack"]["qty"], rub(p["pack"]["price"])))
    step = 5 if p.get("tiers") else 1
    rows = []
    if room >= mq:
        rows.append([btn("➖", "v:%s:%d:%d" % (pid, vi, max(mq, qty - step))), btn("%d шт" % qty, "noop"),
                     btn("➕", "v:%s:%d:%d" % (pid, vi, qty + step))])
        rows.append([btn("🛒 В корзину · %s" % rub(total), "add:%s:%d:%d" % (pid, vi, qty))])
    else:
        cap.append("\n⚠️ Больше этого вкуса нет — всё уже в корзине.")
    rows.append([btn("← К выбору", "p:" + pid)])
    return p["image"], "\n".join(cap), kb(rows)


def screen_cart(u):
    lines = lines_of(u["cart"])
    if not lines:
        return "logo.jpg", "<b>🛒 Корзина</b>\n\nПока пусто. Загляни в каталог 👇", kb(
            [[btn("🛍 Каталог", "cat")], [btn("← Меню", "home")]])
    cap = ["<b>🛒 Корзина</b>", ""]
    rows = []
    for idx, (it, p, vname, sm) in enumerate(lines):
        cap.append("<b>%d.</b> %s — %s\n     %d шт = <b>%s</b>" % (idx + 1, esc(p["name"]), esc(vname), it["qty"], rub(sm)))
        step = 5 if p.get("tiers") else 1
        rows.append([btn("%d. %s" % (idx + 1, vname[:16]), "noop"), btn("➖", "ci:%d:-%d" % (idx, step)),
                     btn("➕", "ci:%d:+%d" % (idx, step)), btn("✕", "ci:%d:x" % idx)])
    n, total = cart_total(u)
    cap += ["", "🚚 Доставка: <b>бесплатно</b>", "Итого: <b>%d шт · %s</b>" % (n, rub(total))]
    caption = "\n".join(cap)
    if len(caption) > 1024:
        caption = caption[:990] + "\n…\nИтого: <b>%s</b>" % rub(total)
    rows.append([btn("✅ Оформить доставку · %s" % rub(total), "co")])
    rows.append([btn("🛍 Ещё товары", "cat"), btn("🗑 Очистить", "clr")])
    rows.append([btn("← Меню", "home")])
    return "logo.jpg", caption, kb(rows)


def screen_ask(text, back="cart", skip=None):
    rows = []
    if skip:
        rows.append([btn("Пропустить →", skip)])
    rows.append([btn("← Назад", back)])
    return "logo.jpg", text, kb(rows)


def screen_pay(u):
    cap = "<b>💳 Оплата</b>\n\nКак будешь платить курьеру?"
    rows = [[btn("💵 Наличными", "co:p:cash"), btn("💳 Переводом", "co:p:transfer")], [btn("← Корзина", "cart")]]
    return "logo.jpg", cap, kb(rows)


def screen_change(u):
    _, total = cart_total(u)
    rows, row = [], []
    for b in (100, 200, 500, 1000, 2000, 5000):
        if b >= total:
            row.append(btn("%s" % rub(b), "co:ch:%d" % b))
            if len(row) == 3:
                rows.append(row)
                row = []
    if row:
        rows.append(row)
    rows.append([btn("Без сдачи", "co:ch:0")])
    return "logo.jpg", "<b>💵 Наличными</b>\n\nС какой купюры нужна сдача? (к оплате %s)" % rub(total), kb(rows)


def screen_confirm(u):
    co = u.get("co", {})
    cap = "<b>📝 Проверь заказ</b>\n\n" + order_summary(u["cart"], co)
    rows = [[btn("✅ Подтвердить заказ", "co:ok")], [btn("✏️ Комментарий", "co:cm"), btn("← Корзина", "cart")]]
    return "logo.jpg", cap[:1024], kb(rows)


def screen_orders(u):
    ids = u.get("orders", [])[-7:][::-1]
    if not ids:
        return "logo.jpg", "<b>📦 Мои заказы</b>\n\nЗаказов пока нет.", kb(
            [[btn("🛍 Каталог", "cat")], [btn("← Меню", "home")]])
    cap = ["<b>📦 Мои заказы</b>", ""]
    for oid in ids:
        o = ORDERS["items"].get(str(oid))
        if o:
            cap.append("<b>№%s</b> · %s · %s\n%s" % (oid, o["date"], rub(o["total"]), STATUS.get(o["status"], o["status"])))
    return "logo.jpg", "\n".join(cap)[:1024], kb([[btn("← Меню", "home")]])


def screen_info(u):
    cap = ("<b>ℹ️ Доставка</b>\n\n🚚 Доставляем по Златоусту <b>бесплатно</b>.\n"
           "⛔️ Не возим в: %s.\n\n💳 Оплата курьеру — наличными или переводом.\n\n%s"
           "\n\n🔞 Продажа только лицам старше 18 лет." % (esc(zone_names()), contacts_block()))
    return "logo.jpg", cap, kb([[btn("← Меню", "home")]])


def screen_top(u):
    rows = top_buyers(10)
    pz = prizes()
    cap = ["<b>🏆 Топ месяца · %s</b>" % MONTHS[datetime.now().month - 1], ""]
    for i in range(max(len(rows), 3 if any(pz) else 0)):
        if i < len(rows):
            n, s = rows[i]
            line = "%s %s — <b>%s</b>" % (MEDALS[i] if i < 3 else "%d." % (i + 1), esc(n), rub(s))
        else:
            line = "%s <i>место свободно</i>" % MEDALS[i]
        if i < 3 and pz[i]:
            line = "🎁 <i>%s</i>\n%s" % (esc(pz[i]), line)
        cap.append(line)
    if not rows:
        cap.append("\nПока пусто — стань первым!")
    cap.append("\nСчитаются доставленные заказы. Итоги — 1-го числа, бот пришлёт всем.")
    return "logo.jpg", "\n".join(cap), kb([[btn("← Меню", "home")]])


def screen_promo(u):
    return screen_home(u)


# ── наличие в чате (запасной вариант для админа) ──
def screen_admin(u):
    cap = "<b>⚙️ Наличие в чате</b>\n\nУдобнее — в Mini App: кнопка <b>⚙️ Админка</b> внизу.\nЗдесь можно быстро скрыть вкус или поправить остаток."
    rows = [[btn("%s %s" % (c["emoji"], c["title"]), "Asc:" + c["id"])] for c in CATALOG["categories"]]
    rows.append([btn("← Меню", "home")])
    return "logo.jpg", cap, kb(rows)


def screen_admin_stock_cat(u, cid):
    rows = [[btn(p["name"], "Asp:" + p["id"])] for p in CATALOG["products"] if p["cat"] == cid]
    rows.append([btn("← Разделы", "A")])
    return "logo.jpg", "<b>🗂 Наличие</b>\n\nВыбери товар:", kb(rows)


def screen_admin_stock_product(u, pid):
    p = PRODUCTS[pid]
    rows = []
    for i, var in enumerate(p["variants"]):
        off, stock = variant_state(pid, i)
        mark = "🔴" if (off or stock <= 0) else "🟢"
        rows.append([btn("%s %s · %d" % (mark, var["name"], stock), "Ast:%s:%d" % (pid, i)),
                     btn("−1", "Asd:%s:%d:-1" % (pid, i)), btn("+1", "Asd:%s:%d:1" % (pid, i)),
                     btn("+10", "Asd:%s:%d:10" % (pid, i))])
    rows.append([btn("← Товары", "Asc:" + p["cat"])])
    cap = "<b>%s</b>\n\nНазвание — скрыть/показать. Кнопки — поправить остаток.\n🟢 в наличии · 🔴 нет" % esc(p["name"])
    return p["image"], cap, kb(rows)


# ───────────────────────── показ экрана ─────────────────────────
def show(uid, scr, new=False):
    photo, caption, markup = scr
    u = user(uid)
    mid = u.get("mid")
    if mid and not new:
        if u.get("photo") == photo:
            r = safe("editMessageCaption", {"chat_id": uid, "message_id": mid, "caption": caption,
                                            "parse_mode": "HTML", "reply_markup": markup})
            if r is not None or _LAST_ERR["nm"]:
                return
        else:
            media_val, files = photo_ref(photo)
            media = {"type": "photo", "media": media_val, "caption": caption, "parse_mode": "HTML"}
            r = safe("editMessageMedia", {"chat_id": uid, "message_id": mid, "media": media,
                                          "reply_markup": markup}, files)
            if r is not None:
                remember_photo(photo, r)
                u["photo"] = photo
                return
    media_val, files = photo_ref(photo)
    params = {"chat_id": uid, "caption": caption, "parse_mode": "HTML", "reply_markup": markup}
    if files:
        r = safe("sendPhoto", params, files)
    else:
        params["photo"] = media_val
        r = safe("sendPhoto", params)
    if r is None:
        r = safe("sendMessage", {"chat_id": uid, "text": caption, "parse_mode": "HTML", "reply_markup": markup})
    if r:
        remember_photo(photo, r)
        if mid:
            safe("deleteMessage", {"chat_id": uid, "message_id": mid})
        u["mid"] = r["message_id"]
        u["photo"] = photo


def toast(cq_id, text=None, alert=False):
    safe("answerCallbackQuery", {"callback_query_id": cq_id, "text": text, "show_alert": alert})


# ───────────────────────── действия курьера ─────────────────────────
def start_shift(uid):
    c = couriers()[str(uid)]
    c["on"] = True
    today = datetime.now().strftime("%Y-%m-%d")
    if today not in c.setdefault("days", []):
        c["days"].append(today)


def courier_take(uid, o):
    if o["status"] != "new" or o.get("courier"):
        return "Этот заказ уже взял другой курьер."
    if not couriers()[str(uid)].get("on"):
        start_shift(uid)
    o["courier"] = int(uid)
    o["status"] = "taken"
    o["taken_ts"] = time.time()
    refresh_cards(o)
    if not any(str(m[0]) == str(uid) for m in o.get("msgs", [])):
        send_card(int(uid), o, "m")
    tell_customer(o, "taken")
    return None


def courier_owns(uid, o):
    return str(o.get("courier")) == str(uid) and o["status"] in ACTIVE


# ───────────────────────── обработка нажатий ─────────────────────────
def handle_callback(cq):
    uid = cq["from"]["id"]
    u = user(uid)
    u["_id"] = uid
    data = cq.get("data", "")
    msg = cq.get("message") or {}
    is_admin = uid in admins()

    # ── карточки заказов (админ) ──
    if data.startswith("Ao:") or data.startswith("Aa:"):
        if not is_admin:
            return toast(cq["id"], "Нет доступа")
        kind, oid, arg = data.split(":")
        o = ORDERS["items"].get(oid)
        if not o:
            return toast(cq["id"], "Заказ не найден")
        changed = set_status(o, arg) if kind == "Ao" else assign(o, int(arg))
        persist()
        toast(cq["id"], "Готово" if changed else "Без изменений")
        return

    # ── фото и объявления о новинках ──
    if data[:3] in ("Bs:", "Bf:", "Bx:"):
        if not is_admin:
            return toast(cq["id"], "Нет доступа")
        msg = cq.get("message") or {}
        if msg.get("message_id"):
            safe("editMessageReplyMarkup", {"chat_id": uid, "message_id": msg["message_id"], "reply_markup": {"inline_keyboard": []}})
        if data == "Bx:":
            STATE["bc"].pop(str(uid), None)
            u.pop("await_bc_photo", None)
            persist()
            return toast(cq["id"], "Рассылка отменена")
        if data == "Bf:":
            if str(uid) not in STATE["bc"]:
                return toast(cq["id"], "Черновик уже отправлен или отменён", True)
            u["await_bc_photo"] = True
            persist()
            safe("sendMessage", {"chat_id": uid, "text": "🖼 Пришли фото для рассылки одним сообщением."})
            return toast(cq["id"])
        if bc_run(uid):
            return toast(cq["id"], "Рассылка пошла 📣")
        return toast(cq["id"], "Черновик уже отправлен или отменён", True)

    if data[:3] in ("Ap:", "An:", "Ax:"):
        if not is_admin:
            return toast(cq["id"], "Нет доступа")
        pid = data[3:]
        if data.startswith("Ap:"):
            ask_photo(uid, pid, pid not in STATE.get("announced", []))
            return toast(cq["id"])
        if data.startswith("Ax:"):
            u.pop("await_photo", None)
            return toast(cq["id"], "Отменено")
        u.pop("await_photo", None)
        if pid in STATE.get("announced", []):
            return toast(cq["id"], "Уже объявлено")
        announce_product(pid, skip=uid)
        return toast(cq["id"], "Рассылка пошла 📣")

    # ── карточки заказов (курьер) ──
    if data[:3] in ("Cx:", "Cy:", "Cn:"):
        if not is_courier(uid):
            return toast(cq["id"], "Ты не курьер. Напиши /courier пароль", True)
        o = ORDERS["items"].get(data[3:])
        if not o:
            return toast(cq["id"], "Заказ не найден")
        msg = cq.get("message") or {}
        where = {"chat_id": uid, "message_id": msg.get("message_id")}
        mine = courier_owns(uid, o)
        if data[:2] == "Cn" or not courier_can_cancel(uid, o):
            if msg.get("message_id") and o["status"] in ACTIVE:
                safe("editMessageReplyMarkup", dict(where, reply_markup=courier_mine_kb(o) if mine else courier_offer_kb(o)))
            return toast(cq["id"], None if data[:2] == "Cn" else "Этот заказ уже не отменить")
        if data[:2] == "Cx":
            if msg.get("message_id"):
                safe("editMessageReplyMarkup", dict(where, reply_markup=courier_confirm_kb(o)))
            return toast(cq["id"], "Точно отменить? Товар вернётся в наличие")
        courier_cancel(uid, o)
        persist()
        refresh_staff_keyboards(skip=uid)
        return toast(cq["id"], "Заказ №%s отменён" % o["id"])

    if data[:3] in ("Ct:", "Cg:", "Cd:", "Cr:"):
        if not is_courier(uid):
            return toast(cq["id"], "Ты не курьер. Напиши /courier пароль", True)
        o = ORDERS["items"].get(data[3:])
        if not o:
            return toast(cq["id"], "Заказ не найден")
        k = data[:2]
        if k == "Ct":
            err = courier_take(uid, o)
            note = err or "Заказ твой! За него: %s" % rub(items_count(o) * PER_ITEM)
        elif not courier_owns(uid, o):
            note = "Это не твой заказ"
        elif k == "Cg":
            set_status(o, "delivering")
            note = "Удачной дороги 🚗"
        elif k == "Cd":
            set_status(o, "done")
            note = "+%s 💰" % rub(items_count(o) * PER_ITEM)
        else:
            assign(o, 0, by_admin=False)
            note = "Заказ вернулся в общий список"
        persist()
        toast(cq["id"], note, alert=k == "Ct" and bool(note) and note.startswith("Этот"))
        return

    if data == "noop":
        return toast(cq["id"])

    # ── покупатель отменяет свой заказ ──
    if data[:3] in ("Ux:", "Uy:", "Un:"):
        o = ORDERS["items"].get(data[3:])
        if not o or str(o.get("uid")) != str(uid):
            return toast(cq["id"], "Заказ не найден")
        where = {"chat_id": uid, "message_id": msg.get("message_id")}
        why = no_cancel_text(o)
        if why:
            if msg.get("message_id"):
                safe("editMessageReplyMarkup", dict(where, reply_markup=kb([])))
            return toast(cq["id"], why, True)
        if data[:2] == "Uy":
            toast(cq["id"], "Отменяю заказ №%s" % o["id"])
            return customer_cancel(uid, o["id"])
        if msg.get("message_id"):
            safe("editMessageReplyMarkup", dict(where, reply_markup=cancel_kb(o, data[:2] == "Ux")))
        return toast(cq["id"], "Точно отменить?" if data[:2] == "Ux" else "Заказ остаётся 👌")

    # старые кнопки магазина в чате больше не работают: всё в мини-аппе
    toast(cq["id"], "Магазин теперь открывается кнопкой «🛍 Витрина» внизу")
    welcome(uid)
    persist()
    return

    if data.startswith("age:"):
        if data == "age:y":
            u["age_ok"] = True
            toast(cq["id"], "Добро пожаловать 🖤")
            send_keyboard(uid)
            show(uid, screen_home(u), new=bool(webapp_base()))
        else:
            u["age_denied"] = True
            toast(cq["id"])
            safe("editMessageCaption", {"chat_id": uid, "message_id": msg.get("message_id"),
                                        "caption": "Извини, бот доступен только с 18 лет."})
        persist()
        return

    if u.get("age_denied"):
        return toast(cq["id"], "Доступ только с 18 лет", True)
    if not u.get("age_ok"):
        toast(cq["id"])
        return show(uid, screen_age())

    note, scr = None, None
    if data == "home":
        u.pop("await", None)
        scr = screen_home(u)
    elif data == "cat":
        scr = screen_categories(u)
    elif data.startswith("c:"):
        scr = screen_category(u, data[2:])
    elif data.startswith("p:"):
        scr = screen_product(u, data[2:])
    elif data.startswith("v:"):
        _, pid, vi, q = data.split(":")
        vi, q = int(vi), int(q)
        if pid in PRODUCTS and vi < len(PRODUCTS[pid]["variants"]) and not variant_available(pid, vi):
            note, scr = "Этого уже нет в наличии 😔", screen_product(u, pid)
        else:
            scr = screen_qty(u, pid, vi, q)
    elif data.startswith("add:"):
        _, pid, vi, q = data.split(":")
        vi, q = int(vi), int(q)
        p = PRODUCTS.get(pid)
        if p and vi < len(p["variants"]) and variant_available(pid, vi):
            _, stock = variant_state(pid, vi)
            q = min(q, stock - in_cart(u, pid, vi))
            if q < min_qty(p):
                note = "Больше нет в наличии — всё уже в корзине"
            else:
                for it in u["cart"]:
                    if it["pid"] == pid and it["vi"] == vi:
                        it["qty"] += q
                        break
                else:
                    u["cart"].append({"pid": pid, "vi": vi, "qty": q})
                n, total = cart_total(u)
                note = "✅ Добавлено! В корзине %d шт · %s" % (n, rub(total))
            scr = screen_product(u, pid)
        else:
            note, scr = "Этого уже нет в наличии 😔", screen_categories(u)
    elif data == "cart":
        u.pop("await", None)
        scr = screen_cart(u)
    elif data.startswith("ci:"):
        _, idx, op = data.split(":")
        idx = int(idx)
        lines = lines_of(u["cart"])
        if 0 <= idx < len(lines):
            it, p = lines[idx][0], lines[idx][1]
            if op == "x":
                u["cart"].remove(it)
            else:
                nq = it["qty"] + int(op)
                _, stock = variant_state(p["id"], it["vi"])
                if nq < min_qty(p):
                    u["cart"].remove(it)
                elif nq > stock:
                    note = "Больше нет в наличии (всего %d шт)" % stock
                else:
                    it["qty"] = nq
        scr = screen_cart(u)
    elif data == "clr":
        u["cart"] = []
        note, scr = "Корзина очищена", screen_cart(u)
    elif data == "co":
        if not u["cart"]:
            scr = screen_cart(u)
        else:
            err = check_stock(u["cart"])
            if err:
                note, scr = err, screen_cart(u)
            else:
                u["co"] = {"method": "delivery"}
                u["await"] = "address"
                scr = screen_ask("<b>🚚 Доставка — бесплатно</b>\n\nНапиши в чат <b>адрес в Златоусте</b>: улица, дом, "
                                 "подъезд, квартира 👇\n\n⛔️ Не возим в: %s." % esc(zone_names()), back="cart")
    elif data.startswith("co:p:"):
        u.setdefault("co", {})["pay"] = data[5:]
        if data[5:] == "cash":
            scr = screen_change(u)
        else:
            u["co"]["change"] = 0
            u["await"] = "comment"
            scr = screen_ask("Есть комментарий к заказу? Напиши или жми «Пропустить».", back="cart", skip="co:sk")
    elif data.startswith("co:ch:"):
        u.setdefault("co", {})["change"] = int(data[6:])
        u["await"] = "comment"
        scr = screen_ask("Есть комментарий к заказу? Напиши или жми «Пропустить».", back="cart", skip="co:sk")
    elif data == "co:sk":
        u.pop("await", None)
        scr = screen_confirm(u)
    elif data == "co:cm":
        u["await"] = "comment"
        scr = screen_ask("✏️ Напиши комментарий к заказу 👇", back="co:sk")
    elif data == "co:ok":
        res = place_order(uid, cq["from"], u["cart"], u.get("co", {}))
        if isinstance(res, str):
            toast(cq["id"], res, True)
            persist()
            return show(uid, screen_cart(u))
        u["cart"] = []
        u.pop("co", None)
        u.pop("await", None)
        toast(cq["id"], "Заказ оформлен!")
        persist()
        cap = ("<b>🎉 Заказ №%s оформлен!</b>\n\n%s\n\nКурьер скоро свяжется с тобой. "
               "Статус заказа будет приходить сюда." % (res["id"], res["summary"]))
        show(uid, ("logo.jpg", cap[:1024], kb([[btn("📦 Мои заказы", "orders")], [btn("← Меню", "home")]])))
        refresh_staff_keyboards("🆕 Новый заказ №%s — данные в панели обновлены." % res["id"])
        return
    elif data == "orders":
        scr = screen_orders(u)
    elif data == "info":
        scr = screen_info(u)
    elif data == "top":
        scr = screen_top(u)
    elif data == "promo":
        scr = screen_promo(u)
    elif data.startswith("A"):
        if not is_admin:
            return toast(cq["id"], "Нет доступа")
        if data == "A":
            scr = screen_admin(u)
        elif data.startswith("Asc:"):
            scr = screen_admin_stock_cat(u, data[4:])
        elif data.startswith("Asp:"):
            scr = screen_admin_stock_product(u, data[4:])
        elif data.startswith("Ast:"):
            _, pid, vi = data.split(":")
            off, stock = variant_state(pid, int(vi))
            set_stock(pid, int(vi), off=not off)
            scr = screen_admin_stock_product(u, pid)
        elif data.startswith("Asd:"):
            _, pid, vi, d = data.split(":")
            change_stock(pid, int(vi), int(d))
            scr = screen_admin_stock_product(u, pid)
    if scr is None:
        scr = screen_home(u)
    toast(cq["id"], note)
    show(uid, scr)
    persist()


# ───────────────────────── данные из Mini App ─────────────────────────
def handle_webapp_order(m, u, uid, d):
    raw = d.get("i")
    if not isinstance(raw, list) or not 0 < len(raw) <= 60:
        send_keyboard(uid, "Не получилось прочитать заказ из витрины. Попробуй ещё раз 🙏")
        return
    items = []
    for row in raw:
        try:
            pid, vi, qty = str(row[0]), int(row[1]), int(row[2])
        except Exception:
            continue
        p = PRODUCTS.get(pid)
        if not p or not (0 <= vi < len(p["variants"])) or not (min_qty(p) <= qty <= 999):
            continue
        for it in items:
            if it["pid"] == pid and it["vi"] == vi:
                it["qty"] += qty
                break
        else:
            items.append({"pid": pid, "vi": vi, "qty": qty})
    if not items:
        send_keyboard(uid, "В заказе не нашлось доступных товаров. Открой витрину заново 👇")
        return
    co = {"method": "delivery", "address": str(d.get("a", ""))[:300].strip(),
          "phone": str(d.get("ph", ""))[:40].strip() or None}
    geo = d.get("geo")
    if isinstance(geo, list) and len(geo) == 2:
        try:
            co["geo"] = [round(float(geo[0]), 6), round(float(geo[1]), 6)]
        except (TypeError, ValueError):
            pass
    if str(d.get("c", "")).strip():
        co["comment"] = str(d.get("c"))[:300].strip()
    co["pay"] = "transfer" if d.get("p") == "t" else "cash"
    try:
        ch = int(d.get("ch") or 0)
    except Exception:
        ch = 0
    co["change"] = ch if (co["pay"] == "cash" and ch in (100, 200, 500, 1000, 2000, 5000)) else 0
    res = place_order(uid, m["from"], items, co)
    if res == BAN_TEXT:
        return send_keyboard(uid, "🚫 " + BAN_TEXT)
    if isinstance(res, str):
        send_keyboard(uid, "😔 " + esc(res) + "\nОткрой витрину заново — наличие обновится 👇")
        persist()
        return
    note = ""
    try:
        if int(d.get("t", res["total"])) != res["total"]:
            note = "\n<i>Сумма пересчитана по актуальным ценам.</i>"
    except Exception:
        pass
    send_keyboard(uid, ("<b>🎉 Заказ №%s оформлен!</b>\n\n%s%s\n\nКурьер скоро свяжется с тобой. "
                        "Статус заказа будет приходить сюда." % (res["id"], res["summary"], note))[:4000])
    if res["status"] in CUSTOMER_CANCELABLE:
        cancel_offer(res, "Передумал? Заказ №%s можно отменить, пока курьер не выехал 👇" % res["id"], temp=True)
    persist()
    refresh_staff_keyboards("🆕 Новый заказ №%s — данные в панели обновлены." % res["id"], skip=uid)


def handle_admin_batch(uid, d):
    if uid not in admins():
        return send_keyboard(uid, "Нет доступа к админке.")
    if isinstance(d.get("bc"), str) and d["bc"].strip():
        STATE["bc"][str(uid)] = {"text": d["bc"].strip()[:3500], "photo": None}
        persist()
        return bc_preview(uid)
    report = []
    for pid, row in list((d.get("pr") or {}).items())[:200]:
        p = PRODUCTS.get(pid)
        if not p or not isinstance(row, list):
            continue
        try:
            np_ = max(1, min(int(row[0]), 1000000))
            pk = max(1, min(int(row[1]), 1000000)) if len(row) > 1 and row[1] and p.get("pack") else 0
            tl = [max(1, min(int(x), 1000000)) for x in row[2]] if len(row) > 2 and row[2] and p.get("tiers") else 0
        except (Exception,):
            continue
        old = p["price"]
        o = {"p": np_}
        if pk:
            o["pk"] = pk
        if tl and len(tl) == len(p["tiers"]):
            o["t"] = tl
        STATE["pr"][pid] = o
        apply_price(p)
        report.append("💰 %s: %s%s" % (esc(p["name"]), (rub(old) + " → ") if old != np_ else "", rub(np_)) +
                      ((" · пачка %s" % rub(pk)) if pk else "") + ((" · от кол-ва: " + ", ".join(rub(x) for x in tl)) if tl else ""))
    stock_rows = d.get("s") or []
    if stock_rows:
        if d.get("cv") != catalog_version():
            report.append("⚠️ Остатки не сохранены: каталог в витрине и в боте отличается. "
                          "Загрузите одинаковый catalog.json в оба места.")
        else:
            n = 0
            for row in stock_rows:
                try:
                    pi, vi, val = int(row[0]), int(row[1]), int(row[2])
                    p = CATALOG["products"][pi]
                    if not 0 <= vi < len(p["variants"]):
                        continue
                except (Exception,):
                    continue
                if val < 0:
                    set_stock(p["id"], vi, off=True)
                else:
                    set_stock(p["id"], vi, stock=min(val, 99999), off=False)
                n += 1
            report.append("📦 Остатки обновлены: %d позиций." % n)
    for row in d.get("oc") or []:
        try:
            o = ORDERS["items"].get(str(int(row[0])))
            if o and assign(o, int(row[1] or 0)):
                report.append("🛵 №%s → %s" % (o["id"], courier_name(o["courier"]) if o.get("courier") else "без курьера"))
        except (Exception,):
            continue
    if "pg" in d:
        try:
            user(uid)["pg_a"] = max(0, int(d["pg"]))
            report.append("📄 Заказы с %d-го" % (user(uid)["pg_a"] + 1))
        except (Exception,):
            pass
    if isinstance(d.get("dl"), dict):
        for pid, fee in list(d["dl"].items())[:200]:
            try:
                fee = max(0, min(int(fee), 5000))
            except (Exception,):
                continue
            if pid not in PRODUCTS:
                continue
            if fee:
                STATE["dl"][pid] = fee
            else:
                STATE["dl"].pop(pid, None)
            report.append("🚚 %s: доставка %s" % (esc(PRODUCTS[pid]["name"]), rub(fee) if fee else "бесплатно"))
    if d.get("tr") == 1:
        STATE["top_reset"] = time.time()
        report.append("🏆 Топ обнулён — считаем заново с этой минуты.")
    if isinstance(d.get("pz"), list) and len(d["pz"]) == 3:
        STATE["prizes"] = [str(x or "").strip()[:60] for x in d["pz"]]
        report.append("🏆 Призы месяца: " + " / ".join(x or "—" for x in STATE["prizes"]))
    for row in d.get("os") or []:
        try:
            o = ORDERS["items"].get(str(int(row[0])))
            if o and set_status(o, str(row[1])):
                report.append("🧾 №%s: %s" % (o["id"], STATUS.get(o["status"])))
        except (Exception,):
            continue
    # блокировка: по номеру заказа, разблокировка: по uid
    for oid in (d.get("bl") or [])[:20]:
        o = ORDERS["items"].get(str(oid))
        if o:
            report.append(ban_by_order(o))
    for b in (d.get("ub") or [])[:20]:
        line = unban(b)
        if line:
            report.append(line)
    # удаление позиций: добавленные вручную — насовсем, из основного каталога — убираем из продажи (можно вернуть)
    for pid in [str(x) for x in (d.get("dp") or [])]:
        if pid in PRODUCTS and not PRODUCTS[pid].get("custom") and pid not in STATE["hp"]:
            STATE["hp"].append(pid)
            report.append("🗑 Убрано из продажи: %s" % esc(PRODUCTS[pid]["name"]))
    for pid in [str(x) for x in (d.get("up") or [])]:
        if pid in STATE["hp"]:
            STATE["hp"].remove(pid)
            report.append("↩️ Снова в продаже: %s" % esc(PRODUCTS[pid]["name"] if pid in PRODUCTS else pid))
    removed = [str(pid) for pid in (d.get("dp") or []) if any(x["id"] == str(pid) for x in EXTRA)]
    if removed:
        EXTRA[:] = [x for x in EXTRA if x["id"] not in removed]
        for pid in removed:
            for k in [k for k in STOCK if k.startswith(pid + ":")]:
                STOCK.pop(k, None)
            report.append("🗑 Товар удалён: %s" % esc(PRODUCTS[pid]["name"] if pid in PRODUCTS else pid))
    added = []
    for row in (d.get("np") or [])[:20]:
        try:
            cat, name, price, names = str(row[0]), str(row[1]).strip()[:40], int(row[2]), [str(n).strip()[:40] for n in row[3]]
            qty = max(0, min(int(row[4] if len(row) > 4 else 0), 9999))
            spec = str(row[5] if len(row) > 5 else "").strip()[:80]
        except (Exception,):
            continue
        names = [n for n in names if n][:40] or ["Стандарт"]
        if cat not in CATS or not name or price <= 0:
            continue
        pid = "x" + secrets.token_hex(3)
        EXTRA.append({"id": pid, "cat": cat, "name": name, "price": price, "image": "logo.jpg",
                      "specs": [spec] if spec else [], "variants_title": vt_for(cat),
                      "variants": [{"name": n, "stock": 0} for n in names], "custom": True})
        added.append((pid, len(names), qty))
        try:
            fee = max(0, min(int(row[6] if len(row) > 6 else 0), 5000))
        except (Exception,):
            fee = 0
        if fee:
            STATE["dl"][pid] = fee
        report.append("🆕 Товар добавлен: %s · %s · %d %s.%s" % (esc(name), rub(price), len(names), VT_ONE.get(vt_for(cat), "вариант"),
                                                               (" Доставка %s" % rub(fee)) if fee else ""))
    if removed or added:
        save_json(EXTRA_PATH, EXTRA)
        load_catalog()
        for pid, n, qty in added:
            for vi in range(n):
                set_stock(pid, vi, stock=qty)
    links = []
    for name in (d.get("nc") or [])[:10]:
        name = str(name).strip()[:24]
        if not name:
            continue
        code = secrets.token_urlsafe(6).replace("-", "x").replace("_", "y")
        STATE.setdefault("invites", {})[code] = {"name": name, "ts": time.time()}
        report.append("🔗 Создана ссылка для курьера %s — она в сообщении выше." % esc(name))
        if BOT_USERNAME:
            links.append("🛵 Приглашение курьера <b>%s</b>\n\nhttps://t.me/%s?start=k%s\n\n"
                         "<i>Перешли это сообщение курьеру. Ссылка одноразовая и действует 7 дней.</i>" % (esc(name), BOT_USERNAME, code))
        else:
            links.append("🛵 Приглашение курьера <b>%s</b>: пусть напишет боту <code>/start k%s</code>" % (esc(name), code))
    nv_done = 0
    for row in (d.get("nv") or [])[:40]:
        try:
            pi, name, qty = int(row[0]), str(row[1]).strip()[:40], max(0, min(int(row[2] if len(row) > 2 else 0), 9999))
            p = CATALOG["products"][pi]
        except (Exception,):
            continue
        if not name or any(v["name"].lower() == name.lower() for v in p["variants"]):
            continue
        x = next((x for x in EXTRA if x["id"] == p["id"]), None)
        if x:
            x["variants"].append({"name": name, "stock": 0})
        else:
            STATE["xv"].setdefault(p["id"], []).append(name)
        load_catalog()
        set_stock(p["id"], len(PRODUCTS[p["id"]]["variants"]) - 1, stock=qty)
        nv_done += 1
        report.append("%s %s: новый %s «%s» (%d шт)" % ("🎨" if vt_one(p) == "цвет" else "🍓", esc(p["name"]), vt_one(p), esc(name), qty))
    if nv_done:
        save_json(EXTRA_PATH, EXTRA)
    route_actions(uid, d, report, False)
    try:
        nk = max(0, min(int(d.get("gk") or 0), 10))
    except (Exception,):
        nk = 0
    if nk:
        keys = [new_theme_key() for _ in range(nk)]
        report.append("🔑 Создано ключей на тему «Гетто ЧБ»: %d — они в сообщении выше." % nk)
        links.append("🔑 <b>Ключи на тему «Гетто ЧБ»</b>\n\n" + "\n".join("<code>%s</code>" % k for k in keys) +
                     "\n\n<i>Каждый ключ — на одного покупателя. Пусть отправит его боту сообщением "
                     "или введёт в витрине: 👤 Профиль → «Есть ключ?».</i>")
    for cuid in d.get("rc") or []:
        c = couriers().pop(str(cuid), None)
        if c:
            report.append("🗑 Курьер %s удалён." % c["name"])
            send_keyboard(int(cuid), "Ты больше не курьер %s." % esc(SHOP_NAME))
    persist()
    for t in links:
        safe("sendMessage", {"chat_id": uid, "text": t, "parse_mode": "HTML", "disable_web_page_preview": True})
    send_keyboard(uid, "<b>✅ Сохранено</b>\n" + ("\n".join(report) if report else "Изменений не было."))
    refresh_staff_keyboards(skip=uid)
    # новые товары: просим фото и потом объявляем всем; «📷» у старого товара — просто ждём фото
    for i, (pid, n, qty) in enumerate(added):
        if i < len(added) - 1:
            safe("sendMessage", {"chat_id": uid, "parse_mode": "HTML", "text": "🆕 <b>%s</b> добавлен." % esc(product_label(pid)),
                                 "reply_markup": kb([[btn("📷 Добавить фото", "Ap:%s" % pid), btn("📣 Объявить без фото", "An:%s" % pid)]])})
        else:
            ask_photo(uid, pid, True)
    ph = str(d.get("ph") or "")
    if ph and ph in PRODUCTS and not added:
        ask_photo(uid, ph, False)


# ── маршрут: смена адреса и «курьер подъезжает» ──
def change_address(o, addr, geo):
    addr = str(addr or "").strip()[:120]
    if not addr or o["status"] not in ACTIVE:
        return False
    old = o.get("address") or ""
    o["address"] = addr
    try:
        o["geo"] = [round(float(geo[0]), 6), round(float(geo[1]), 6)] if isinstance(geo, list) and len(geo) == 2 else None
    except (Exception,):
        o["geo"] = None
    if old and old in (o.get("summary") or ""):
        o["summary"] = o["summary"].replace(esc(old), esc(addr)).replace(old, addr)
    else:
        o["summary"] = (o.get("summary") or "") + "\n📍 Новый адрес: %s" % esc(addr)
    refresh_cards(o)
    return True


def notify_arrival(o, mins):
    try:
        mins = max(0, min(int(mins or 0), 60))
    except (Exception,):
        mins = 0
    if mins:
        t = "🛵 Курьер %s будет у тебя примерно через <b>%d мин</b>.\nЗаказ №%s · %s\nПодготовь, пожалуйста, оплату и выходи 🙌" % (
            esc(SHOP_NAME), mins, o["id"], esc(o.get("address") or ""))
    else:
        t = "🛵 Курьер %s <b>уже на месте</b>!\nЗаказ №%s · %s\nВыходи, пожалуйста 🙌" % (esc(SHOP_NAME), o["id"], esc(o.get("address") or ""))
    return bool(safe("sendMessage", {"chat_id": o["uid"], "text": t, "parse_mode": "HTML"}))


def route_actions(uid, d, report, own_only):
    for row in (d.get("ea") or [])[:30]:
        try:
            o = ORDERS["items"].get(str(int(row[0])))
        except (Exception,):
            continue
        if not o or (own_only and not courier_owns(uid, o)):
            continue
        if change_address(o, row[1], row[2] if len(row) > 2 else None):
            report.append("📍 №%s: новый адрес — %s" % (o["id"], esc(o["address"])))
    for row in (d.get("nt") or [])[:10]:
        try:
            o = ORDERS["items"].get(str(int(row[0])))
        except (Exception,):
            continue
        if not o or o["status"] not in ACTIVE or (own_only and not courier_owns(uid, o)):
            continue
        if own_only and o["status"] == "taken":
            set_status(o, "delivering")
        ok = notify_arrival(o, row[1] if len(row) > 1 else 0)
        report.append(("📣 №%s: клиент предупреждён" if ok else "⚠️ №%s: не удалось написать клиенту (он заблокировал бота?)") % o["id"])


# ── фото товаров и объявления о новинках ──
def gh_conf():
    tok = (CONFIG.get("github_token") or "").strip()
    return tok, (CONFIG.get("github_repo") or "zomplyda-lab/juggshop").strip(), (CONFIG.get("github_branch") or "main").strip()


def gh_upload(path, data, message):
    """Кладёт файл в репозиторий витрины (GitHub Pages сам опубликует его через ~1 мин)."""
    tok, repo, branch = gh_conf()
    if not tok:
        return False, "нет github_token в config.json"
    body = json.dumps({"message": message, "branch": branch, "content": base64.b64encode(data).decode()}).encode()
    req = urllib.request.Request("https://api.github.com/repos/%s/contents/%s" % (repo, path), data=body, method="PUT",
                                 headers={"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json",
                                          "User-Agent": "juggshop-bot", "Content-Type": "application/json"})
    try:
        with opener().open(req, timeout=60) as r:
            r.read()
        return True, ""
    except urllib.error.HTTPError as e:
        return False, "GitHub ответил %s" % e.code
    except Exception as e:
        return False, str(e)[:120]


def tg_download(file_id):
    f = safe("getFile", {"file_id": file_id})
    if not f or not f.get("file_path"):
        return None
    with opener().open("https://api.telegram.org/file/bot%s/%s" % (TOKEN, f["file_path"]), timeout=60) as r:
        return r.read()


def product_label(pid):
    p = PRODUCTS.get(pid)
    return p["name"] if p else pid


def ask_photo(uid, pid, announce):
    user(uid)["await_photo"] = {"pid": pid, "ann": bool(announce)}
    rows = [[btn("📣 Объявить без фото", "An:%s" % pid)]] if announce else [[btn("Отмена", "Ax:%s" % pid)]]
    safe("sendMessage", {"chat_id": uid, "parse_mode": "HTML", "reply_markup": kb(rows),
                         "text": "📷 Пришли фото для <b>%s</b> одним сообщением (как фото, не файлом).\n%s" % (
                             esc(product_label(pid)),
                             "После фото сразу разошлю объявление о новинке всем покупателям." if announce
                             else "Оно заменит картинку товара в витрине.")})


def handle_product_photo(uid, m):
    u = user(uid)
    job = u.pop("await_photo", None)
    pid = job["pid"]
    if pid not in PRODUCTS:
        return send_keyboard(uid, "Товар не найден — возможно, его уже удалили.")
    sizes = sorted(m["photo"], key=lambda x: x.get("width", 0))
    best = sizes[-1]
    web = [x for x in sizes if x.get("width", 0) <= 1100] or sizes[:1]
    STATE["photo_fid"][pid] = best["file_id"]
    note = ""
    try:
        data = tg_download(web[-1]["file_id"])
    except Exception as e:
        data, note = None, str(e)[:120]
    if data:
        name = "%s-%s.jpg" % (re.sub(r"[^a-zA-Z0-9_-]", "", pid) or "p", time.strftime("%y%m%d%H%M%S"))
        try:
            os.makedirs(IMAGES, exist_ok=True)
            with open(os.path.join(IMAGES, name), "wb") as f:
                f.write(data)
        except Exception:
            pass
        ok, err = gh_upload("img/" + name, data, "Фото товара: %s" % product_label(pid))
        if ok:
            STATE["img"][pid] = "img/" + name
            for x in EXTRA:
                if x["id"] == pid:
                    x["image"] = "img/" + name
            save_json(EXTRA_PATH, EXTRA)
            note = "✅ Фото поставлено в витрину — появится там через 1–2 минуты."
        else:
            note = ("⚠️ В витрину фото не попало: %s.\nЧтобы бот сам загружал фото на сайт, "
                    "добавь в config.json строку \"github_token\" (инструкция у разработчика)." % err)
    else:
        note = "⚠️ Не получилось скачать фото из Telegram. %s" % note
    persist()
    send_keyboard(uid, "📷 <b>%s</b>\n%s" % (esc(product_label(pid)), note))
    refresh_staff_keyboards(skip=uid)
    if job.get("ann"):
        announce_product(pid, skip=uid)


def announce_text(pid):
    p = PRODUCTS[pid]
    names = [v["name"] for v in p.get("variants", [])]
    vs = ", ".join(names[:8]) + (" и ещё %d" % (len(names) - 8) if len(names) > 8 else "")
    cat = CATS.get(p.get("cat"), {}).get("title", "")
    return ("🆕 <b>Новинка в %s</b>\n\n<b>%s</b>%s — %s\n%s\n\nУже в витрине — кнопка <b>🛍 Витрина</b> внизу 👇" % (
        esc(SHOP_NAME), esc(p["name"]), (" · " + esc(cat)) if cat else "", rub(p.get("price", 0)),
        ("%s: %s" % (esc(p.get("variants_title") or vt_for(p.get("cat"))), esc(vs))) if names and names != ["Стандарт"] else ""))


def announce_product(pid, skip=None):
    """Рассылка о новинке всем, кто писал боту. Идёт в фоне, ~20 сообщений в секунду."""
    if pid not in PRODUCTS:
        return
    if pid in STATE.setdefault("announced", []):
        return
    STATE["announced"].append(pid)
    persist()
    text, fid = announce_text(pid), STATE["photo_fid"].get(pid)
    targets = audience(skip)

    def run():
        ok = 0
        for t in targets:
            try:
                mk = keyboard_for(t)
            except Exception:
                mk = None
            if fid:
                r = safe("sendPhoto", {"chat_id": t, "photo": fid, "caption": text, "parse_mode": "HTML", "reply_markup": mk})
            else:
                r = safe("sendMessage", {"chat_id": t, "text": text, "parse_mode": "HTML", "reply_markup": mk})
            ok += 1 if r else 0
            time.sleep(0.05)
        for a in admins():
            safe("sendMessage", {"chat_id": a, "parse_mode": "HTML",
                                 "text": "📣 Объявление о «%s» получили <b>%d</b> из %d покупателей." % (esc(PRODUCTS.get(pid, {}).get("name", pid)), ok, len(targets))})
    threading.Thread(target=run, daemon=True).start()


def bc_targets(skip=None):
    return audience(skip)


def bc_kb():
    return {"inline_keyboard": [[{"text": "✅ Отправить всем", "callback_data": "Bs:"}],
                                [{"text": "🖼 Добавить фото", "callback_data": "Bf:"}, {"text": "✖ Отмена", "callback_data": "Bx:"}]]}


def bc_send(chat, b, kb=None):
    """Сообщение рассылки как его увидит покупатель (без HTML — текст уходит как написан)."""
    txt = b["text"]
    if b.get("photo"):
        if len(txt) <= 1000:
            return safe("sendPhoto", {"chat_id": chat, "photo": b["photo"], "caption": txt, "reply_markup": kb})
        safe("sendPhoto", {"chat_id": chat, "photo": b["photo"]})
    return safe("sendMessage", {"chat_id": chat, "text": txt, "reply_markup": kb, "disable_web_page_preview": False})


def bc_preview(uid):
    b = STATE["bc"].get(str(uid))
    if not b:
        return send_keyboard(uid, "Черновика рассылки нет — напиши текст в админке → «📣 Рассылка».")
    n = len(bc_targets(uid))
    safe("sendMessage", {"chat_id": uid, "parse_mode": "HTML",
                         "text": "📣 <b>Предпросмотр рассылки</b> — так сообщение увидят <b>%d</b> чел. Проверь и подтверди:" % n})
    bc_send(uid, b, bc_kb())


def bc_run(uid):
    b = STATE["bc"].pop(str(uid), None)
    persist()
    if not b:
        return False
    targets = bc_targets(uid)

    def run():
        ok = 0
        for t in targets:
            ok += 1 if bc_send(t, b) else 0
            time.sleep(0.05)
        STATE.setdefault("bc_log", []).append({"ts": time.time(), "by": uid, "n": len(targets), "ok": ok, "text": b["text"][:200]})
        STATE["bc_log"] = STATE["bc_log"][-30:]
        persist()
        for a in admins():
            safe("sendMessage", {"chat_id": a, "parse_mode": "HTML",
                                 "text": "📣 Рассылку получили <b>%d</b> из %d. Остальные, скорее всего, остановили бота." % (ok, len(targets))
                                 if ok < len(targets) else "📣 Рассылку получили все — <b>%d</b> чел." % ok})
    threading.Thread(target=run, daemon=True).start()
    return True


CUSTOMER_CANCELABLE = ("new", "accepted", "ready", "taken")


def customer_cancel(uid, oid):
    o = ORDERS["items"].get(str(oid))
    if not o or str(o.get("uid")) != str(uid):
        return send_keyboard(uid, "Не нашёл такой заказ.")
    why = no_cancel_text(o)
    if why:
        return send_keyboard(uid, why)
    cur = o.get("courier")
    set_status(o, "canceled", quiet=True)
    persist()
    note = "❌ Покупатель <b>%s</b> отменил заказ №%s (%s)." % (esc(o.get("name") or ""), o["id"], rub(int(o["total"])))
    if cur:
        safe("sendMessage", {"chat_id": int(cur), "text": note + "\nВезти не нужно.", "parse_mode": "HTML"})
    for a in admins():
        if str(a) != str(cur):
            safe("sendMessage", {"chat_id": a, "text": note, "parse_mode": "HTML"})
    refresh_staff_keyboards()
    send_keyboard(uid, "Заказ №%s отменён. Если передумаешь — просто оформи новый 🙂" % o["id"])


def handle_courier_batch(uid, d):
    if not is_courier(uid):
        return send_keyboard(uid, "Ты не курьер. Напиши /courier пароль")
    send_keyboard(uid, "<b>✅ Готово</b>\n" + "\n".join(courier_batch(uid, d)))
    refresh_staff_keyboards(skip=uid)


def courier_batch(uid, d):
    """Применяет отметки курьера, возвращает строки отчёта. Повтор той же отметки ничего не меняет."""
    report = []
    c = couriers()[str(uid)]
    if "pg" in d:
        try:
            user(uid)["pg_k"] = max(0, int(d["pg"]))
            report.append("📄 Свободные заказы с %d-го" % (user(uid)["pg_k"] + 1))
        except (Exception,):
            pass
    save_route(uid, d)
    if d.get("sh") == 1 and not c.get("on"):
        start_shift(uid)
        report.append("🟢 Смена начата (+%s за выход)." % rub(SHIFT_FEE))
    for oid in d.get("tk") or []:
        o = ORDERS["items"].get(str(oid))
        if o:
            err = courier_take(uid, o)
            report.append(("⚠️ №%s: " % oid + err) if err else "🛵 Взял №%s (+%s)" % (oid, rub(items_count(o) * PER_ITEM)))
    for oid in d.get("go") or []:
        o = ORDERS["items"].get(str(oid))
        if o and courier_owns(uid, o) and set_status(o, "delivering"):
            report.append("🚗 №%s в пути" % oid)
    for oid in d.get("dn") or []:
        o = ORDERS["items"].get(str(oid))
        if o and courier_owns(uid, o) and set_status(o, "done"):
            report.append("✅ №%s доставлен (+%s)" % (oid, rub(items_count(o) * PER_ITEM)))
    for oid in d.get("rl") or []:
        o = ORDERS["items"].get(str(oid))
        if o and courier_owns(uid, o) and assign(o, 0, by_admin=False):
            report.append("↩️ №%s вернул в общий список" % oid)
    for oid in d.get("cx") or []:
        o = ORDERS["items"].get(str(oid))
        if o and courier_cancel(uid, o):
            report.append("❌ №%s отменён, товар вернулся в наличие" % oid)
    route_actions(uid, d, report, True)
    if d.get("sh") == 0 and c.get("on"):
        c["on"] = False
        report.append("🔴 Смена закончена.")
    persist()
    st, _ = courier_stats(uid)
    report.append("\n💰 Сегодня: <b>%s</b> (выход %s + %d шт × %s)" % (
        rub(earned(st["d"])), rub(st["d"][0] * SHIFT_FEE), st["d"][1], rub(PER_ITEM)))
    return report


_API_DUE = {}


def api_flush(uid):
    """Через пару секунд после последней отметки обновляет кнопки в чатах — одним сообщением, а не на каждую."""
    with LOCK:
        if uid not in _API_DUE or time.time() < _API_DUE[uid][0] - 0.05:
            return
        lines = _API_DUE.pop(uid)[1]
        try:
            send_keyboard(uid, "<b>✅ Готово</b>\n" + "\n".join(lines), silent=True)
            refresh_staff_keyboards(skip=uid)
            persist()
        except Exception:
            traceback.print_exc()


def api_courier(body):
    """(код, ответ) на отметку из кабинета курьера."""
    try:
        uid, exp, sig, d = int(body["u"]), int(body["e"]), str(body["s"]), body.get("d") or {}
    except Exception:
        return 400, {"ok": 0}
    if not isinstance(d, dict) or exp < time.time() or not hmac.compare_digest(sig.encode(), api_sign(uid, exp).encode()):
        return 401, {"ok": 0}
    with LOCK:
        if not is_courier(uid):
            return 403, {"ok": 0}
        if set(d) == {"rt"}:                    # курьер просто переставил точки: молча запоминаем порядок
            save_route(uid, d)
            persist()
            return 200, {"ok": 1, "q": queue_rows(uid)}
        report = courier_batch(uid, d)
        old = [x for x in (_API_DUE.get(uid) or (0, []))[1] if not x.startswith("\n💰")]
        _API_DUE[uid] = (time.time() + 4, old + report)
        t = threading.Timer(4, api_flush, (uid,))
        t.daemon = True
        t.start()
        return 200, {"ok": 1, "msg": [re.sub(r"<[^>]+>", "", x).strip() for x in report[:-1]], "d": build_payload("k", uid)}


def api_get(body):
    """(код, ответ): свежие данные для открытой панели — все заказы целиком, без ограничений на длину ссылки."""
    try:
        uid, exp, sig, role = int(body["u"]), int(body["e"]), str(body["s"]), str(body["m"])
    except Exception:
        return 400, {"ok": 0}
    if role not in ("a", "k") or exp < time.time() or not hmac.compare_digest(
            sig.encode(), api_sign(uid, exp, "admin" if role == "a" else "cabinet").encode()):
        return 401, {"ok": 0}
    with LOCK:
        if not (uid in admins() if role == "a" else is_courier(uid)):
            return 403, {"ok": 0}
        u = user(uid)
        if time.time() - float(u.get("api_ok") or 0) > 3600:
            u["api_ok"] = int(time.time())
            persist()
        d = build_payload(role, uid)
        if role == "a":                         # здесь длина не ограничена
            d["bn"], d["cl"] = ban_rows(), closed_rows(30)
        return 200, {"ok": 1, "d": d}


class ApiHandler(BaseHTTPRequestHandler):
    timeout = 20

    def reply(self, code, obj=None):
        raw = json.dumps(obj or {}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.reply(200)

    def do_GET(self):
        self.reply(200 if self.path == "/api/ping" else 404, {"ok": 1} if self.path == "/api/ping" else None)

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if self.path not in ("/api/cur", "/api/get") or not 0 < n <= 20000:
                return self.reply(404)
            body = json.loads(self.rfile.read(n).decode("utf-8"))
            code, res = (api_get if self.path == "/api/get" else api_courier)(body if isinstance(body, dict) else {})
        except Exception:
            traceback.print_exc()
            code, res = 500, {"ok": 0}
        try:
            self.reply(code, res)
        except OSError:
            pass                 # телефон отключился раньше ответа

    def log_message(self, *a):
        pass


def start_api():
    """Слушает только сам сервер (127.0.0.1); наружу по https его выставляет Caddy — см. update.sh."""
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", API_PORT), ApiHandler)
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        log("Прямая связь с кабинетом: %s" % (API_URL or "адрес ещё не настроен"))
        return srv
    except Exception as e:
        log("Прямая связь с кабинетом не запустилась: %s — работаю через Telegram" % e)


def handle_message(m):
    chat = m["chat"]
    if chat.get("type") != "private":
        if (m.get("text") or "").startswith("/chatid"):
            safe("sendMessage", {"chat_id": chat["id"], "text": "ID этого чата: <code>%s</code>" % chat["id"],
                                 "parse_mode": "HTML"})
        return
    uid = m["from"]["id"]
    u = user(uid)
    u["_id"] = uid
    text = (m.get("text") or "").strip()

    if m.get("web_app_data"):
        try:
            d = json.loads(m["web_app_data"]["data"])
        except Exception:
            return send_keyboard(uid, "Не получилось прочитать данные из витрины.")
        a = d.get("a")
        if a == "adm":
            return handle_admin_batch(uid, d)
        if a == "cur":
            return handle_courier_batch(uid, d)
        if a == "key":
            return redeem_key(uid, str(d.get("k") or ""), m.get("from"))
        if a == "cx":
            return customer_cancel(uid, d.get("o"))
        return handle_webapp_order(m, u, uid, d)

    if text.startswith("/start k") or text.startswith("/start K"):
        code = text.split(" ", 1)[1].strip()[1:]
        inv = STATE.setdefault("invites", {}).pop(code, None)
        if inv and time.time() - inv.get("ts", 0) <= 7 * 86400:
            if not is_courier(uid):
                couriers()[str(uid)] = {"name": inv["name"] or short_name(m["from"]), "on": False, "days": []}
            u["age_ok"] = True
            persist()
            send_keyboard(uid, "✅ Ты курьер %s, <b>%s</b>.\nНажми <b>🟢 Начать смену</b>, чтобы получать заказы. "
                               "Заработок и заказы — в <b>🛵 Кабинете курьера</b>.\n\n💰 %s за выход + %s с каждой проданной штуки."
                          % (esc(SHOP_NAME), esc(couriers()[str(uid)]["name"]), rub(SHIFT_FEE), rub(PER_ITEM)))
            for a in admins():
                safe("sendMessage", {"chat_id": a, "text": "🛵 Курьер <b>%s</b> подключился по ссылке." % esc(couriers()[str(uid)]["name"]),
                                     "parse_mode": "HTML"})
            refresh_staff_keyboards(skip=uid)
            return
        persist()
        safe("sendMessage", {"chat_id": uid, "text": "Ссылка-приглашение недействительна или уже использована. Попроси у админа новую."})
        return
    if text.startswith("/start"):
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        u.pop("await", None)
        welcome(uid)
        persist()
        return
    if m.get("photo") and u.get("await_bc_photo") and uid in admins() and str(uid) in STATE["bc"]:
        u.pop("await_bc_photo", None)
        STATE["bc"][str(uid)]["photo"] = m["photo"][-1]["file_id"]
        persist()
        return bc_preview(uid)
    if m.get("photo") and u.get("await_photo") and uid in admins():
        return handle_product_photo(uid, m)
    km = KEY_RE.match(text)
    if km:
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        return redeem_key(uid, km.group(1), m.get("from"))
    if text.startswith("/id"):
        safe("sendMessage", {"chat_id": uid, "text": "Твой ID: <code>%s</code>" % uid, "parse_mode": "HTML"})
        return
    if text.startswith("/admin"):
        pw = text[6:].strip()
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        if uid not in admins():
            if pw and pw == str(CONFIG.get("admin_password", "")).strip():
                STATE.setdefault("admins", []).append(uid)
                u["age_ok"] = True
                persist()
            else:
                safe("sendMessage", {"chat_id": uid, "text": "Неверный пароль."})
                return
        send_keyboard(uid, "✅ Ты админ. Заказы будут приходить сюда.\nПанель — кнопка <b>⚙️ Админка</b> внизу.")
        return
    if text.startswith("/courier"):
        pw = text[8:].strip()
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        if not is_courier(uid):
            if pw and pw == str(CONFIG.get("courier_password", "")).strip():
                couriers()[str(uid)] = {"name": short_name(m["from"]), "on": False, "days": []}
                u["age_ok"] = True
                persist()
            else:
                safe("sendMessage", {"chat_id": uid, "text": "Неверный пароль курьера."})
                return
        send_keyboard(uid, "✅ Ты курьер %s.\nНажми <b>🟢 Начать смену</b>, чтобы получать заказы. "
                           "Заработок и заказы — в <b>🛵 Кабинете курьера</b>.\n\n"
                           "💰 %s за выход + %s с каждой проданной штуки." % (esc(SHOP_NAME), rub(SHIFT_FEE), rub(PER_ITEM)))
        return
    if text.startswith("/reload") and uid in admins():
        load_catalog()
        safe("sendMessage", {"chat_id": uid, "text": "🔄 Каталог перечитан: %d товаров." % len(PRODUCTS)})
        return
    if text in ("🔄 Обновить панель", "/panel"):
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        send_keyboard(uid, "🔄 Панель обновлена.")
        return
    if text in ("🟢 Начать смену", "🔴 Закончить смену") and is_courier(uid):
        safe("deleteMessage", {"chat_id": uid, "message_id": m["message_id"]})
        c = couriers()[str(uid)]
        if text.startswith("🟢"):
            start_shift(uid)
            persist()
            send_keyboard(uid, "🟢 Смена начата. Новые заказы будут приходить сюда.")
            waiting = [o for o in ORDERS["items"].values() if o["status"] == "new" and not o.get("courier")]
            for o in sorted(waiting, key=lambda o: o["id"])[-5:]:
                send_card(uid, o, "c")
        else:
            c["on"] = False
            persist()
            st, _ = courier_stats(uid)
            send_keyboard(uid, "🔴 Смена закончена. Сегодня заработано: <b>%s</b>." % rub(earned(st["d"])))
        persist()
        return

    if text.startswith("/cancel") or re.search(r"отмен", text, re.I):
        cancel_menu(uid)
        persist()
        return

    # любое другое сообщение — напоминаем, где магазин
    welcome(uid)
    persist()


def setup_bot():
    global BOT_USERNAME
    me = api("getMe")
    BOT_USERNAME = me.get("username", "")
    log("Бот запущен: @%s" % me["username"])
    safe("setMyCommands", {"commands": [{"command": "start", "description": "🛍 Открыть магазин"},
                                        {"command": "cancel", "description": "❌ Отменить заказ"},
                                        {"command": "panel", "description": "🔄 Обновить кнопки"}]})
    safe("setMyDescription", {"description": SHOP.get(
        "bot_description",
        "🖤 %s — жидкости, одноразки, поды и расходники.\nЗаказ — в мини-приложении, кнопка «🛍 Витрина».\nБесплатная доставка по Златоусту.\n🔞 Только 18+" % SHOP_NAME)})
    safe("setMyShortDescription", {"short_description": "🖤 %s · бесплатная доставка · 18+" % SHOP_NAME})
    return me


def main():
    if not TOKEN or "ВСТАВЬ" in TOKEN:
        print("Открой config.json и вставь токен бота от @BotFather в поле bot_token.")
        input("Нажми Enter, чтобы закрыть...")
        return
    while True:
        try:
            setup_bot()
            break
        except Exception as e:
            log("Не удаётся подключиться к Telegram: %s. Повтор через 10 с." % e)
            time.sleep(10)
    start_api()
    offset = STATE.get("offset", 0)
    while True:
        try:
            updates = api("getUpdates", {"offset": offset, "timeout": 25,
                                         "allowed_updates": ["message", "callback_query"]}, timeout=40)
        except Exception as e:
            log("Сеть: %s" % e)
            time.sleep(3)
            continue
        with LOCK:
            try:
                check_month_results()
            except Exception:
                traceback.print_exc()
        for upd in updates:
            offset = upd["update_id"] + 1
            with LOCK:
                STATE["offset"] = offset
                try:
                    if "callback_query" in upd:
                        handle_callback(upd["callback_query"])
                    elif "message" in upd:
                        handle_message(upd["message"])
                except Exception:
                    traceback.print_exc()
        if updates:
            with LOCK:
                persist()


if __name__ == "__main__":
    main()
