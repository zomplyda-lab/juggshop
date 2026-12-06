/* JUGG SHOP — админ-панель и кабинет курьера внутри Mini App.
   Данные приходят от бота в ссылке (снимок на момент нажатия кнопки),
   изменения копятся и уходят боту одной кнопкой «Сохранить». */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var U, S, tg, inTg, D, root;
  var STATUS = { "new": "Новый", "taken": "Курьер взял", "delivering": "В пути", "done": "Доставлен", "canceled": "Отменён",
    "accepted": "Принят", "ready": "Собран" };
  var STATUS_CLS = { "new": "new", "taken": "taken", "delivering": "go", "done": "done", "canceled": "cancel", "accepted": "taken", "ready": "taken" };

  function esc(s) { return U.esc(s == null ? "" : s); }
  function rub(n) { return U.rub(n || 0); }
  function stamp() {
    var t = parseInt(new URLSearchParams(location.search).get("t") || "0", 10);
    var d = t ? new Date(t * 60000) : new Date();
    return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }

  var ctaAction = null;
  function setCta(text, action) {
    ctaAction = action;
    if (inTg) {
      var mb = tg.MainButton;
      if (!text) { mb.hide(); return; }
      var p = { text: text, color: "#e4e4ea", text_color: "#0b0b0c", is_visible: true, is_active: true };
      if (U.ver("7.10")) p.has_shine_effect = true;
      mb.setParams(p);
      mb.show();
    } else {
      $("cta").hidden = !text;
      $("cta").textContent = text || "";
    }
  }
  function send(obj, okText) {
    var data = JSON.stringify(obj);
    if (!inTg) { window.JToast("Открой панель в Telegram, чтобы сохранить"); return; }
    if (tg.initDataUnsafe && tg.initDataUnsafe.query_id) { window.JToast("Открой панель кнопкой внизу чата с ботом"); return; }
    if (data.length > 4000) { window.JToast("Слишком много изменений сразу — сохрани частями"); return; }
    U.haptic("notify", "success");
    root.innerHTML = '<div class="pdone"><div class="done__mark chrome">✓</div><h2>' + esc(okText) + "</h2>" +
      '<p class="muted">Бот пришлёт подтверждение в чат, кнопки внизу обновятся.</p></div>';
    setCta("", null);
    setTimeout(function () { try { tg.sendData(data); } catch (e) { window.JToast("Не удалось отправить"); } }, 300);
  }
  function noData(title) {
    root.innerHTML = '<div class="phead"><h1>' + esc(title) + '</h1></div><p class="empty">Нет данных. Открой панель кнопкой внизу чата с ботом — ' +
      "так она получит свежие заказы и остатки.</p>";
  }
  function tabs(list, active) {
    return '<div class="ptabs" role="tablist">' + list.map(function (t) {
      return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === active) + '">' + esc(t[1]) + "</button>";
    }).join("") + "</div>";
  }
  function telLink(ph) { return ph ? '<a class="tel" href="tel:' + esc(ph.replace(/[^\d+]/g, "")) + '">' + esc(ph) + "</a>" : ""; }
  function payTag(p, ch) { return p === "t" ? "💳 переводом" : "💵 наличными" + (ch ? ", сдача с " + rub(ch) : ""); }

  /* ══════════════════════ АДМИН ══════════════════════ */
  var A = { tab: "orders", st: {}, os: {}, oc: {}, rc: {}, filter: "all", q: "", open: {} };

  function adminChanges() {
    return Object.keys(A.st).length + Object.keys(A.os).length + Object.keys(A.oc).length + Object.keys(A.rc).length;
  }
  function adminSync() {
    var n = adminChanges();
    var m10 = n % 10, m100 = n % 100;
    var w = m10 === 1 && m100 !== 11 ? "изменение" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "изменения" : "изменений");
    setCta(n ? "Сохранить · " + n + " " + w : "", adminSave);
  }
  function adminSave() {
    var o = { a: "adm", cv: S.catalogVersion };
    var st = Object.keys(A.st).map(function (k) { var a = k.split("."); return [+a[0], +a[1], A.st[k]]; });
    if (st.length) o.s = st;
    var os = Object.keys(A.os).map(function (k) { return [+k, A.os[k]]; });
    if (os.length) o.os = os;
    var oc = Object.keys(A.oc).map(function (k) { return [+k, A.oc[k]]; });
    if (oc.length) o.oc = oc;
    var rc = Object.keys(A.rc).map(Number);
    if (rc.length) o.rc = rc;
    send(o, "Изменения отправлены");
  }
  function courierNameA(uid) {
    var c = (D.cr || []).filter(function (x) { return x[0] === uid; })[0];
    return c ? c[1] : "—";
  }

  function adminOrders() {
    var list = D.o || [];
    if (!list.length) return '<p class="empty">Активных заказов нет 👌</p>';
    var html = D.oc > list.length ? '<p class="muted small">Показаны последние ' + list.length + " из " + D.oc + ".</p>" : "";
    var crs = D.cr || [];
    return html + list.slice().reverse().map(function (r) {
      var id = r[0], st = A.os[id] || r[1], cid = A.oc[id] != null ? A.oc[id] : r[2];
      var changed = A.os[id] || A.oc[id] != null;
      var stOpts = ["new", "taken", "delivering", "done", "canceled"].map(function (s) {
        return '<option value="' + s + '"' + (s === st ? " selected" : "") + ">" + STATUS[s] + "</option>";
      }).join("");
      var cOpts = '<option value="0"' + (!cid ? " selected" : "") + ">Без курьера</option>" + crs.map(function (c) {
        return '<option value="' + c[0] + '"' + (c[0] === cid ? " selected" : "") + ">" + (c[2] ? "🟢 " : "⚪️ ") + esc(c[1]) + "</option>";
      }).join("");
      return '<article class="ocard' + (changed ? " is-changed" : "") + '">' +
        '<div class="ocard__top"><b>№' + id + '</b><span class="muted">' + esc(r[8]) + '</span><span class="pill pill--' + STATUS_CLS[r[1]] + '">' + STATUS[r[1]] + "</span></div>" +
        '<div class="ocard__addr">📍 ' + esc(r[5] || "—") + "</div>" +
        '<div class="ocard__who">👤 ' + esc(r[7]) + " " + telLink(r[6]) + "</div>" +
        '<div class="ocard__items">' + esc(r[9]) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[3]) + '</b><span class="muted">' + r[4] + " шт · " + payTag(r[10], r[11]) + "</span></div>" +
        '<div class="ocard__ctl"><label><span>Статус</span><select data-os="' + id + '">' + stOpts + '</select></label>' +
        '<label><span>Курьер</span><select data-oc="' + id + '">' + cOpts + "</select></label></div></article>";
    }).join("");
  }

  function stockVal(pi, vi) {
    var k = pi + "." + vi;
    if (k in A.st) return A.st[k];
    var row = S.stockOk ? D.s[pi] : null;
    if (row && row[vi] != null) return row[vi];
    var v = S.products[pi].variants[vi];
    return v.stock == null ? 0 : v.stock;
  }
  function origVal(pi, vi) {
    var row = S.stockOk ? D.s[pi] : null;
    if (row && row[vi] != null) return row[vi];
    var v = S.products[pi].variants[vi];
    return v.stock == null ? 0 : v.stock;
  }
  function adminStock() {
    var warn = S.stockOk ? "" : '<p class="warn">⚠️ Каталог витрины отличается от каталога бота — остатки сохранить нельзя. ' +
      "Загрузите одинаковый catalog.json в оба места.</p>";
    var flt = [["all", "Все"], ["zero", "Нет в наличии"], ["low", "Мало (≤3)"], ["hid", "Скрытые"]];
    var html = warn + '<label class="search search--p"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>' +
      '<input id="stQ" type="search" placeholder="Найти товар или вкус" value="' + esc(A.q) + '"></label>' +
      '<div class="pchips">' + flt.map(function (f) { return '<button data-flt="' + f[0] + '" aria-pressed="' + (A.filter === f[0]) + '">' + f[1] + "</button>"; }).join("") + "</div>";
    var ws = U.norm(A.q).split(/\s+/).filter(Boolean);
    S.cats.forEach(function (c) {
      var block = "";
      S.products.forEach(function (p, pi) {
        if (p.cat !== c.id) return;
        var rows = "", any = false, sum = 0;
        p.variants.forEach(function (v, vi) {
          var val = stockVal(pi, vi);
          sum += Math.max(0, val);
          if (A.filter === "zero" && val !== 0) return;
          if (A.filter === "low" && !(val > 0 && val <= 3)) return;
          if (A.filter === "hid" && val !== -1) return;
          if (ws.length && !ws.every(function (w) { return U.norm(p.name + " " + v.name).indexOf(w) >= 0; })) return;
          any = true;
          var ch = (pi + "." + vi) in A.st;
          rows += '<div class="srow' + (ch ? " is-changed" : "") + (val === -1 ? " is-hidden" : val === 0 ? " is-zero" : "") + '">' +
            '<span class="srow__n">' + esc(v.name) + (ch ? '<small>было ' + (origVal(pi, vi) === -1 ? "скрыт" : origVal(pi, vi)) + "</small>" : "") + "</span>" +
            '<span class="srow__ctl"><button data-sd="' + pi + "." + vi + '" data-d="-1" aria-label="Меньше">−</button>' +
            '<input inputmode="numeric" pattern="[0-9]*" data-si="' + pi + "." + vi + '" value="' + (val === -1 ? "" : val) + '" placeholder="скрыт">' +
            '<button data-sd="' + pi + "." + vi + '" data-d="1" aria-label="Больше">+</button>' +
            '<button class="eye" data-sh="' + pi + "." + vi + '" aria-label="' + (val === -1 ? "Показать" : "Скрыть") + '">' + (val === -1 ? "🙈" : "👁") + "</button></span></div>";
        });
        if (!any) return;
        var open = A.open[p.id] || ws.length || A.filter !== "all";
        block += '<section class="sprod' + (open ? " is-open" : "") + '"><button class="sprod__h" data-open="' + p.id + '"><span>' + esc(p.name) +
          '</span><span class="muted">' + sum + " шт ›</span></button>" + (open ? '<div class="sprod__rows">' + rows + "</div>" : "") + "</section>";
      });
      if (block) html += '<h3 class="psec">' + esc(c.title) + "</h3>" + block;
    });
    return html;
  }
  function adminCouriers() {
    var crs = D.cr || [];
    var html = '<p class="muted small">Новый курьер пишет боту <code>/courier пароль</code> (пароль — в config.json, поле courier_password). ' +
      "Ставка: " + rub((D.rate || [100, 600])[1]) + " за выход + " + rub((D.rate || [100, 600])[0]) + " с каждой проданной штуки.</p>";
    if (!crs.length) return html + '<p class="empty">Курьеров пока нет.</p>';
    return html + crs.map(function (c) {
      var del = A.rc[c[0]];
      return '<div class="crow' + (del ? " is-del" : "") + '"><span class="dot' + (c[2] ? " dot--on" : "") + '"></span>' +
        '<span class="crow__n"><b>' + esc(c[1]) + "</b><small>" + (c[2] ? "на смене" : "не на смене") + " · сегодня " + c[3] + " зак., " + c[4] + " шт</small></span>" +
        '<span class="crow__e chrome">' + rub(c[5]) + "</span>" +
        '<button class="crow__x" data-rc="' + c[0] + '">' + (del ? "Вернуть" : "Удалить") + "</button></div>";
    }).join("");
  }
  function adminStats() {
    var st = D.st || {};
    var P = [["d", "Сегодня"], ["w", "7 дней"], ["m", "Месяц"], ["a", "Всё время"]];
    var html = '<div class="tiles">' + P.map(function (p) {
      var v = st[p[0]] || [0, 0];
      return '<div class="tile"><span class="muted">' + p[1] + '</span><b class="chrome">' + rub(v[1]) + "</b><small>" + v[0] + " заказов</small></div>";
    }).join("") + "</div><p class='muted small'>Выручка — по доставленным заказам, количество — все, кроме отменённых.</p>";
    var top = D.top || [];
    html += '<h3 class="psec">Топ покупателей</h3>' + (top.length ? top.map(function (r, i) {
      return '<div class="trow"><span class="trow__n">' + (i + 1) + '</span><span class="trow__name">' + esc(r[0]) + '</span><span class="trow__sum chrome">' + rub(r[1]) + "</span></div>";
    }).join("") : '<p class="empty">Пока пусто.</p>');
    return html;
  }

  function adminRender() {
    var n = (D.o || []).length;
    root.innerHTML = '<div class="phead"><div><h1>Админка</h1><p class="muted small">Данные на ' + stamp() + ". Обновить — кнопка «🔄 Обновить панель» в чате.</p></div></div>" +
      tabs([["orders", "Заказы" + (D.oc ? " · " + D.oc : "")], ["stock", "Наличие"], ["couriers", "Курьеры"], ["stats", "Итоги"]], A.tab) +
      '<div class="pbody" id="pbody">' + ({ orders: adminOrders, stock: adminStock, couriers: adminCouriers, stats: adminStats }[A.tab])() + "</div>";
    adminSync();
    var q = $("stQ");
    if (q && A.focusQ) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); A.focusQ = false; }
  }
  function setStock(key, val) {
    var a = key.split("."), pi = +a[0], vi = +a[1];
    if (val === origVal(pi, vi)) delete A.st[key]; else A.st[key] = val;
  }
  function adminBind() {
    root.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tab]");
      if (t) { A.tab = t.dataset.tab; U.haptic("select"); adminRender(); window.scrollTo(0, 0); return; }
      var f = e.target.closest("[data-flt]");
      if (f) { A.filter = f.dataset.flt; U.haptic("select"); adminRender(); return; }
      var op = e.target.closest("[data-open]");
      if (op) { A.open[op.dataset.open] = !A.open[op.dataset.open]; adminRender(); return; }
      var sd = e.target.closest("[data-sd]");
      if (sd) {
        var k = sd.dataset.sd, a = k.split("."), cur = stockVal(+a[0], +a[1]);
        setStock(k, Math.max(0, (cur < 0 ? 0 : cur) + (+sd.dataset.d)));
        U.haptic("select"); adminRender(); return;
      }
      var sh = e.target.closest("[data-sh]");
      if (sh) {
        var k2 = sh.dataset.sh, b = k2.split("."), c2 = stockVal(+b[0], +b[1]);
        setStock(k2, c2 === -1 ? Math.max(0, origVal(+b[0], +b[1])) : -1);
        U.haptic("impact", "light"); adminRender(); return;
      }
      var rc = e.target.closest("[data-rc]");
      if (rc) { var id = rc.dataset.rc; if (A.rc[id]) delete A.rc[id]; else A.rc[id] = 1; adminRender(); }
    });
    root.addEventListener("change", function (e) {
      var s = e.target;
      if (s.dataset.os) {
        var r = (D.o || []).filter(function (x) { return x[0] === +s.dataset.os; })[0];
        if (r && s.value === r[1]) delete A.os[s.dataset.os]; else A.os[s.dataset.os] = s.value;
        U.haptic("select"); adminRender();
      } else if (s.dataset.oc) {
        var r2 = (D.o || []).filter(function (x) { return x[0] === +s.dataset.oc; })[0];
        var v = +s.value;
        if (r2 && v === r2[2]) delete A.oc[s.dataset.oc]; else A.oc[s.dataset.oc] = v;
        U.haptic("select"); adminRender();
      } else if (s.dataset.si) {
        var n = s.value.trim() === "" ? -1 : Math.max(0, parseInt(s.value, 10) || 0);
        setStock(s.dataset.si, n); adminRender();
      }
    });
    root.addEventListener("input", function (e) {
      if (e.target.id === "stQ") { A.q = e.target.value; A.focusQ = true; adminRender(); }
    });
  }

  /* ══════════════════════ КУРЬЕР ══════════════════════ */
  var K = { per: "d", sh: null, tk: {}, go: {}, dn: {}, rl: {} };

  function kChanges() { return (K.sh !== null ? 1 : 0) + Object.keys(K.tk).length + Object.keys(K.go).length + Object.keys(K.dn).length + Object.keys(K.rl).length; }
  function kSync() {
    var n = kChanges();
    setCta(n ? "Отправить · " + n : "", kSave);
  }
  function kSave() {
    var o = { a: "cur" };
    if (K.sh !== null) o.sh = K.sh;
    ["tk", "go", "dn", "rl"].forEach(function (k) { var ids = Object.keys(K[k]).map(Number); if (ids.length) o[k] = ids; });
    send(o, "Отправлено");
  }
  function kRender() {
    var rate = D.rate || [100, 600], me = D.me || {}, e = D.e || {};
    var onShift = K.sh !== null ? K.sh === 1 : !!me.on;
    var row = e[K.per] || [0, 0, 0, 0];
    var earnedSum = row[0] * rate[1] + row[1] * rate[0];
    var P = [["d", "Сегодня"], ["w", "Неделя"], ["m", "Месяц"], ["a", "Всё время"]];
    var html = '<div class="phead"><div><h1>Кабинет курьера</h1><p class="muted small">' + esc(me.n || "") + " · данные на " + stamp() + "</p></div></div>";
    html += '<button class="shift' + (onShift ? " is-on" : "") + '" id="shiftBtn"><span class="dot' + (onShift ? " dot--on" : "") + '"></span><span><b>' +
      (onShift ? "Ты на смене" : "Ты не на смене") + "</b><small>" + (onShift ? "Нажми, чтобы закончить смену" : "Нажми, чтобы начать смену (+" + rub(rate[1]) + " за выход)") +
      "</small></span>" + (K.sh !== null ? '<em>будет отправлено</em>' : "") + "</button>";
    html += '<section class="earn"><div class="ptabs ptabs--sm">' + P.map(function (p) {
      return '<button data-per="' + p[0] + '" aria-selected="' + (K.per === p[0]) + '">' + p[1] + "</button>";
    }).join("") + '</div><div class="earn__big"><span class="muted">Заработал</span><b class="chrome">' + rub(earnedSum) + "</b></div>" +
      '<div class="earn__rows"><div><span>Выходов</span><span>' + row[0] + " × " + rub(rate[1]) + " = <b>" + rub(row[0] * rate[1]) + "</b></span></div>" +
      "<div><span>Продано штук</span><span>" + row[1] + " × " + rub(rate[0]) + " = <b>" + rub(row[1] * rate[0]) + "</b></span></div>" +
      "<div><span>Доставлено заказов</span><span><b>" + row[2] + "</b></span></div>" +
      "<div><span>Продал на</span><span><b>" + rub(row[3]) + "</b></span></div></div></section>";

    var my = D.my || [];
    html += '<h3 class="psec">Мои заказы</h3>' + (my.length ? my.map(function (r) {
      var id = r[0], st = r[1], bonus = r[4] * rate[0];
      var act = K.dn[id] ? "dn" : K.go[id] ? "go" : K.rl[id] ? "rl" : "";
      return '<article class="ocard' + (act ? " is-changed" : "") + '"><div class="ocard__top"><b>№' + id + '</b><span class="muted">' + esc(r[8]) +
        '</span><span class="pill pill--' + STATUS_CLS[st] + '">' + STATUS[st] + "</span></div>" +
        '<div class="ocard__addr">📍 ' + esc(r[5]) + "</div>" +
        '<div class="ocard__who">👤 ' + esc(r[7]) + " " + telLink(r[6]) + "</div>" +
        '<div class="ocard__items">' + esc(r[9]) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[3]) + '</b><span class="muted">' + payTag(r[10], r[11]) + " · тебе +" + rub(bonus) + "</span></div>" +
        '<div class="ocard__btns">' +
        (st === "taken" ? '<button data-k="go" data-id="' + id + '" aria-pressed="' + (act === "go") + '">🚗 Выехал</button>' : "") +
        '<button data-k="dn" data-id="' + id + '" aria-pressed="' + (act === "dn") + '">✅ Доставлен</button>' +
        '<button data-k="rl" data-id="' + id + '" aria-pressed="' + (act === "rl") + '">↩️ Отказаться</button></div></article>';
    }).join("") : '<p class="empty">Сейчас у тебя нет заказов.</p>');

    var av = D.av || [];
    html += '<h3 class="psec">Свободные заказы</h3>' + (av.length ? av.map(function (r) {
      var id = r[0], taken = !!K.tk[id];
      return '<article class="ocard' + (taken ? " is-changed" : "") + '"><div class="ocard__top"><b>№' + id + '</b><span class="muted">' + esc(r[4]) + "</span></div>" +
        '<div class="ocard__addr">📍 ' + esc(r[3]) + "</div>" +
        '<div class="ocard__items">' + esc(r[5]) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[1]) + '</b><span class="muted">' + r[2] + " шт · тебе +" + rub(r[2] * rate[0]) + "</span></div>" +
        '<div class="ocard__btns"><button data-k="tk" data-id="' + id + '" aria-pressed="' + taken + '">' + (taken ? "✓ Возьму" : "🛵 Взять заказ") + "</button></div></article>";
    }).join("") : '<p class="empty">Свободных заказов нет. Новые придут в чат, если ты на смене.</p>');

    var h = D.h || [];
    if (h.length) {
      html += '<h3 class="psec">История</h3>' + h.map(function (r) {
        return '<div class="hrow"><span>№' + r[0] + ' <small class="muted">' + esc(r[1]) + "</small></span><span>" + r[2] + " шт · " + rub(r[3]) +
          '</span><b class="chrome">+' + rub(r[2] * rate[0]) + "</b></div>";
      }).join("");
    }
    root.innerHTML = html;
    kSync();
  }
  function kBind() {
    root.addEventListener("click", function (e) {
      var p = e.target.closest("[data-per]");
      if (p) { K.per = p.dataset.per; U.haptic("select"); kRender(); return; }
      if (e.target.closest("#shiftBtn")) {
        var on = !!(D.me || {}).on;
        var want = K.sh !== null ? (K.sh === 1 ? 0 : 1) : (on ? 0 : 1);
        K.sh = (want === 1) === on ? null : want;
        U.haptic("impact", "medium"); kRender(); return;
      }
      var b = e.target.closest("[data-k]");
      if (b) {
        var k = b.dataset.k, id = b.dataset.id;
        if (k === "tk") { if (K.tk[id]) delete K.tk[id]; else K.tk[id] = 1; }
        else {
          var was = K[k][id];
          delete K.go[id]; delete K.dn[id]; delete K.rl[id];
          if (!was) K[k][id] = 1;
        }
        U.haptic("select"); kRender();
      }
    });
  }

  function start(mode, state, tgObj, inTgFlag) {
    S = state; tg = tgObj; inTg = inTgFlag; U = window.JUtil; D = S.D;
    root = $("panel");
    root.hidden = false;
    if (tg && tg.MainButton) tg.MainButton.onClick(function () { if (ctaAction) ctaAction(); });
    $("cta").addEventListener("click", function () { if (ctaAction) ctaAction(); });
    if (inTg && tg.BackButton) tg.BackButton.hide();
    if (!D || D.r !== mode) return noData(mode === "a" ? "Админка" : "Кабинет курьера");
    if (mode === "a") { adminBind(); adminRender(); }
    else { kBind(); kRender(); }
  }

  window.JPanels = { start: start };
})();
