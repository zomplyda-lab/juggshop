/* JUUG SHOP — Telegram Mini App: витрина. Без сборщиков и библиотек. */
(function () {
  "use strict";

  var tg = window.Telegram && window.Telegram.WebApp;
  // внутри Telegram: клиент назвал платформу или встроил свой мост (часть клиентов платформу не передаёт)
  var inTg = !!(tg && ((tg.platform && tg.platform !== "unknown") || window.TelegramWebviewProxy));
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var MODE = params.get("m") || "c";

  var S = {
    cats: [], products: [], byId: {}, idx: {},
    cat: "all", q: "",
    cart: [],
    D: null, stockOk: false,
    cur: null, curVi: null, curQty: 1,
    pay: "cash", change: 0,
    addr: { text: "", status: "empty", geo: null, zone: null, label: "" },
    view: "shop",
  };
  window.JS = S;

  /* ───── Telegram ───── */
  function ver(v) { return !!(tg && tg.isVersionAtLeast && tg.isVersionAtLeast(v)); }
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (ver("7.7") && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    } catch (e) {}
  }
  function haptic(kind, arg) {
    try {
      if (!inTg || !tg.HapticFeedback) return;
      if (kind === "impact") tg.HapticFeedback.impactOccurred(arg || "light");
      else if (kind === "select") tg.HapticFeedback.selectionChanged();
      else tg.HapticFeedback.notificationOccurred(arg || "success");
    } catch (e) {}
  }

  /* ───── хранилище ───── */
  var useCloud = inTg && tg.CloudStorage && ver("6.9");
  function storeGet(key, cb) {
    var fired = false;
    function once(v) { if (!fired) { fired = true; cb(v); } }
    function local() { var v = null; try { v = localStorage.getItem(key); } catch (e) {} once(v); }
    if (useCloud) {
      // облако Telegram на плохой связи может не ответить — тогда берём копию из телефона, а не висим
      try { tg.CloudStorage.getItem(key, function (err, v) { if (err) local(); else once(v); }); setTimeout(local, 1200); return; } catch (e) {}
    }
    local();
  }
  function storeSet(key, val) {
    if (useCloud) { try { tg.CloudStorage.setItem(key, val); } catch (e) {} }
    try { localStorage.setItem(key, val); } catch (e) {}
  }
  function saveCart() { storeSet("jugg_cart", JSON.stringify(S.cart)); }

  /* ───── темы ───── */
  var THEMES = {
    dark: { title: "Чёрная", bg: "#000000", btn: "#e4e4ea", btnText: "#0b0b0c" },
    light: { title: "Светлая", bg: "#f2f2f4", btn: "#17171a", btnText: "#ffffff" },
    ny: { title: "Новогодняя", bg: "#070b1f", btn: "#e8233f", btnText: "#ffffff" },
    ghetto: { title: "Гетто ЧБ", bg: "#050505", btn: "#f4f4f4", btnText: "#000000", locked: true }
  };
  /* «Гетто ЧБ» открывается за покупки или по ключу; флаг приходит от бота и запоминается в телефоне */
  var ghOpen = false;
  try { ghOpen = localStorage.getItem("jugg_gh") === "1"; } catch (e) {}
  var wantTheme = document.documentElement.dataset.theme || "dark";
  function isLocked(k) { return THEMES[k] && THEMES[k].locked && !ghOpen; }
  function unlockGhetto() {
    if (ghOpen) return;
    ghOpen = true;
    storeSet("jugg_gh", "1");
    if (wantTheme === "ghetto") applyTheme("ghetto", false);
    else applyTheme(theme, false);
  }
  var theme = THEMES[document.documentElement.dataset.theme] ? document.documentElement.dataset.theme : "dark";
  var GARLAND = ["#ff5263", "#f0cf7a", "#4fd18b", "#5aa9ff", "#ff9a3c"];
  function applyTheme(t, save) {
    if (!THEMES[t]) t = "dark";
    if (save) wantTheme = t;
    if (isLocked(t)) t = "dark";
    theme = t;
    if (t === "dark") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    var th = THEMES[t];
    try {
      if (tg && ver("6.1")) { tg.setHeaderColor(th.bg); tg.setBackgroundColor(th.bg); }
      if (tg && ver("8.0") && tg.setBottomBarColor) tg.setBottomBarColor(th.bg);
    } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = th.bg;
    var g = $("garland");
    if (g && t === "ny" && !g.children.length) {
      var h = "";
      for (var i = 0; i < 14; i++) h += '<span style="--c:' + GARLAND[i % GARLAND.length] + ";--d:" + (i % 4) * 0.4 + 's"></span>';
      g.innerHTML = h;
    }
    var m = $("thMenu");
    if (m) m.innerHTML = Object.keys(THEMES).map(function (k) {
      var lk = isLocked(k);
      return '<button role="radio" data-th="' + k + '" aria-checked="' + (k === t) + '"' + (lk ? ' class="is-locked"' : "") + '><i class="t-' + k + '"></i>' +
        THEMES[k].title + (lk ? '<span class="th-lock">🔒</span>' : "") + "</button>";
    }).join("");
    if (save) storeSet("jugg_theme", t);
    if (S.booted) syncChrome();
  }
  window.JTheme = { btn: function () { return THEMES[theme]; }, get: function () { return theme; },
    set: function (t) { applyTheme(t, true); } };
  applyTheme(theme, false);
  storeGet("jugg_gh", function (v) { if (v === "1") unlockGhetto(); });
  storeGet("jugg_theme", function (v) { if (v && THEMES[v]) { wantTheme = v; if (v !== theme) applyTheme(v, false); } });

  /* ───── цены и наличие ───── */
  function rub(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " ₽"; }
  function priceFor(p, q) {
    if (p.tiers) {
      var unit = p.price, t = p.tiers.slice().sort(function (a, b) { return b[0] - a[0]; });
      for (var i = 0; i < t.length; i++) if (q >= t[i][0]) { unit = t[i][1]; break; }
      return unit * q;
    }
    if (p.pack) return Math.floor(q / p.pack.qty) * p.pack.price + (q % p.pack.qty) * p.price;
    return p.price * q;
  }
  function minQty(p) { return p.min_qty || 1; }
  function stepOf(p) { return p.tiers ? 5 : 1; }
  function priceLabel(p) {
    if (p.tiers) return "от " + rub(Math.min.apply(null, p.tiers.map(function (t) { return t[1]; })));
    return rub(p.price);
  }
  /* остаток: число; -1 = скрыт админом */
  function rawStock(pid, vi) {
    if (S.stockOk) {
      var row = S.D.s[S.idx[pid]];
      if (row && row[vi] != null) return row[vi];
    }
    var v = S.byId[pid].variants[vi];
    return v.stock == null ? 0 : v.stock;
  }
  function stockOf(pid, vi) { return Math.max(0, rawStock(pid, vi)); }
  function avail(pid, vi) { return !(S.byId[pid] && S.byId[pid].hidden) && rawStock(pid, vi) > 0; }
  function availList(p) {
    var out = [];
    for (var i = 0; i < p.variants.length; i++) if (avail(p.id, i)) out.push(i);
    return out;
  }
  function inCart(pid, vi, except) {
    var n = 0;
    S.cart.forEach(function (it) { if (it !== except && it.pid === pid && it.vi === vi) n += it.qty; });
    return n;
  }
  function cartLines() {
    return S.cart.filter(function (it) { return S.byId[it.pid] && S.byId[it.pid].variants[it.vi]; })
      .map(function (it) { var p = S.byId[it.pid]; return { it: it, p: p, v: p.variants[it.vi].name, sum: priceFor(p, it.qty) }; });
  }
  function discPct() { return (S.D && S.D.me && S.D.me.d) || 0; }
  function cartTotals() {
    var n = 0, t = 0, pct = discPct();
    cartLines().forEach(function (l) { n += l.it.qty; t += l.sum; });
    var d = pct ? Math.round(t * pct / 100) : 0;   // так же считает бот
    // доставка за заказ — самая большая из указанных у товаров в корзине
    var fee = 0;
    cartLines().forEach(function (l) { var p = S.byId[l.it.pid]; if (p && p.dl > fee) fee = p.dl; });
    return { n: n, t: t - d + fee, sub: t + fee, disc: d, pct: pct, fee: fee };
  }
  function discRow(t, cls) {
    return t.disc ? '<div class="' + cls + ' discrow"><span>🖤 Скидка «Гетто ЧБ» −' + t.pct + "%</span><span>−" + rub(t.disc) + "</span></div>" : "";
  }
  function tagOf(p) {
    var s = p.specs || [];
    for (var i = 0; i < s.length; i++) { var m = s[i].match(/^Затяжек:\s*([\d\s]+)/); if (m) return m[1].trim() + " затяжек"; }
    for (i = 0; i < s.length; i++) { var k = s[i].match(/^(Крепость|Мощность):\s*(.+)$/); if (k) return k[2]; }
    return "";
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function norm(s) { return String(s || "").toLowerCase().replace(/ё/g, "е"); }
  function plural(n, title) {
    var forms = { "Вкусы": ["вкус", "вкуса", "вкусов"], "Цвета": ["цвет", "цвета", "цветов"], "Тип": ["тип", "типа", "типов"] }[title] ||
      ["вариант", "варианта", "вариантов"];
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return forms[0];
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1];
    return forms[2];
  }
  window.JUtil = { rub: rub, esc: esc, norm: norm, priceFor: priceFor, plural: plural, haptic: haptic, ver: ver };

  /* ───── витрина ───── */
  function renderChips() {
    var html = '<button class="chip" data-cat="all" aria-pressed="' + (S.cat === "all") + '">Всё</button>';
    S.cats.forEach(function (c) {
      var n = S.products.filter(function (p) { return p.cat === c.id && availList(p).length; }).length;
      if (!n) return;
      html += '<button class="chip" data-cat="' + c.id + '" aria-pressed="' + (S.cat === c.id) + '">' + esc(c.title) + "<sup>" + n + "</sup></button>";
    });
    $("chips").innerHTML = html;
  }
  function words(q) { return norm(q).split(/\s+/).filter(Boolean); }
  function hitText(hay, ws) { hay = norm(hay); return ws.every(function (w) { return hay.indexOf(w) >= 0; }); }

  function card(p) {
    var tag = tagOf(p), n = availList(p).length;
    return '<button class="card" data-pid="' + p.id + '">' +
      '<div class="card__img"><img loading="lazy" src="' + esc(p.image) + '" alt=""></div>' +
      (tag ? '<span class="card__tag">' + esc(tag) + "</span>" : "") +
      '<div class="card__body"><div class="card__name">' + esc(p.name) + "</div>" +
      '<div class="card__meta">' + n + " " + plural(n, p.variants_title || "Вкусы") + "</div>" +
      '<div class="card__price chrome">' + priceLabel(p) + "</div></div></button>";
  }

  function renderGrid() {
    var ws = words(S.q);
    var html = "";
    if (ws.length) {
      // общий поиск: и по названиям, и по каждому вкусу/цвету
      var hits = [];
      S.products.forEach(function (p) {
        var catT = (S.cats.filter(function (c) { return c.id === p.cat; })[0] || {}).title || "";
        p.variants.forEach(function (v, i) {
          if (!avail(p.id, i)) return;
          if (hitText(p.name + " " + v.name + " " + catT, ws)) hits.push([p, i]);
        });
      });
      var prods = S.products.filter(function (p) {
        return availList(p).length && hitText(p.name + " " + ((S.cats.filter(function (c) { return c.id === p.cat; })[0] || {}).title || ""), ws);
      });
      if (!hits.length && !prods.length) {
        $("grid").innerHTML = '<p class="empty">По запросу «' + esc(S.q.trim()) + '» ничего нет. Попробуй другое слово — например, вкус: «манго», «кола», «мята».</p>';
        return;
      }
      if (hits.length) {
        html += '<h2 class="sec">Вкусы и цвета: ' + hits.length + "</h2>";
        html += '<div class="hits">' + hits.slice(0, 60).map(function (h) {
          var p = h[0], i = h[1], st = stockOf(p.id, i);
          return '<button class="hit" data-pid="' + p.id + '" data-vi="' + i + '"><img loading="lazy" src="' + esc(p.image) + '" alt="">' +
            '<span class="hit__t"><b>' + esc(p.variants[i].name) + "</b><small>" + esc(p.name) + (st <= 3 ? " · осталось " + st : "") + "</small></span>" +
            '<span class="hit__p chrome">' + rub(p.tiers ? p.tiers.slice().sort(function (a, b) { return a[0] - b[0]; })[0][1] : p.price) + "</span></button>";
        }).join("") + "</div>";
      }
      if (prods.length) html += '<h2 class="sec">Товары</h2>' + prods.map(card).join("");
      $("grid").innerHTML = html;
      return;
    }
    var list = S.products.filter(function (p) { return availList(p).length && (S.cat === "all" || p.cat === S.cat); });
    if (!list.length) { $("grid").innerHTML = '<p class="empty">Здесь пока пусто — загляни позже.</p>'; return; }
    if (S.cat === "all") {
      S.cats.forEach(function (c) {
        var part = list.filter(function (p) { return p.cat === c.id; });
        if (part.length) html += '<h2 class="sec">' + esc(c.title) + "</h2>" + part.map(card).join("");
      });
    } else html = list.map(card).join("");
    $("grid").innerHTML = html;
  }

  /* ───── топ покупателей ───── */
  var MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  var MONTHS_PREP = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
  function topMonth() { var m = (S.D && S.D.tm) || (new Date().getMonth() + 1); return m - 1; }
  function renderTopTeaser() {
    var top = (S.D && S.D.top) || [], pz = (S.D && S.D.tp) || [];
    var el = $("topTeaser");
    if (!top.length && !pz[0]) { el.hidden = true; return; }
    el.hidden = false;
    var sub = pz[0] ? "🎁 За 1 место — " + esc(pz[0]) : "Лидер: " + esc(top[0][0]) + " — " + rub(top[0][1]);
    el.innerHTML = '<span class="tt__cup">🏆</span><span class="tt__t"><b>Топ месяца</b><small>' + sub +
      '</small></span><span class="tt__go">›</span>';
  }
  function renderTop() {
    var top = (S.D && S.D.top) || [], pz = (S.D && S.D.tp) || [];
    var medals = ["🥇", "🥈", "🥉"], places = ["1 место", "2 место", "3 место"];
    $("topSub").textContent = MONTHS[topMonth()].charAt(0).toUpperCase() + MONTHS[topMonth()].slice(1) + (S.D && S.D.tf ? ", с " + S.D.tf : "") +
      ". Считаются доставленные заказы. Итоги 1-го числа — бот пришлёт всем.";
    var html = "";
    for (var i = 0; i < 3; i++) {
      var r = top[i];
      if (!r && !pz[i]) continue;
      html += '<div class="tpod tpod--' + (i + 1) + (r ? "" : " is-free") + '">' +
        (pz[i] ? '<div class="tpod__prize"><span aria-hidden="true">🎁</span>' + esc(pz[i]) + "</div>" : "") +
        '<div class="tpod__row"><span class="tpod__m" aria-label="' + places[i] + '">' + medals[i] + "</span>" +
        '<span class="tpod__name">' + (r ? esc(r[0]) : "Место свободно") + "</span>" +
        (r ? '<span class="tpod__sum chrome">' + rub(r[1]) + "</span>" : "") + "</div></div>";
    }
    html += top.slice(3).map(function (r, j) {
      return '<div class="trow"><span class="trow__n">' + (j + 4) + '</span><span class="trow__name">' +
        esc(r[0]) + '</span><span class="trow__sum chrome">' + rub(r[1]) + "</span></div>";
    }).join("");
    if (!top.length) html += '<p class="empty">В этом месяце пока никого — твой заказ может стать первым.</p>';
    $("topList").innerHTML = html;
  }

  /* активный заказ — первой строкой витрины: отсюда один шаг до отмены */
  function activeOrders() { return ((S.D && S.D.me && S.D.me.h) || []).filter(function (r) { return r[4] !== "done" && r[4] !== "canceled"; }); }
  function renderOrderTeaser() {
    var act = activeOrders(), el = $("ordTeaser"), can = act.some(function (r) { return PF_CANCEL[r[4]]; });
    el.hidden = !act.length;
    if (!act.length) return;
    el.innerHTML = '<span class="tt__cup" aria-hidden="true">📦</span><span class="tt__t"><b>' +
      (act.length === 1 ? "Твой заказ №" + act[0][0] : "Твои заказы в работе · " + act.length) + "</b><small>" +
      (can ? "Посмотреть или отменить" : "Курьер уже в пути") + '</small></span><span class="tt__go" aria-hidden="true">›</span>';
  }

  /* ───── профиль покупателя ───── */
  var PF_ST = { "new": "Принят", "accepted": "Принят", "ready": "Собран", "taken": "Курьер взял", "delivering": "В пути",
    "done": "Доставлен", "canceled": "Отменён" };
  var PF_CANCEL = { "new": 1, "accepted": 1, "ready": 1, "taken": 1 };
  function plural3(n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); }
  function renderProfile() {
    var me = S.D && S.D.me, el = $("pfBody");
    var tu = inTg && tg.initDataUnsafe && tg.initDataUnsafe.user;
    var name = (me && me.n) || (tu && (tu.first_name || tu.username)) || "Покупатель";
    if (!me) {
      el.innerHTML = '<div class="pf__hero"><div class="pf__ava">' + esc(name.charAt(0).toUpperCase()) + '</div><div><b>' + esc(name) +
        '</b><small class="muted">Нет данных профиля</small></div></div><p class="empty">Открой витрину кнопкой «🛍 Витрина» внизу чата с ботом — тогда здесь появятся твои заказы.</p>';
      return;
    }
    var html = '<div class="pf__hero"><div class="pf__ava">' + esc(name.charAt(0).toUpperCase()) + '</div><div><b>' + esc(name) + "</b><small class=\"muted\">" +
      (me.since ? "С нами с " + esc(me.since) : "Ещё без заказов") + "</small></div>" +
      (me.p ? '<button class="pf__place" data-pftop="1">🏆 ' + me.p + " место в " + MONTHS_PREP[topMonth()] + "</button>" : "") + "</div>";
    var act = activeOrders();
    if (act.length) html += '<h3 class="pf__h pf__h--act">Сейчас в работе</h3>' + act.map(orderRow).join("") + '<h3 class="pf__h">Покупки</h3>';
    html += '<div class="pf__stats"><div class="pf__big"><span class="muted">Заказал на</span><b class="chrome">' + rub(me.t) + "</b></div>" +
      "<div><b>" + me.q + "</b><span>" + plural3(me.q, "штука", "штуки", "штук") + "</span></div>" +
      "<div><b>" + me.c + "</b><span>" + plural3(me.c, "заказ", "заказа", "заказов") + "</span></div>" +
      "<div><b>" + (me.c ? rub(Math.round(me.t / me.c)) : "—") + "</b><span>средний чек</span></div></div>";
    if (me.a > act.length) html += '<p class="pf__act">🛵 Сейчас в работе: <b>' + me.a + " " + plural3(me.a, "заказ", "заказа", "заказов") + "</b></p>";
    var gs = me.gs || 30000;
    if (me.g || ghOpen) {
      html += '<div class="pf__gh is-open"><div class="pf__gh-t"><b>Тема «Гетто ЧБ»</b><span>Открыта — она твоя' +
        (me.d ? ". Скидка " + me.d + "% на все заказы уже действует" : "") + "</span></div>" +
        (theme === "ghetto" ? '<span class="pf__gh-on">Включена</span>' : '<button class="pf__gh-btn" data-ghon="1">Включить</button>') + "</div>";
    } else {
      var pct = Math.min(100, Math.round((me.t || 0) / gs * 100));
      html += '<div class="pf__gh"><div class="pf__gh-t"><b>🔒 Тема «Гетто ЧБ»</b><span>Чёрно-белая, уличная' + (me.gd ? ", плюс скидка " + me.gd + "% на все заказы" : "") + ". Откроется, когда наберёшь покупок на " + rub(gs) + "</span></div>" +
        '<div class="pf__bar"><i style="width:' + pct + '%"></i></div><div class="pf__bar-l"><span>' + rub(me.t || 0) + "</span><span>осталось " + rub(Math.max(0, gs - (me.t || 0))) + "</span></div>" +
        '<form class="pf__key" id="pfKey" autocomplete="off"><input id="pfKeyIn" placeholder="Есть ключ? GH-XXXX-XXXX" maxlength="12" autocapitalize="characters" spellcheck="false">' +
        '<button type="submit">Активировать</button></form></div>';
    }
    var past = (me.h || []).filter(function (r) { return act.indexOf(r) < 0; });
    html += '<h3 class="pf__h">История заказов</h3>' + (past.length ? past.map(orderRow).join("") : '<p class="empty">' + (act.length ? "Закрытых заказов пока нет." : "Заказов пока нет — самое время выбрать что-нибудь 🙂") + "</p>");
    html += '<p class="muted small pf__note">В сумму и штуки входят только доставленные заказы.</p>';
    el.innerHTML = html;
  }
  function orderRow(r) {
    return '<div class="pf__ord' + (r[4] === "canceled" ? " is-off" : "") + '"><div class="pf__ord-top"><b>№' + r[0] + '</b><span class="muted">' + esc(r[1]) +
        '</span><span class="pf__st pf__st--' + esc(r[4]) + '">' + (PF_ST[r[4]] || r[4]) + "</span></div>" +
        '<div class="pf__ord-items">' + esc(r[5]) + '</div><div class="pf__ord-sum"><span class="muted">' + r[2] + " шт</span><b>" + rub(r[3]) + "</b></div>" +
        (PF_CANCEL[r[4]] ? '<button class="pf__cx" data-pfcx="' + r[0] + '">❌ Отменить заказ</button>' :
        r[4] === "delivering" ? '<p class="muted small pf__way">Курьер уже едет, кнопкой не отменить. Напиши @Juug_shopp</p>' : "") + "</div>";
  }

  function cancelOrder(oid) {
    if (!inTg) { toast("Открой витрину в Telegram, чтобы отменить заказ"); return; }
    if (tg.initDataUnsafe && tg.initDataUnsafe.query_id) { toast("Открой витрину кнопкой «🛍 Витрина» внизу чата — тогда получится отменить"); return; }
    var go = function (ok) {
      if (!ok) return;
      haptic("notify", "warning");
      try { tg.sendData(JSON.stringify({ a: "cx", o: oid })); } catch (x) { toast("Не удалось отправить — напиши нам в чат"); }
    };
    if (tg.showConfirm && ver("6.2")) tg.showConfirm("Отменить заказ №" + oid + "? Товар вернётся в наличие.", go);
    else if (window.confirm("Отменить заказ №" + oid + "?")) go(true);
  }

  /* ───── карточка товара ───── */
  function openProduct(pid, vi) {
    var p = S.byId[pid];
    if (!p) return;
    S.cur = p;
    var av = availList(p);
    S.curVi = vi != null && avail(pid, vi) ? vi : (av.length === 1 ? av[0] : null);
    S.curQty = minQty(p);
    $("pImg").src = p.image;
    var cat = S.cats.filter(function (c) { return c.id === p.cat; })[0];
    $("pCat").textContent = cat ? cat.title : "";
    $("pName").textContent = p.name;
    $("pPrice").textContent = priceLabel(p);
    $("pPack").textContent = [p.pack ? "пачка " + p.pack.qty + " шт — " + rub(p.pack.price) : "",
      p.dl ? "🚚 доставка " + rub(p.dl) : "",
      discPct() ? "🖤 твоя скидка −" + discPct() + "% посчитается в корзине" : ""].filter(Boolean).join(" · ");
    $("pSpecs").innerHTML = (p.specs || []).map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("");
    $("pTiers").innerHTML = p.tiers ? '<div class="tiers">' + p.tiers.slice().sort(function (a, b) { return a[0] - b[0]; })
      .map(function (t) { return "<div><span>от " + t[0] + " шт</span><b>" + rub(t[1]) + " за шт</b></div>"; }).join("") + "</div>" : "";
    $("pVarT").textContent = p.variants_title || "Вкусы";
    renderVars();
    $("sheet").querySelector(".sheet__panel").scrollTop = 0;
    updateBuy();
    $("sheet").classList.add("open");
    $("sheet").setAttribute("aria-hidden", "false");
    S.view = "sheet";
    syncChrome();
    haptic("impact", "light");
  }
  function renderVars() {
    var p = S.cur;
    $("pVars").innerHTML = p.variants.map(function (v, i) {
      var ok = avail(p.id, i), st = stockOf(p.id, i), left = st - inCart(p.id, i);
      var note = !ok ? "нет в наличии" : (left <= 0 ? "всё в корзине" : (st <= 3 ? "осталось " + st : ""));
      return '<button class="var" data-vi="' + i + '" aria-pressed="' + (S.curVi === i) + '"' + (ok && left > 0 ? "" : " disabled") + ">" +
        esc(v.name) + (note ? "<small>" + note + "</small>" : "") + "</button>";
    }).join("");
  }
  function closeProduct() {
    $("sheet").classList.remove("open");
    $("sheet").setAttribute("aria-hidden", "true");
    S.view = "shop";
    syncChrome();
  }
  function maxQty() {
    if (S.curVi === null) return 999;
    return Math.max(0, stockOf(S.cur.id, S.curVi) - inCart(S.cur.id, S.curVi));
  }
  function updateBuy() {
    var p = S.cur, mx = maxQty();
    if (S.curQty > mx && mx >= minQty(p)) S.curQty = mx;
    $("qVal").textContent = S.curQty;
    $("qMinus").disabled = S.curQty - stepOf(p) < minQty(p);
    $("qPlus").disabled = S.curQty + stepOf(p) > mx;
    var btn = $("addBtn"), hint = "";
    if (S.curVi === null) {
      btn.disabled = true;
      btn.textContent = (p.variants_title || "").toLowerCase() === "цвета" ? "Выбери цвет" : "Выбери вариант";
    } else if (mx < minQty(p)) {
      btn.disabled = true;
      btn.textContent = "Больше нет в наличии";
    } else {
      btn.disabled = false;
      btn.textContent = "Добавить · " + rub(priceFor(p, S.curQty));
      hint = "В наличии: " + stockOf(p.id, S.curVi) + " шт" + (inCart(p.id, S.curVi) ? ", в корзине уже " + inCart(p.id, S.curVi) : "");
      if (p.pack && S.curQty < p.pack.qty && mx >= p.pack.qty) hint += ". Возьми " + p.pack.qty + " — выйдет " + rub(p.pack.price);
      if (p.tiers) hint += ". За штуку: " + rub(priceFor(p, S.curQty) / S.curQty);
    }
    $("pHint").textContent = hint;
  }
  function addToCart() {
    var p = S.cur;
    if (!p || S.curVi === null || maxQty() < S.curQty) return;
    var found = S.cart.filter(function (it) { return it.pid === p.id && it.vi === S.curVi; })[0];
    if (found) found.qty += S.curQty; else S.cart.push({ pid: p.id, vi: S.curVi, qty: S.curQty });
    saveCart();
    haptic("notify", "success");
    var t = cartTotals();
    toast("В корзине " + t.n + " шт на " + rub(t.t));
    closeProduct();
  }

  /* ───── корзина ───── */
  function renderCart() {
    var lines = cartLines();
    if (!lines.length) {
      $("cartList").innerHTML = '<p class="empty">Корзина пустая. Выбери что-нибудь на витрине.</p>';
      $("cartTotal").innerHTML = "";
      $("clearBtn").hidden = true;
      return;
    }
    $("clearBtn").hidden = false;
    $("cartList").innerHTML = lines.map(function (l, i) {
      var st = stockOf(l.p.id, l.it.vi);
      var canPlus = l.it.qty + stepOf(l.p) <= st;
      return '<div class="line"><img src="' + esc(l.p.image) + '" alt="">' +
        '<div><div class="line__name">' + esc(l.p.name) + '</div><div class="line__var">' + esc(l.v) + (l.it.qty >= st ? " · больше нет" : "") + "</div>" +
        '<div class="line__sum chrome">' + rub(l.sum) + "</div></div>" +
        '<div class="step"><button data-ci="' + i + '" data-d="-1" aria-label="Меньше">−</button><output>' + l.it.qty +
        '</output><button data-ci="' + i + '" data-d="1" aria-label="Больше"' + (canPlus ? "" : " disabled") + ">+</button></div></div>";
    }).join("");
    var t = cartTotals();
    $("cartTotal").innerHTML = '<div class="freeline"><span>🚚 Доставка</span><b>' + (t.fee ? rub(t.fee) : "бесплатно") + "</b></div>" + discRow(t, "freeline") +
      '<div class="total__row"><span class="muted">Итого, ' + t.n + " шт</span><b>" + (t.disc ? '<s class="oldsum">' + rub(t.sub) + "</s> " : "") +
      '<span class="chrome">' + rub(t.t) + "</span></b></div>";
  }
  function changeLine(i, d) {
    var l = cartLines()[i];
    if (!l) return;
    var nq = l.it.qty + d * stepOf(l.p);
    if (nq < minQty(l.p)) S.cart.splice(S.cart.indexOf(l.it), 1);
    else if (nq <= stockOf(l.p.id, l.it.vi)) l.it.qty = nq;
    else { toast("Больше нет в наличии"); return; }
    saveCart();
    haptic("select");
    renderCart();
    syncChrome();
  }
  /* убрать из корзины то, чего больше нет (по свежим данным бота) */
  function fitCartToStock() {
    var changed = false;
    S.cart = S.cart.filter(function (it) {
      if (!S.byId[it.pid] || !S.byId[it.pid].variants[it.vi] || !avail(it.pid, it.vi)) { changed = true; return false; }
      var st = stockOf(it.pid, it.vi);
      if (it.qty > st) { it.qty = st; changed = true; }
      return it.qty >= minQty(S.byId[it.pid]);
    });
    if (changed) saveCart();
    return changed;
  }

  /* ───── оформление: адрес, карта ───── */
  var geoTimer = null, geoSeq = 0, mapReady = false;
  function setAddrStatus(status, text) {
    S.addr.status = status;
    var el = $("addrStatus");
    el.className = "addr-status addr-status--" + status;
    el.textContent = text || "";
    $("addr").classList.toggle("is-bad", status === "blocked" || status === "error" || status === "none");
  }
  function checkAddressText(immediate) {
    var text = $("addr").value.trim();
    S.addr.text = text;
    clearTimeout(geoTimer);
    if (!text) { S.addr.geo = null; setAddrStatus("empty", ""); return; }
    var z = window.JMap && JMap.zoneByText(text);
    if (z) { setAddrStatus("blocked", "⛔ В район «" + z + "» не доставляем. Укажи другой адрес."); return; }
    if (!/\d/.test(text)) { setAddrStatus("error", "⚠️ В адресе не хватает номера дома. Пример: ул. Ленина, 12, кв. 5"); return; }
    if (text.length < 6) { setAddrStatus("error", "⚠️ Адрес слишком короткий — напиши улицу и номер дома."); return; }
    setAddrStatus("pending", "Ищем адрес на карте…");
    geoTimer = setTimeout(function () {
      var seq = ++geoSeq;
      JMap.geocode(text).then(function (r) {
        if (seq !== geoSeq) return;
        if (r.status === "none") {
          S.addr.geo = null;
          setAddrStatus("none", "⚠️ Не нашли такой адрес в Златоусте. Проверь улицу и номер дома или отметь точку на карте.");
          return;
        }
        var zz = JMap.zoneByPoint(r.lat, r.lon);
        S.addr.geo = [r.lat, r.lon];
        if (mapReady) JMap.setPin(r.lat, r.lon, r.status === "house" ? 16 : 15);
        if (zz) { setAddrStatus("blocked", "⛔ Этот адрес в районе «" + zz + "» — туда не доставляем."); return; }
        if (r.status === "house") setAddrStatus("ok", "✓ Нашли: " + r.label);
        else setAddrStatus("street", "Нашли улицу, но не дом. Проверь номер дома или поставь точку на карте — так курьер точно найдёт.");
      }).catch(function () {
        if (seq !== geoSeq) return;
        setAddrStatus("ok", "Не удалось проверить адрес по карте — курьер уточнит по телефону.");
      });
    }, immediate ? 50 : 900);
  }
  function onMapPick(lat, lon) {
    haptic("impact", "light");
    var z = JMap.zoneByPoint(lat, lon);
    JMap.setPin(lat, lon);
    S.addr.geo = [lat, lon];
    if (z) { setAddrStatus("blocked", "⛔ Точка в районе «" + z + "» — туда не доставляем."); return; }
    setAddrStatus("pin", "📍 Точка на карте отмечена. Допиши квартиру и подъезд в адрес.");
    JMap.reverse(lat, lon).then(function (r) {
      if (r.label && !$("addr").value.trim()) $("addr").value = r.label + ", ";
      var zt = JMap.zoneByText(r.suburb || "");
      if (zt) setAddrStatus("blocked", "⛔ Точка в районе «" + zt + "» — туда не доставляем.");
    }).catch(function () {});
  }
  function ensureMap() {
    if (!window.JMap) return;
    JMap.init($("map"), onMapPick).then(function () {
      mapReady = true;
      $("map").classList.add("is-ready");
      if (S.addr.geo) JMap.setPin(S.addr.geo[0], S.addr.geo[1]);
    }).catch(function () {
      $("map").innerHTML = '<p class="map__fail">Карта не загрузилась — проверь интернет. Адрес можно указать текстом.</p>';
    });
  }
  function renderZonesNote() {
    var names = (window.JMap ? JMap.zones() : []).map(function (z) { return z.name; });
    $("zonesNote").textContent = names.length ? "Не возим: " + names.join(", ") + "." : "";
  }

  /* ───── оплата: веер купюр и гироскопная карта ───── */
  var BILLS = [100, 200, 500, 1000, 2000, 5000];
  function renderPay(animate) {
    var total = cartTotals().t;
    Array.prototype.forEach.call(document.querySelectorAll("#paySeg button"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.p === S.pay));
    });
    $("payCash").hidden = S.pay !== "cash";
    $("payCard").hidden = S.pay !== "transfer";
    if (S.change && S.change < total) S.change = 0;
    var n = BILLS.length, html = "";
    BILLS.forEach(function (v, i) {
      var r = (i - (n - 1) / 2) * 13;
      html += '<button class="bill" role="radio" data-v="' + v + '" aria-checked="' + (S.change === v) + '"' + (v < total ? " disabled" : "") +
        ' style="--r:' + r + "deg;background-image:url(bill" + v + ".jpg);z-index:" + (S.change === v ? 20 : i + 1) + '"><span class="sr">' + v + " рублей</span></button>";
    });
    $("fan").innerHTML = html;
    var nc = document.querySelector(".nochange");
    nc.setAttribute("aria-checked", String(!S.change));
    $("cashNote").textContent = S.change ? "Сдача с " + rub(S.change) + " — курьер вернёт " + rub(S.change - total) + "." :
      "Нужна сдача? Выбери купюру, которой будешь платить.";
    $("jcardSum").textContent = rub(total);
    if (S.pay === "transfer") { makeLogoCutout(); Gyro.start(); if (animate) { var c = $("jcard"); c.classList.remove("show"); void c.offsetWidth; c.classList.add("show"); } }
    else Gyro.stop();
  }

  /* Логотип для карты: вырезаем буквы из hero.jpg (тёмный фон → прозрачный), монохром, обрезаем по краям букв */
  var logoCut = null;
  function makeLogoCutout() {
    if (logoCut) { applyLogo(); return; }
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas");
        c.width = w; c.height = h;
        var x = c.getContext("2d");
        x.drawImage(img, 0, 0);
        var d = x.getImageData(0, 0, w, h), p = d.data, minX = w, minY = h, maxX = 0, maxY = 0;
        for (var i = 0; i < p.length; i += 4) {
          var l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
          var a = Math.max(0, Math.min(1, (l - 40) / 150));
          var g = Math.min(255, Math.round(l * 1.08));
          p[i] = p[i + 1] = p[i + 2] = g;
          p[i + 3] = Math.round(a * 255);
          if (a > 0.08) {
            var px = (i / 4) % w, py = (i / 4 - px) / w;
            if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
          }
        }
        x.putImageData(d, 0, 0);
        var cw = Math.max(1, maxX - minX + 1), ch = Math.max(1, maxY - minY + 1), o = document.createElement("canvas");
        o.width = cw; o.height = ch;
        o.getContext("2d").drawImage(c, minX, minY, cw, ch, 0, 0, cw, ch);
        logoCut = o.toDataURL("image/png");
        applyLogo();
      } catch (e) {}
    };
    img.src = "hero.jpg";
  }
  function applyLogo() { var c = $("jcard"); if (c && logoCut) c.style.setProperty("--logo", 'url("' + logoCut + '")'); }

  /* Гироскоп: наклон телефона двигает карту и переливы */
  var Gyro = (function () {
    var on = false, base = null, raf = 0, tx = 0, ty = 0, cx = 0, cy = 0, src = "";
    function apply() {
      cx += (tx - cx) * 0.18; cy += (ty - cy) * 0.18;
      var c = $("jcard");
      if (c) {
        c.style.setProperty("--rx", (-cy * 14).toFixed(2) + "deg");
        c.style.setProperty("--ry", (cx * 18).toFixed(2) + "deg");
        c.style.setProperty("--gx", (50 + cx * 45).toFixed(1) + "%");
        c.style.setProperty("--gy", (50 + cy * 45).toFixed(1) + "%");
        c.style.setProperty("--hue", (cx * 90 + cy * 60).toFixed(1) + "deg");
      }
      if (on) raf = requestAnimationFrame(apply);
    }
    function feed(beta, gamma) {
      if (base === null) base = beta;
      ty = Math.max(-1, Math.min(1, (beta - base) / 30));
      tx = Math.max(-1, Math.min(1, gamma / 30));
    }
    function onTg() {
      var d = tg.DeviceOrientation;
      if (!d || d.beta == null) return;
      var k = Math.abs(d.beta) <= 7 && Math.abs(d.gamma) <= 7 ? 180 / Math.PI : 1; // радианы → градусы
      src = "tg";
      feed(d.beta * k, d.gamma * k);
    }
    function onWin(e) { if (src === "tg" || e.beta == null) return; src = "win"; feed(e.beta, e.gamma); }
    function onPtr(e) {
      if (src) return;
      var c = $("jcard"), r = c.getBoundingClientRect();
      tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
    }
    var idleT = 0;
    function idle() { if (!on) return; if (!src) { idleT += 0.02; tx = Math.sin(idleT) * 0.5; ty = Math.cos(idleT * 0.8) * 0.3; } setTimeout(idle, 32); }
    return {
      start: function () {
        if (on) return;
        on = true; base = null;
        try {
          if (inTg && ver("8.0") && tg.DeviceOrientation) {
            tg.onEvent("deviceOrientationChanged", onTg);
            tg.DeviceOrientation.start({ refresh_rate: 40, need_absolute: false });
          }
        } catch (e) {}
        window.addEventListener("deviceorientation", onWin);
        $("jcard").addEventListener("pointermove", onPtr);
        if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
          $("jcard").addEventListener("click", function ask() {
            DeviceOrientationEvent.requestPermission().catch(function () {});
            $("jcard").removeEventListener("click", ask);
          });
        }
        idle();
        raf = requestAnimationFrame(apply);
      },
      stop: function () {
        if (!on) return;
        on = false;
        cancelAnimationFrame(raf);
        try { if (inTg && tg.DeviceOrientation && tg.DeviceOrientation.isStarted) tg.DeviceOrientation.stop(); tg.offEvent("deviceOrientationChanged", onTg); } catch (e) {}
        window.removeEventListener("deviceorientation", onWin);
      },
    };
  })();

  function renderCheckout() {
    var html = cartLines().map(function (l) {
      return "<div><span>" + esc(l.p.name) + ", " + esc(l.v) + " × " + l.it.qty + "</span><span>" + rub(l.sum) + "</span></div>";
    }).join("");
    var t = cartTotals();
    var fr = document.querySelector(".free__t");
    if (fr) fr.innerHTML = t.fee ? "<b>Доставка " + rub(t.fee) + "</b><span>Привезём по Златоусту. Курьер позвонит перед приездом.</span>"
      : "<b>Доставка бесплатно</b><span>Привезём по Златоусту. Курьер позвонит перед приездом.</span>";
    $("summary").innerHTML = html + '<div class="summary__free"><span>🚚 Доставка</span><span>' + (t.fee ? rub(t.fee) : "бесплатно") + "</span></div>" + discRow(t, "summary__free") +
      '<div class="sum"><span>Итого</span><span>' + rub(t.t) + "</span></div>";
    $("coErr").textContent = "";
    renderZonesNote();
    renderPay(false);
    ensureMap();
  }
  function submitOrder() {
    var addr = $("addr").value.trim(), phone = $("phone").value.trim(), comment = $("comment").value.trim();
    function fail(msg, focus) { $("coErr").textContent = msg; haptic("notify", "error"); if (focus) { $(focus).focus(); $(focus).scrollIntoView({ block: "center", behavior: "smooth" }); } }
    if (!addr) return fail("Укажи адрес доставки.", "addr");
    if (S.addr.text !== addr) { checkAddressText(true); return fail("Проверяем адрес… нажми ещё раз через секунду."); }
    if (S.addr.status === "blocked") return fail($("addrStatus").textContent, "addr");
    if (S.addr.status === "error") return fail($("addrStatus").textContent, "addr");
    if (S.addr.status === "pending") return fail("Проверяем адрес… нажми ещё раз через секунду.");
    if (S.addr.status === "none" && S.addr.warned !== addr) {
      S.addr.warned = addr;
      return fail("Не нашли такой адрес на карте — проверь улицу и дом. Если всё верно, нажми «Заказать» ещё раз: курьер уточнит по телефону.", "addr");
    }
    if (phone.replace(/\D/g, "").length < 10) return fail("Укажи телефон, чтобы курьер мог позвонить.", "phone");
    var payload = {
      v: 2,
      i: cartLines().map(function (l) { return [l.p.id, l.it.vi, l.it.qty]; }),
      m: "d", a: addr, ph: phone, c: comment, t: cartTotals().t,
      p: S.pay === "transfer" ? "t" : "c", ch: S.pay === "cash" ? S.change : 0,
    };
    if (S.addr.geo) payload.geo = [+S.addr.geo[0].toFixed(6), +S.addr.geo[1].toFixed(6)];
    var data = JSON.stringify(payload);
    if (!inTg) return fail("Витрина открыта в обычном браузере — отсюда заказ не уйдёт. Зайди в чат с ботом в Telegram и нажми «🛍 Витрина» внизу.");
    if (tg.initDataUnsafe && tg.initDataUnsafe.query_id) return fail("Чтобы оформить заказ, открой витрину кнопкой «🛍 Витрина» внизу чата с ботом. Корзина сохранится.");
    if (data.length > 4000) return fail("Слишком большой заказ для одной отправки. Раздели его на два.");
    storeSet("jugg_phone", phone);
    S.cart = [];
    saveCart();
    Gyro.stop();
    show("done");
    haptic("notify", "success");
    setTimeout(function () {
      try { tg.sendData(data); } catch (e) { $("coErr").textContent = "Не удалось отправить заказ. Открой витрину кнопкой «🛍 Витрина» в чате с ботом."; }
    }, 350);
  }

  /* ───── навигация ───── */
  var PAGES = ["cart", "checkout", "done", "top", "profile"];
  function show(view) {
    PAGES.forEach(function (id) {
      var open = id === view;
      $(id).classList.toggle("open", open);
      $(id).setAttribute("aria-hidden", String(!open));
    });
    if (view === "cart") renderCart();
    if (view === "checkout") renderCheckout(); else Gyro.stop();
    if (view === "top") renderTop();
    if (view === "profile") renderProfile();
    if (view === "shop") { renderChips(); renderGrid(); renderTopTeaser(); renderOrderTeaser(); }
    S.view = view;
    syncChrome();
  }
  function goBack() {
    if (S.view === "sheet") return closeProduct();
    if (S.view === "checkout") return show("cart");
    if (S.view === "done" && inTg) return tg.close();
    show("shop");
  }
  var ctaAction = null;
  function setCta(text, action) {
    ctaAction = action;
    if (inTg) {
      var mb = tg.MainButton;
      if (!text) { mb.hide(); return; }
      var th = THEMES[theme];
      var p = { text: text, color: th.btn, text_color: th.btnText, is_visible: true, is_active: true };
      if (ver("7.10")) p.has_shine_effect = true;
      mb.setParams(p);
      mb.show();
    } else {
      $("cta").hidden = !text;
      $("cta").textContent = text || "";
    }
  }
  function syncChrome() {
    var t = cartTotals();
    if (S.view === "shop") setCta(t.n ? "Корзина · " + t.n + " шт · " + rub(t.t) : "", function () { show("cart"); });
    else if (S.view === "cart") setCta(t.n ? "К доставке · " + rub(t.t) : "", function () { show("checkout"); });
    else if (S.view === "checkout") setCta("Заказать с доставкой · " + rub(t.t), submitOrder);
    else setCta("", null);
    if (inTg && tg.BackButton && ver("6.1")) { if (S.view === "shop") tg.BackButton.hide(); else tg.BackButton.show(); }
  }
  var toastTimer;
  function toast(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1900);
  }
  window.JToast = toast;

  /* ───── события ───── */
  function bind() {
    $("chips").addEventListener("click", function (e) {
      var b = e.target.closest(".chip");
      if (!b) return;
      S.cat = b.dataset.cat; S.q = ""; $("q").value = "";
      haptic("select"); renderChips(); renderGrid();
      window.scrollTo({ top: $("bar").offsetTop - 2, behavior: "smooth" });
    });
    $("q").addEventListener("input", function (e) { S.q = e.target.value; renderGrid(); });
    $("q").addEventListener("keydown", function (e) { if (e.key === "Enter") e.target.blur(); });
    $("grid").addEventListener("click", function (e) {
      var h = e.target.closest(".hit");
      if (h) return openProduct(h.dataset.pid, parseInt(h.dataset.vi, 10));
      var c = e.target.closest(".card");
      if (c) openProduct(c.dataset.pid);
    });
    $("topTeaser").addEventListener("click", function () { haptic("impact", "light"); show("top"); });
    $("ordTeaser").addEventListener("click", function () { haptic("impact", "light"); show("profile"); $("profile").scrollTop = 0; });
    $("pfBtn").addEventListener("click", function () { haptic("impact", "light"); show("profile"); });
    $("pfBody").addEventListener("click", function (e) {
      if (e.target.closest("[data-pftop]")) { haptic("select"); show("top"); return; }
      var cx = e.target.closest("[data-pfcx]");
      if (cx) { cancelOrder(+cx.dataset.pfcx); return; }
      if (e.target.closest("[data-ghon]")) { applyTheme("ghetto", true); haptic("impact", "medium"); toast("Тема: Гетто ЧБ"); renderProfile(); }
    });
    $("pfBody").addEventListener("submit", function (e) {
      if (e.target.id !== "pfKey") return;
      e.preventDefault();
      var k = $("pfKeyIn").value.trim().toUpperCase();
      if (!/^GH-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(k)) { haptic("notify", "error"); toast("Ключ выглядит так: GH-XXXX-XXXX"); return; }
      if (!inTg) { toast("Открой витрину в Telegram, чтобы активировать ключ"); return; }
      if (tg.initDataUnsafe && tg.initDataUnsafe.query_id) { toast("Отправь ключ боту сообщением — так быстрее"); return; }
      haptic("notify", "success");
      try { tg.sendData(JSON.stringify({ a: "key", k: k })); } catch (x) { toast("Не удалось отправить — отправь ключ боту сообщением"); }
    });
    $("sheet").addEventListener("click", function (e) { if (e.target.closest("[data-close]")) closeProduct(); });
    $("pVars").addEventListener("click", function (e) {
      var b = e.target.closest(".var");
      if (!b || b.disabled) return;
      S.curVi = parseInt(b.dataset.vi, 10);
      S.curQty = minQty(S.cur);
      Array.prototype.forEach.call($("pVars").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      haptic("select"); updateBuy();
    });
    $("qMinus").addEventListener("click", function () { S.curQty = Math.max(minQty(S.cur), S.curQty - stepOf(S.cur)); haptic("select"); updateBuy(); });
    $("qPlus").addEventListener("click", function () { S.curQty += stepOf(S.cur); haptic("select"); updateBuy(); });
    $("addBtn").addEventListener("click", addToCart);
    $("cartList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ci]");
      if (b && !b.disabled) changeLine(parseInt(b.dataset.ci, 10), parseInt(b.dataset.d, 10));
    });
    $("clearBtn").addEventListener("click", function () { S.cart = []; saveCart(); renderCart(); syncChrome(); haptic("impact", "medium"); });
    $("addr").addEventListener("input", function () { checkAddressText(false); });
    $("addr").addEventListener("blur", function () { if ($("addr").value.trim() !== S.addr.text || S.addr.status === "pending") checkAddressText(true); });
    $("paySeg").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || b.dataset.p === S.pay) return;
      S.pay = b.dataset.p; haptic("select"); renderPay(true);
    });
    $("payCash").addEventListener("click", function (e) {
      var b = e.target.closest(".bill, .nochange");
      if (!b || b.disabled) return;
      S.change = b.classList.contains("bill") ? parseInt(b.dataset.v, 10) : 0;
      haptic("impact", "light"); renderPay(false);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-back]"), function (b) { b.addEventListener("click", goBack); });
    $("cta").addEventListener("click", function () { if (ctaAction) ctaAction(); });
    if (inTg) {
      tg.MainButton.onClick(function () { if (ctaAction) ctaAction(); });
      if (tg.BackButton) tg.BackButton.onClick(goBack);
    }
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.view !== "shop") goBack(); });
    $("thBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      $("thMenu").hidden = !$("thMenu").hidden;
      haptic("select");
    });
    $("thMenu").addEventListener("click", function (e) {
      var b = e.target.closest("[data-th]");
      if (!b) return;
      if (isLocked(b.dataset.th)) {
        $("thMenu").hidden = true;
        haptic("notify", "warning");
        toast("🔒 Откроется за " + rub((S.D && S.D.me && S.D.me.gs) || 30000) + " покупок или по ключу");
        if (S.booted && MODE === "c") show("profile");
        return;
      }
      applyTheme(b.dataset.th, true);
      $("thMenu").hidden = true;
      haptic("impact", "light");
      toast("Тема: " + THEMES[theme].title);
    });
    document.addEventListener("click", function (e) { if (!e.target.closest("#thMenu")) $("thMenu").hidden = true; });
    $("gateYes").addEventListener("click", function () { storeSet("jugg_age", "1"); $("gate").hidden = true; haptic("notify", "success"); });
    $("gateNo").addEventListener("click", function () {
      $("gate").querySelector(".gate__box").innerHTML = '<h2>Доступ закрыт</h2><p class="muted">Витрина только для совершеннолетних.</p>';
      setTimeout(function () { if (inTg) tg.close(); }, 1500);
    });
  }

  /* ───── старт ───── */
  function catalogVersion() {
    var v = 0;
    S.products.forEach(function (p) { v += p.variants.length; });
    return S.products.length + "-" + v;
  }
  function startShop() {
    bind();
    S.booted = true;
    storeGet("jugg_age", function (v) { if (v !== "1") $("gate").hidden = false; });
    storeGet("jugg_phone", function (v) { if (v && !$("phone").value) $("phone").value = v; });
    storeGet("jugg_cart", function (v) {
      try {
        var c = JSON.parse(v || "[]");
        S.cart = c.filter(function (it) { return S.byId[it.pid] && S.byId[it.pid].variants[it.vi]; });
      } catch (e) { S.cart = []; }
      if (fitCartToStock()) toast("Корзина обновлена по наличию");
      show("shop");
    });
  }

  /* товары, добавленные владельцем в админке, приходят от бота в данных ссылки */
  function mergeExtra(catalog, data) {
    var x = (data && data.x) || [];
    x.forEach(function (r) {
      if (!r || !r[0]) return;
      catalog.products.push({ id: r[0], cat: r[1], name: r[2], price: +r[3] || 0, image: r[6] || "logo.jpg",
        specs: r[5] ? String(r[5]).split("\n").filter(Boolean) : [], variants_title: r[7] || (r[1] === "pods" ? "Цвета" : "Вкусы"), custom: true,
        variants: (r[4] || []).map(function (n) { return { name: n, stock: 0 }; }) });
    });
    // новые вкусы к товарам из каталога и фото, загруженные админом
    ((data && data.xv) || []).forEach(function (r) {
      var p = catalog.products[r[0]];
      if (p && !p.custom) (r[1] || []).forEach(function (n) { p.variants.push({ name: n, stock: 0 }); });
    });
    ((data && data.im) || []).forEach(function (r) { var p = catalog.products[r[0]]; if (p && r[1]) p.image = r[1]; });
    // стоимость доставки, которую админ указал у товара
    var dl = {};
    ((data && data.dl) || []).forEach(function (r) { dl[r[0]] = +r[1] || 0; });
    catalog.products.forEach(function (p) { p.dl = dl[p.id] || 0; });
    // цены, которые админ поменял в панели
    ((data && data.pr) || []).forEach(function (r) {
      var p = catalog.products.filter(function (x) { return x.id === r[0]; })[0];
      if (!p) return;
      if (r[1]) p.price = +r[1];
      if (r[2] && p.pack) p.pack.price = +r[2];
      if (r[3] && p.tiers && r[3].length === p.tiers.length) p.tiers = p.tiers.map(function (t, i) { return [t[0], +r[3][i]]; });
    });
    // позиции, которые админ удалил из витрины
    ((data && data.hp) || []).forEach(function (i) { if (catalog.products[i]) catalog.products[i].hidden = true; });
  }

  function boot(catalog, zones, data) {
    mergeExtra(catalog, data);
    S.cats = catalog.categories;
    S.products = catalog.products;
    S.products.forEach(function (p, i) { S.byId[p.id] = p; S.idx[p.id] = i; });
    if (window.JMap) JMap.setZones((zones && zones.zones) || []);
    S.D = data;
    if (data && (data.g || (data.me && data.me.g))) unlockGhetto();
    S.stockOk = !!(data && data.s && data.cv === catalogVersion());
    S.catalogVersion = catalogVersion();
    if ((MODE === "a" || MODE === "k") && window.JPanels) {
      document.body.classList.add("is-panel");
      return window.JPanels.start(MODE, S, tg, inTg);
    }
    startShop();
  }

  var dParam = params.get("d");
  var dataP = dParam && window.JInflate ? JInflate.unpackData(dParam).catch(function () { return null; }).then(fresh) : Promise.resolve(null);
  /* панели: свежие и полные данные прямо с сервера; не ответил за 3 секунды — показываем то, что пришло в кнопке */
  function fresh(d) {
    var ap = d && d.ap;
    if (!ap || (MODE !== "a" && MODE !== "k") || !window.fetch) return d;
    return new Promise(function (ok) {
      var t = setTimeout(function () { ok(d); }, 3000);
      fetch(ap[0] + "/api/get", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ u: ap[1], e: ap[2], s: ap[3], m: MODE }) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (r) { clearTimeout(t); if (r && r.ok && r.d) { r.d.fr = Date.now(); ok(r.d); } else ok(d); }, function () { clearTimeout(t); ok(d); });
    });
  }
  var zonesP = fetch("zones.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).catch(function () { return null; });
  fetch("catalog.json", { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(function (catalog) { return Promise.all([catalog, zonesP, dataP]); })
    .then(function (a) { boot(a[0], a[1], a[2]); })
    .catch(function (e) {
      console.error(e);
      $("grid").innerHTML = '<p class="empty">Не удалось загрузить витрину. Проверь интернет и открой ещё раз.</p>';
    });
})();
