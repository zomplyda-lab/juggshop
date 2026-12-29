/* JUUG SHOP — маршрут доставки для курьера и админа.
   Все адреса заказов — на карте 2ГИС, маршрут от точки выдачи по удалённости (ближайшая следующая),
   ручная правка: порядок, адрес, удаление, свои точки. С карты можно предупредить клиента. */
(function () {
  "use strict";
  var R, C, root, docBound = false, map = null, layer = null, lineLayer = null, routeReq = 0;
  var GEO_KEY = "jugg_geo_cache";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function rub(n) { return C.U ? C.U.rub(n || 0) : (n || 0) + " ₽"; }
  function toast(t) { if (window.JToast) window.JToast(t); }
  function haptic(a, b) { try { if (C.U) C.U.haptic(a, b); } catch (e) {} }
  var mem = {};     // если телефон не даёт хранить данные — помним хотя бы до закрытия окна
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v || mem[k] || d; } catch (e) { return mem[k] || d; } }
  function save(k, v) { try { mem[k] = JSON.parse(JSON.stringify(v)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function km(a, b) {
    var r = 6371, p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180, dp = p2 - p1, dl = (b[1] - a[1]) * Math.PI / 180;
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * r * Math.asin(Math.sqrt(h));
  }

  /* ── состояние маршрута хранится у курьера в телефоне ── */
  function stateKey() { return "jugg_route_" + C.role; }
  function persist() { save(stateKey(), { order: R.order, hidden: R.hidden, custom: R.custom, edits: R.edits, manual: R.manual, mode: R.mode, start: R.start, base: R.base, lock: R.lock, want: R.want }); if (C.onOrder && !quiet) C.onOrder(oids()); }
  var quiet = false;
  function oids() { return allPoints().filter(function (p) { return p.oid; }).map(function (p) { return p.oid; }); }
  /* откуда начинаем: точка выдачи, своя точка (адрес) или «где я сейчас» */
  function S0() { return R.start && R.start.geo ? R.start : C.start; }
  function startLabel() { return R.start && R.start.geo ? (R.start.me ? "Где я сейчас" : R.start.auto ? "Последний адрес" : "Свой старт") : "Точка выдачи"; }
  var BATCH = 10;
  var geoCache = load(GEO_KEY, {});
  function cacheGeo(addr, g) { geoCache[addr] = g; save(GEO_KEY, geoCache); }

  function allPoints() {
    var pts = C.points.map(function (p) {
      var e = R.edits[p.oid];
      return { k: "o" + p.oid, oid: p.oid, addr: e ? e.addr : p.addr, geo: e ? e.geo : (p.geo || geoCache[p.addr] || null),
        name: p.name, user: p.user, phone: p.phone, sum: p.sum, n: p.n, items: p.items, pay: p.pay, edited: !!e,
        cancel: C.isCanceled && C.isCanceled(p.oid), cname: p.cname };
    });
    R.custom.forEach(function (c) { pts.push({ k: c.k, addr: c.addr, geo: c.geo, name: c.label || "Своя точка", custom: true }); });
    var by = {};
    pts.forEach(function (p) { by[p.k] = p; });
    var list = [];
    R.order.forEach(function (k) { if (by[k] && !R.hidden[k]) { list.push(by[k]); delete by[k]; } });
    Object.keys(by).forEach(function (k) { if (!R.hidden[k]) list.push(by[k]); });
    R.order = list.map(function (p) { return p.k; }).concat(R.order.filter(function (k) { return R.hidden[k]; }));
    return list;
  }

  /* Сортировка. "far" — от ближних к дальним по расстоянию от точки выдачи;
     "chain" — каждый следующий адрес ближайший к предыдущему (меньше петлять). */
  function sortByDistance() {
    var list = allPoints(), start = S0().geo, rest = list.filter(function (p) { return p.geo; }), noGeo = list.filter(function (p) { return !p.geo; });
    var out = [];
    if (R.mode === "chain") {
      var cur = start;
      while (rest.length) {
        var bi = 0, bd = Infinity;
        rest.forEach(function (p, i) { var d = km(cur, p.geo); if (d < bd) { bd = d; bi = i; } });
        cur = rest[bi].geo; out.push(rest.splice(bi, 1)[0]);
      }
    } else {
      out = rest.sort(function (a, b) { return km(start, a.geo) - km(start, b.geo); });
    }
    R.order = out.concat(noGeo).map(function (p) { return p.k; }).concat(Object.keys(R.hidden));
    R.manual = false;
    persist();
  }
  /* Курьер уже развозит: после первой доставки порядок точек сам не меняется — ни от новой геопозиции, ни от новых
     заказов (они встают в конец). Пересобирает только сам курьер. Замок снимается, когда всё развезено или через 10 часов */
  var LOCK_MS = 10 * 3600 * 1000;
  function locked() { return !!R.lock && Date.now() - R.lock < LOCK_MS; }
  function autoSort() { if (!R.manual && !locked()) sortByDistance(); }
  function fmtKm(d) { return d < 1 ? Math.round(d * 1000 / 10) * 10 + " м" : d.toFixed(1).replace(".", ",") + " км"; }

  /* ── адреса → координаты (Nominatim через map.js), с кэшем ── */
  function geocode(addr) {
    if (geoCache[addr]) return Promise.resolve(geoCache[addr]);
    if (!window.JMap || !window.JMap.geocode) return Promise.resolve(null);
    return window.JMap.geocode(addr).then(function (r) {
      if (r && r.lat) { var g = [+r.lat.toFixed(6), +r.lon.toFixed(6)]; cacheGeo(addr, g); return g; }
      return null;
    }).catch(function () { return null; });
  }
  function fillGeo() {
    var need = allPoints().filter(function (p) { return !p.geo && p.addr; });
    var jobs = [];
    if (!C.start.exact && window.JMap && window.JMap.geocode && !geoCache[C.start.addr]) {
      jobs.push(window.JMap.geocode(C.start.addr).then(function (r) {
        if (r && r.status === "house") { C.start.geo = [+r.lat.toFixed(6), +r.lon.toFixed(6)]; C.start.exact = true; cacheGeo(C.start.addr, C.start.geo); }
      }).catch(function () {}));
    }
    var chain = Promise.all(jobs);
    need.forEach(function (p) {             // Nominatim просит не чаще раза в секунду
      chain = chain.then(function () { return new Promise(function (r) { setTimeout(r, 1100); }); })
        .then(function () { return geocode(p.addr); })
        .then(function (g) {
          if (!g) return;
          if (p.custom) R.custom.forEach(function (c) { if (c.k === p.k) c.geo = g; });
          else if (R.edits[p.oid]) R.edits[p.oid].geo = g;
          autoSort();
          persist(); softDraw();
        });
    });
    return chain.then(function () { autoSort(); if (pendingDraw) { clearTimeout(pendingDraw); pendingDraw = null; } softDraw(); });
  }

  var lastDraw = 0, pendingDraw = null;
  function popupOpen() { return !!(map && map._popup && map.hasLayer(map._popup)); }
  function softDraw() {
    var wait = Math.max(0, 4000 - (Date.now() - lastDraw));
    if (pendingDraw) return;
    pendingDraw = setTimeout(function again() {
      if (popupOpen()) { pendingDraw = setTimeout(again, 1500); return; }
      pendingDraw = null; draw();
    }, wait);
  }

  /* ── отрисовка ── */
  function yandexLink(list, from) {
    var pts = [from || S0().geo].concat(list.filter(function (p) { return p.geo; }).map(function (p) { return p.geo; })).filter(Boolean);
    if (pts.length < 2) return "";
    return "https://yandex.ru/maps/?rtt=auto&rtext=" + pts.map(function (g) { return g[0] + "," + g[1]; }).join("~");
  }
  /* «Доставлен» прямо на точке. Закрытый заказ не вернуть, поэтому второе нажатие по той же кнопке подтверждает */
  var DONE = "✅ Доставлен", DONE_SURE = "Отдал? Нажми ещё раз", armed = { k: null, at: 0 }, armTimer = null, keepSeg = null;
  function doneBtn(k) { return root && root.querySelector('[data-rk="' + k + '"] [data-a="done"]'); }
  function disarm() {
    var b = armed.k && doneBtn(armed.k);
    clearTimeout(armTimer); armed = { k: null, at: 0 };
    if (b) { b.textContent = DONE; b.classList.remove("is-armed"); }
  }
  function tapDone(p, b) {
    if (C.busy && C.busy()) return;
    if (armed.k !== p.k) {
      disarm();
      armed = { k: p.k, at: Date.now() };
      b.textContent = DONE_SURE; b.classList.add("is-armed");
      armTimer = setTimeout(disarm, 5000); haptic("impact", "medium");
      return;
    }
    if (Date.now() - armed.at < 350) return;     // случайный двойной тап
    clearTimeout(armTimer); armed = { k: null, at: 0 };
    b.textContent = "Отправляю…"; b.disabled = true;
    keepSeg = hereSeg = R.seg;                              // после отметки остаёмся в той же пачке
    C.onDone(p.oid);
  }
  function stopCard(p, i, total, ds, dp, rank) {
    var who = p.custom ? "" : '<div class="rt__who">👤 ' + esc(p.name || "Покупатель") + (p.user ? ' <span class="rt__user">@' + esc(p.user) + "</span>" : "") +
      (p.phone ? ' · <a class="tel" href="tel:' + esc(String(p.phone).replace(/[^\d+]/g, "")) + '">' + esc(p.phone) + "</a>" : "") + "</div>";
    var meta = p.custom ? '<span class="muted">своя точка</span>' :
      '<span class="muted">№' + p.oid + " · " + (p.n || 0) + " шт · <b>" + rub(p.sum) + "</b>" + (p.pay ? " · " + esc(p.pay) : "") + (p.cname ? " · 🛵 " + esc(p.cname) : "") + "</span>";
    var flags = (p.edited ? '<span class="pill pill--new">новый адрес</span>' : "") + (p.cancel ? '<span class="pill pill--cancel">будет снят</span>' : "") +
      (!p.geo ? '<span class="pill pill--cancel">не найден на карте</span>' : "");
    var badge = rank === 1 ? '<span class="rt__badge rt__badge--near">Ближайший</span>' : rank === -1 ? '<span class="rt__badge">Самый дальний</span>' : "";
    var dist = ds != null ? '<div class="rt__dist"><b>' + fmtKm(ds) + "</b> от старта" + (i > 0 && dp != null ? '<span class="muted"> · +' + fmtKm(dp) + " от предыдущей</span>" : "") + "</div>" : "";
    return '<article class="rt__stop' + (p.cancel ? " is-off" : "") + (rank === 1 ? " is-near" : "") + '" data-rk="' + p.k + '"><div class="rt__num">' + (i + 1) + "</div><div class=\"rt__body\">" +
      badge + '<div class="rt__addr">' + esc(p.addr || "Адрес не указан") + " " + flags + "</div>" + dist +
      (p.items ? '<div class="rt__items">📦 ' + esc(p.items) + "</div>" : "") + who + '<div class="rt__meta">' + meta + "</div>" +
      '<div class="rt__btns">' +
      (C.onDone && p.oid && !p.cancel ? '<button data-a="done" class="rt__done' + (armed.k === p.k ? " is-armed" : "") + '">' + (armed.k === p.k ? DONE_SURE : DONE) + "</button>" : "") +
      (!p.custom && (p.user || p.oid) ? '<button data-a="warn">📣 Предупредить</button>' : "") +
      (p.user ? '<button data-a="chat">💬 Написать</button>' : "") +
      '<button data-a="edit">✏️ Адрес</button><button data-a="del">✕</button>' +
      '<button data-a="up"' + (i === 0 ? " disabled" : "") + ' aria-label="Выше">↑</button><button data-a="down"' + (i === total - 1 ? " disabled" : "") + ' aria-label="Ниже">↓</button>' +
      "</div></div></article>";
  }

  /* пачки по 10: пачка 2 начинается от последнего адреса пачки 1. R.seg = -1 — показаны все точки.
     Выбор пачки не запоминаем: после доставок состав пачек другой, и открывался бы «хвост» вместо всего маршрута */
  function segments(list) {
    if (list.length <= BATCH) return null;
    var out = [];
    for (var i = 0; i < list.length; i += BATCH) out.push([i, Math.min(list.length, i + BATCH)]);
    return out;
  }
  function draw() {
    lastDraw = Date.now();
    var all = allPoints(), st0 = S0(), segs = segments(all);
    if (!segs || R.seg >= segs.length) R.seg = -1;
    var part = R.seg >= 0, a0 = part ? segs[R.seg][0] : 0, list = part ? all.slice(segs[R.seg][0], segs[R.seg][1]) : all;
    // старт пачки: для первой — выбранный старт, для следующих — последний адрес предыдущей
    var from = st0.geo, fromLabel = startLabel(), fromAddr = st0.addr;
    if (segs && R.seg > 0 && !(st0.auto && hereSeg === R.seg)) {
      for (var q = a0 - 1; q >= 0; q--) if (all[q].geo) { from = all[q].geo; fromLabel = "Конец пачки " + R.seg; fromAddr = all[q].addr; break; }
    }
    var st = from;
    var dist = 0, prev = st;
    list.forEach(function (p) { if (p.geo && prev) { dist += km(prev, p.geo); prev = p.geo; } else if (p.geo) prev = p.geo; });
    // ближайший и самый дальний — по расстоянию от старта
    var near = null, far = null, nd = Infinity, fd = -1;
    list.forEach(function (p) {
      if (!p.geo || p.cancel || !st) return;
      var d = km(st, p.geo);
      if (d < nd) { nd = d; near = p.k; }
      if (d > fd) { fd = d; far = p.k; }
    });
    var yl = yandexLink(list, from);
    var status = R.manual
      ? '<div class="rt__status is-manual"><span>✋ Порядок изменён вручную</span><button id="rtSort">Отсортировать заново</button></div>'
      : locked() ? '<div class="rt__status"><span>🔒 Порядок сам не меняется. Новые заказы встают в конец. Пересобрать — кнопка «📍 Я здесь» под картой</span></div>'
      : '<div class="rt__status"><span>' + (R.mode === "chain"
        ? "🔗 Цепочкой: от старта каждый следующий адрес — ближайший к предыдущему"
        : "📏 От старта: сначала ближние, потом дальние") + "</span></div>";
    var segBar = "";
    if (all.length > BATCH) {
      segBar = '<div class="rt__batch"><div class="ptabs ptabs--sm"><button data-seg="-1" aria-selected="' + !part + '">Все · ' + all.length + "</button>" +
        segs.map(function (g, i) {
          return '<button data-seg="' + i + '" aria-selected="' + (i === R.seg) + '">' + (g[0] + 1) + "–" + g[1] + "</button>";
        }).join("") + "</div>" +
        (part ? '<p class="rt__part">Показана только пачка ' + (a0 + 1) + "–" + (a0 + list.length) + '. Всего точек: <b>' + all.length + '</b>. <button data-seg="-1">Показать все</button></p>' : "") + "</div>";
    }
    var html = '<div class="rt__head"><div><b>' + (part ? "Пачка " + (a0 + 1) + "–" + (a0 + list.length) + " из " + all.length : "Всего " + all.length + " " + plural(all.length, "точка", "точки", "точек")) +
      '</b><span class="muted" id="rtSum">~' + fmtKm(dist * 1.3) + " в пути</span></div>" +
      (yl ? '<a class="pbtn" id="rtNav" href="' + esc(yl) + '" target="_blank" rel="noopener">Навигатор ↗</a>' : "") + "</div>" +
      '<div class="ptabs ptabs--sm rt__mode"><button data-mode="far" aria-selected="' + (!R.manual && R.mode !== "chain") + '">По удалённости</button>' +
      '<button data-mode="chain" aria-selected="' + (!R.manual && R.mode === "chain") + '">Цепочкой (короче путь)</button></div>' + status + segBar +
      '<div class="rt__map" id="rtMap"></div>' +
      '<div class="rt__start"><span class="rt__home">⌂</span><div><b>' + esc(fromLabel) + '</b><div class="muted small">' + esc(fromAddr || "") + (from === st0.geo && st0.at ? " · " + hhmm(st0.at) : "") + "</div></div>" +
      (segs && R.seg > 0 ? "" : '<button class="rt__chg" id="rtStart">Изменить старт</button>') + "</div>" +
      '<button class="pbtn pbtn--ghost rt__here" id="rtHere">' + HERE + "</button>" +
      (geoOff && C.onDone ? '<p class="muted small rt__geo">Геопозиция для бота выключена, поэтому после доставки старт ставится на последний адрес. <button id="rtGeoOn">Включить</button></p>' : "") +
      (list.length ? list.map(function (p, i) {
        var ds = p.geo && st ? km(st, p.geo) : null, pg = null;
        for (var k = i - 1; k >= 0; k--) if (list[k].geo) { pg = list[k].geo; break; }
        var dp = p.geo && (pg || st) ? km(pg || st, p.geo) : null;
        var rank = p.k === near ? 1 : (p.k === far && far !== near ? -1 : 0);
        return stopCard(p, a0 + i, all.length, ds, dp, rank);
      }).join("") : '<p class="empty">Адресов для маршрута нет.</p>') +
      (Object.keys(R.hidden).length ? '<button class="rt__restore" id="rtRestore">Вернуть убранные точки · ' + Object.keys(R.hidden).length + "</button>" : "") +
      '<form class="pform" id="rtAdd" autocomplete="off"><label>Добавить точку<input id="rtAddr" placeholder="Улица, дом" maxlength="120"></label>' +
      '<label>Подпись (необязательно)<input id="rtLabel" placeholder="Например, забрать сдачу" maxlength="40"></label>' +
      '<button class="pbtn" type="submit">+ Добавить в маршрут</button></form>' +
      '<p class="muted small rt__note">Порядок, старт и свои точки сохраняются в этом телефоне. Новый адрес, снятие заказа и «Предупредить» уходят в бота.</p>';
    var keepScroll = window.scrollY;
    root.innerHTML = html;
    window.scrollTo(0, keepScroll);
    drawMap(list, from, fromLabel, a0);
  }
  function hhmm(t) { var d = new Date(t); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function plural(n, a, b, c) { var m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c); }

  function drawMap(list, from, fromLabel, a0) {
    var el = document.getElementById("rtMap");
    if (!el || !window.JMap || !window.JMap.loadLeaflet) return;
    window.JMap.loadLeaflet().then(function (L) {
      if (map) { map.remove(); map = null; }
      map = L.map(el, { zoomControl: true, attributionControl: true });
      window.JMap.tiles(L).addTo(map);
      layer = L.layerGroup().addTo(map);
      // Leaflet не пускает клики из всплывашки наружу — вешаем кнопку прямо на неё
      map.on("popupopen", function (ev) {
        var bt = ev.popup.getElement() && ev.popup.getElement().querySelector("[data-goto]");
        if (bt) bt.addEventListener("click", function () {
          map.closePopup();
          var card = root.querySelector('[data-rk="' + bt.dataset.goto + '"]');
          if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("is-flash"); setTimeout(function () { card.classList.remove("is-flash"); }, 1400); }
        });
      });
      var bounds = [];
      if (from) {
        L.marker(from, { icon: L.divIcon({ className: "rtpin rtpin--home", html: "⌂", iconSize: [34, 34], iconAnchor: [17, 17] }) })
          .addTo(layer).bindPopup("<b>" + esc(fromLabel) + "</b>");
        bounds.push(from);
      }
      list.forEach(function (p, i) {
        if (!p.geo) return;
        var m = L.marker(p.geo, { icon: L.divIcon({ className: "rtpin" + (p.custom ? " rtpin--own" : "") + (p.cancel ? " rtpin--off" : ""), html: String(a0 + i + 1), iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(layer);
        // короткая подпись: номер, имя, адрес; всё остальное — в карточке под картой
        var pop = '<div class="rtpop"><b>' + (a0 + i + 1) + ". " + esc(p.name || "Точка") + '</b><div class="rtpop__a">' + esc(p.addr) + "</div>" +
          '<button class="rtpop__go" data-goto="' + p.k + '">К точке в списке ↓</button></div>';
        m.bindPopup(pop, { maxWidth: 230, minWidth: 180, autoPanPadding: [16, 16], closeButton: true, className: "rtpopw" });
        bounds.push(p.geo);
      });
      if (bounds.length > 1) map.fitBounds(bounds, { padding: [28, 28] });
      else if (bounds.length) map.setView(bounds[0], 14);
      else map.setView([55.172, 59.672], 12);
      roadLine(list, from);
    }).catch(function () { el.innerHTML = '<p class="empty">Карта не загрузилась — список ниже работает.</p>'; });
  }

  /* линия маршрута по дорогам (OSRM); если сервис недоступен — пунктир по прямой */
  function roadLine(list, from) {
    var L = window.L, pts = [from].concat(list.filter(function (p) { return p.geo && !p.cancel; }).map(function (p) { return p.geo; })).filter(Boolean);
    if (lineLayer) { lineLayer.remove(); lineLayer = null; }
    if (pts.length < 2) return;
    lineLayer = L.polyline(pts, { color: "#ff3b55", weight: 3, opacity: .55, dashArray: "6 8" }).addTo(map);
    var my = ++routeReq;
    var url = "https://router.project-osrm.org/route/v1/driving/" + pts.map(function (g) { return g[1] + "," + g[0]; }).join(";") + "?overview=full&geometries=geojson";
    fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      if (my !== routeReq || !j || !j.routes || !j.routes[0] || !map) return;
      var rt = j.routes[0], line = rt.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
      if (lineLayer) lineLayer.remove();
      lineLayer = L.polyline(line, { color: "#ff3b55", weight: 5, opacity: .85 }).addTo(map);
      var s = document.getElementById("rtSum");
      if (s) s.textContent = (rt.distance / 1000).toFixed(1) + " км · ~" + Math.round(rt.duration / 60) + " мин в пути";
    }).catch(function () {});
  }

  /* ── нижние листы: правка адреса, удаление, предупреждение ── */
  function sheet(html, bind) {
    var w = document.createElement("div");
    w.className = "rtsheet";
    w.innerHTML = '<div class="rtsheet__bg" data-x="1"></div><div class="rtsheet__box">' + html + "</div>";
    document.body.appendChild(w);
    function close() { w.remove(); }
    w.addEventListener("click", function (e) { if (e.target.dataset.x) close(); });
    bind(w, close);
    var inp = w.querySelector("input");
    if (inp) setTimeout(function () { inp.focus(); }, 60);
  }
  function find(k) { var l = allPoints(); for (var i = 0; i < l.length; i++) if (l[i].k === k) return l[i]; return null; }

  function editAddr(p) {
    sheet('<h3>Новый адрес</h3><p class="muted small">' + (p.oid ? "Заказ №" + p.oid + " · " + esc(p.name || "") : esc(p.name)) + '</p>' +
      '<form class="pform" id="rsForm"><input id="rsAddr" value="' + esc(p.addr || "") + '" maxlength="120"><p class="err" id="rsErr"></p>' +
      '<button class="pbtn" type="submit">Сохранить</button><button class="pbtn pbtn--ghost" type="button" data-x="1">Отмена</button></form>',
    function (w, close) {
      w.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        var a = w.querySelector("#rsAddr").value.trim();
        if (a.length < 4) { w.querySelector("#rsErr").textContent = "Напиши улицу и дом"; return; }
        w.querySelector("button[type=submit]").textContent = "Ищу на карте…";
        geocode(a).then(function (g) {
          if (p.custom) R.custom.forEach(function (c) { if (c.k === p.k) { c.addr = a; c.geo = g; } });
          else {
            R.edits[p.oid] = { addr: a, geo: g };
            if (C.onEditAddr) C.onEditAddr(p.oid, a, g);
          }
          autoSort();
          persist(); close(); draw(); haptic("notify", "success");
          toast(g ? "Адрес обновлён" : "Адрес сохранён, но на карте не найден");
        });
      });
    });
  }
  function delPoint(p) {
    var cancelText = C.role === "a" ? "❌ Отменить заказ" : "↩️ Отказаться от заказа";
    sheet("<h3>Убрать точку</h3><p class=\"muted small\">" + esc(p.addr) + "</p><div class=\"rtsheet__col\">" +
      '<button class="pbtn pbtn--ghost" data-d="hide">Убрать только из маршрута</button>' +
      (p.custom ? "" : '<button class="pbtn" data-d="cancel">' + cancelText + "</button>") +
      '<button class="pbtn pbtn--ghost" data-x="1">Отмена</button></div>',
    function (w, close) {
      w.addEventListener("click", function (e) {
        var b = e.target.closest("[data-d]");
        if (!b) return;
        if (b.dataset.d === "hide") {
          if (p.custom) R.custom = R.custom.filter(function (c) { return c.k !== p.k; });
          else R.hidden[p.k] = 1;
        } else if (C.onCancel) { C.onCancel(p.oid); toast(C.role === "a" ? "Заказ будет отменён после «Сохранить»" : "Отказ уйдёт после «Отправить»"); }
        persist(); close(); draw(); haptic("select");
      });
    });
  }
  /* ── где курьер сейчас ──
     cb(точка | null, причина). auto — без спроса после доставки: если доступ запрещён, не пристаём */
  var HERE = "📍 Я здесь — пересобрать маршрут", geoOff = false, geoReq = 0, hereSeg = null;
  function locMgr() {
    var lm = C.tg && C.tg.LocationManager;
    try { return lm && lm.init && (!C.tg.isVersionAtLeast || C.tg.isVersionAtLeast("8.0")) ? lm : null; } catch (e) { return null; }
  }
  function getGeo(auto, cb) {
    var over = false, lm = locMgr(), started = false;
    var timer = setTimeout(function () { fin(null, "timeout"); }, auto ? 60000 : 20000);   // при первом разе человек ещё читает запрос доступа
    function fin(g, why, acc) { if (over) return; over = true; clearTimeout(timer); if (g) geoOff = false; else if (why === "denied") geoOff = true; cb(g, why, acc); }
    function pt(lat, lon) { return [+(+lat).toFixed(6), +(+lon).toFixed(6)]; }
    function nav() {
      if (over) return;
      if (!navigator.geolocation || (auto && geoOff)) return fin(null, geoOff ? "denied" : "none");
      navigator.geolocation.getCurrentPosition(function (x) { fin(pt(x.coords.latitude, x.coords.longitude), "", x.coords.accuracy); },
        function (e) { fin(null, e && e.code === 1 ? "denied" : "none"); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
    }
    function ready() {
      if (started || over) return;
      started = true;
      try {
        if (!lm.isLocationAvailable) return nav();
        if (lm.isAccessRequested && !lm.isAccessGranted) {
          if (!auto) lm.openSettings();
          return fin(null, "denied");
        }
        lm.getLocation(function (d) { if (d) fin(pt(d.latitude, d.longitude), "", d.horizontal_accuracy); else fin(null, "denied"); });
      } catch (e) { nav(); }
    }
    if (!lm) return nav();
    try {
      if (lm.isInited) return ready();          // повторный init колбэк уже не вызывает
      lm.init(ready);
      setTimeout(function () { if (!started) { started = true; nav(); } }, 3000);
    } catch (e) { started = true; nav(); }
  }
  /* сам курьер нажал «Я здесь»: новая точка старта И новая сортировка */
  function here(b, then) {
    var was = b.textContent;
    b.textContent = "Определяю…"; b.disabled = true;
    var id = ++geoReq;
    getGeo(false, function (g, why) {
      if (id !== geoReq) return;
      b.textContent = was; b.disabled = false;
      if (!g) { toast(why === "denied" ? "Разреши боту геопозицию в настройках и нажми ещё раз" : "Не получилось узнать место. Впиши адрес через «Изменить старт»"); return; }
      setStart({ addr: placeName(g), geo: g, me: 1, at: Date.now() }, "Маршрут пересобран от того места, где ты сейчас");
      if (then) then();
    });
  }
  function setStart(st, msg) { geoReq++; R.start = st; R.base = null; R.want = 0; R.seg = -1; hereSeg = null; sortByDistance(); draw(); haptic("notify", "success"); toast(msg); }
  function placeName(g) {
    var best = null, bd = 0.15;
    (R.start && R.start.geo && R.start.auto ? [R.start] : []).concat(allPoints()).forEach(function (p) { var d = p.geo && p.addr ? km(g, p.geo) : 9; if (d < bd) { bd = d; best = p.addr.replace(/^рядом: /, ""); } });
    return best ? "рядом: " + best : "Моё место (" + g[0].toFixed(4) + ", " + g[1].toFixed(4) + ")";
  }
  /* Заказ доставлен: старт переезжает к курьеру, порядок точек НЕ трогаем.
     Сразу ставим адрес, где он только что отдал заказ, а как придёт геопозиция — уточняем по ней */
  function delivered(cfg, ids) {
    quiet = true;
    try {
      open(cfg);
      var done = allPoints().filter(function (p) { return p.oid && ids.indexOf(p.oid) >= 0; });
      R.lock = R.want = Date.now();
      if (!(R.start && R.start.auto)) R.base = R.start || null;      // вернём, когда этот развоз закончится
      if (done.length === 1 && done[0].geo) R.start = { addr: done[0].addr, geo: done[0].geo, auto: 1, at: R.want };
      persist();
    } finally { quiet = false; }
    follow();
  }
  function follow() {
    var id = ++geoReq;
    getGeo(true, function (g, why, acc) {
      if (id !== geoReq || !R) return;
      R.want = 0;
      if (g && !(acc > 500)) R.start = { addr: placeName(g), geo: g, me: 1, auto: 1, at: Date.now() };   // грубую точку (по вышке) не берём
      quiet = true;
      try { persist(); } finally { quiet = false; }
      if (!root || !root.isConnected) return;
      if (popupOpen() || (document.activeElement && root.contains(document.activeElement) && document.activeElement.tagName === "INPUT")) softDraw(); else draw();
    });
  }

  function startSheet() {
    var cur = R.start && R.start.geo && !R.start.me ? R.start.addr : "";
    sheet("<h3>Откуда начинаешь развозить</h3><p class=\"muted small\">Маршрут отсортируется от этой точки. Сейчас: " + esc(startLabel()) + "</p>" +
      '<form class="pform" id="rsStart"><input id="rsSAddr" value="' + esc(cur) + '" placeholder="Улица, дом — например, Ленина 5" maxlength="120"><p class="err" id="rsSErr"></p>' +
      '<button class="pbtn" type="submit">Начать отсюда</button></form><div class="rtsheet__col">' +
      '<button class="pbtn pbtn--ghost" data-st="me">📍 Где я сейчас</button>' +
      (R.start && R.start.geo ? '<button class="pbtn pbtn--ghost" data-st="home">⌂ Вернуть точку выдачи</button>' : "") +
      '<button class="pbtn pbtn--ghost" data-x="1">Отмена</button></div>',
    function (w, close) {
      function done(st, msg) { close(); setStart(st, msg); }
      w.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        var a = w.querySelector("#rsSAddr").value.trim();
        if (a.length < 4) { w.querySelector("#rsSErr").textContent = "Напиши улицу и дом"; return; }
        w.querySelector("button[type=submit]").textContent = "Ищу на карте…";
        geocode(a).then(function (g) {
          if (!g) { w.querySelector("#rsSErr").textContent = "Не нашёл на карте — проверь адрес"; w.querySelector("button[type=submit]").textContent = "Начать отсюда"; return; }
          done({ addr: a, geo: g }, "Маршрут от «" + a + "»");
        });
      });
      w.addEventListener("click", function (e) {
        var b = e.target.closest("[data-st]");
        if (!b) return;
        if (b.dataset.st === "home") { done(null, "Маршрут от точки выдачи"); return; }
        here(b, close);
      });
    });
  }
  function warn(p) {
    var opts = [[0, "Я на месте"], [3, "Буду через 3 мин"], [5, "Через 5 мин"], [10, "Через 10 мин"]];
    sheet("<h3>Предупредить клиента</h3><p class=\"muted small\">" + esc(p.name || "") + (p.user ? " · @" + esc(p.user) : "") + " · " + esc(p.addr) + "</p>" +
      '<div class="rtsheet__col">' + opts.map(function (o) { return '<button class="pbtn" data-m="' + o[0] + '">📣 ' + o[1] + "</button>"; }).join("") +
      (p.user ? '<button class="pbtn pbtn--ghost" data-chat="1">💬 Написать самому в Telegram</button>' : "") +
      '<button class="pbtn pbtn--ghost" data-x="1">Отмена</button></div>' +
      '<p class="muted small">Сообщение отправит бот от имени магазина. Панель закроется — откроешь её снова кнопкой внизу чата.</p>',
    function (w, close) {
      w.addEventListener("click", function (e) {
        if (e.target.closest("[data-chat]")) { close(); chat(p); return; }
        var b = e.target.closest("[data-m]");
        if (!b) return;
        close();
        if (C.notify) C.notify(p.oid, +b.dataset.m);
      });
    });
  }
  function chat(p) {
    if (!p.user) { toast("У клиента нет username — позвони по телефону"); return; }
    var url = "https://t.me/" + p.user;
    try { if (C.tg && C.tg.openTelegramLink) { C.tg.openTelegramLink(url); return; } } catch (e) {}
    window.open(url, "_blank");
  }

  function bind() {
    root.addEventListener("click", function (e) {
      var md = e.target.closest("[data-mode]");
      if (md || e.target.closest("#rtSort")) {
        if (md) R.mode = md.dataset.mode;
        sortByDistance(); draw(); haptic("impact", "light");
        toast(R.mode === "chain" ? "Маршрут построен цепочкой" : "Отсортировано от ближних к дальним");
        return;
      }
      if (e.target.closest("#rtRestore")) { R.hidden = {}; persist(); draw(); return; }
      var gt = e.target.closest("[data-goto]");
      if (gt) {
        if (map) map.closePopup();
        var card = root.querySelector('[data-rk="' + gt.dataset.goto + '"]');
        if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("is-flash"); setTimeout(function () { card.classList.remove("is-flash"); }, 1400); }
        return;
      }
      if (e.target.closest("#rtStart")) { startSheet(); return; }
      var hb = e.target.closest("#rtHere");
      if (hb) { here(hb); return; }
      if (e.target.closest("#rtGeoOn")) {
        var lm = locMgr();
        try { if (!lm || !lm.isInited) throw 0; lm.openSettings(); } catch (x) { toast("Разреши геопозицию для Telegram в настройках телефона"); }
        geoOff = false; return;
      }
      var sg = e.target.closest("[data-seg]");
      if (sg) { R.seg = +sg.dataset.seg; draw(); haptic("select"); window.scrollTo(0, root.offsetTop); return; }
      var nav = e.target.closest("#rtNav");
      if (nav && C.tg && C.tg.openLink) { e.preventDefault(); try { C.tg.openLink(nav.href); } catch (x) { location.href = nav.href; } return; }
      var b = e.target.closest("[data-a]");
      if (!b) return;
      var card = b.closest("[data-rk]"), k = card ? card.dataset.rk : b.dataset.pk, p = find(k);
      if (!p) return;
      var a = b.dataset.a;
      if (a === "up" || a === "down") {
        var vis = allPoints().map(function (x) { return x.k; }), i = vis.indexOf(k), j = a === "up" ? i - 1 : i + 1;
        if (j < 0 || j >= vis.length) return;
        vis[i] = vis[j]; vis[j] = k;
        R.order = vis.concat(Object.keys(R.hidden));
        R.manual = true;
        persist(); draw(); haptic("select"); return;
      }
      if (a === "done") return tapDone(p, b);
      if (a === "edit") return editAddr(p);
      if (a === "del") return delPoint(p);
      if (a === "warn") return warn(p);
      if (a === "chat") return chat(p);
    });
    root.addEventListener("submit", function (e) {
      if (e.target.id !== "rtAdd") return;
      e.preventDefault();
      var a = document.getElementById("rtAddr").value.trim(), lb = document.getElementById("rtLabel").value.trim();
      if (a.length < 4) { toast("Напиши улицу и дом"); return; }
      var btn = e.target.querySelector("button");
      btn.textContent = "Ищу на карте…";
      geocode(a).then(function (g) {
        var k = "c" + Date.now().toString(36);
        R.custom.push({ k: k, addr: a, geo: g, label: lb });
        R.order.push(k);
        autoSort();
        persist(); draw(); haptic("notify", "success");
        toast(g ? "Точка добавлена" : "Добавил, но на карте не нашёл — проверь адрес");
      });
    });
    // кнопки во всплывашках карты живут вне root — слушаем документ один раз
    if (docBound) return;
    docBound = true;
    document.addEventListener("click", function (e) {
      var b = e.target.closest(".rtpop [data-a]");
      if (!b) return;
      var p = find(b.dataset.pk);
      if (!p) return;
      if (b.dataset.a === "warn") warn(p); else chat(p);
    });
  }

  function open(cfg) {
    C = cfg;
    var st = load(stateKey(), {});
    R = { order: st.order || [], hidden: st.hidden || {}, custom: st.custom || [], edits: {}, manual: !!st.manual, mode: st.mode || "far",
      start: st.start || null, base: st.base || null, lock: st.lock || 0, want: st.want || 0, seg: -1 };
    // правки адресов держим, только пока заказ ещё в списке и адрес в нём старый
    var live = {};
    C.points.forEach(function (p) { live[p.oid] = p; });
    Object.keys(st.edits || {}).forEach(function (oid) { if (live[oid] && live[oid].addr !== st.edits[oid].addr) R.edits[oid] = st.edits[oid]; });
    // развоз закончен (или был вчера) — снова сортируем сами и от обычного старта
    if (R.lock && (!locked() || !C.points.some(function (p) { return R.order.indexOf("o" + p.oid) >= 0; }))) {
      if (R.start && R.start.auto) R.start = R.base;
      R.lock = 0; R.base = null; R.want = 0;
      var q = quiet; quiet = true; persist(); quiet = q;
    }
    if (geoCache[C.start.addr]) { C.start.geo = geoCache[C.start.addr]; C.start.exact = true; }
    autoSort();
  }
  function mount(el, cfg) {
    root = el;
    open(cfg);
    if (keepSeg !== null) { R.seg = keepSeg; keepSeg = null; }
    if (root.dataset.rtBound !== "1") { bind(); root.dataset.rtBound = "1"; }
    draw();
    fillGeo();
    // окно закрылось сразу после отметки (нет прямой связи) — геопозицию берём при следующем открытии
    if (R.want && Date.now() - R.want < 600000 && !geoReq) follow();
  }
  function refresh() { if (root && root.isConnected) draw(); }

  /* порядок заказов в маршруте — бот по нему говорит клиентам их номер в очереди */
  function order(cfg) {
    quiet = true;
    try { open(cfg); return oids(); } finally { quiet = false; }
  }

  window.JRoute = { mount: mount, order: order, delivered: delivered, refresh: refresh, _sort: function () { sortByDistance(); draw(); } };
})();
