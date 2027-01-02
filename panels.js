/* JUUG SHOP — админ-панель и кабинет курьера внутри Mini App.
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
  var freshAt = null;   // когда бот в последний раз прислал свежие данные прямо в открытый кабинет
  function stamp() {
    if (freshAt) return ("0" + freshAt.getHours()).slice(-2) + ":" + ("0" + freshAt.getMinutes()).slice(-2);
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
      var th = window.JTheme ? window.JTheme.btn() : { btn: "#e4e4ea", btnText: "#0b0b0c" };
      var p = { text: text, color: th.btn, text_color: th.btnText, is_visible: true, is_active: true };
      if (U.ver("7.10")) p.has_shine_effect = true;
      mb.setParams(p);
      mb.show();
    } else {
      $("cta").hidden = !text;
      $("cta").textContent = text || "";
    }
  }
  /* кабинет курьера шлёт отметки прямо боту и остаётся открытым.
     Нет связи с сервером или бот старый — уходим на обычный способ Telegram, он закрывает окно */
  var busy = false;
  function send(obj, okText) {
    if (busy) return;
    var ap = D && D.ap;
    if (!ap || obj.a !== "cur" || !window.fetch) { sendTg(obj, okText); return; }
    busy = true;
    setCta("Сохраняю…", null);
    if (inTg) try { tg.MainButton.showProgress(true); } catch (e) {}
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); else fin(null); }, 15000), over = false;
    function fin(res) {
      if (over) return;
      over = true; busy = false; clearTimeout(timer);
      if (inTg) try { tg.MainButton.hideProgress(); } catch (e) {}
      if (!res || !res.ok || !res.d) { sendTg(obj, okText); return; }
      D = S.D = res.d; freshAt = new Date();
      K.sh = null; K.nt = [];
      ["tk", "go", "dn", "rl", "cx", "ea"].forEach(function (k) { K[k] = {}; });
      var y = window.scrollY;
      kRender();
      window.scrollTo(0, y);
      U.haptic("notify", "success");
      window.JToast((res.msg && res.msg.length === 1 && res.msg[0]) || "✅ " + okText);
    }
    fetch(ap[0] + "/api/cur", { method: "POST", headers: { "Content-Type": "text/plain" }, signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify({ u: ap[1], e: ap[2], s: ap[3], d: obj }) })
      .then(function (r) { return r.ok ? r.json() : null; }).then(fin, function () { fin(null); });
  }
  function sendTg(obj, okText) {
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
  function oldBot() {
    return D && D.tm == null ? '<p class="warn">⚠️ Бот на сервере ещё старый: отмена заказов, призы и обнуление топа не сработают. ' +
      "Обнови бота на сервере и нажми /start.</p>" : "";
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
  function gis(addr) {
    if (!addr || !window.JMap || !window.JMap.gisLink) return "";
    return ' <a class="gis" href="' + esc(window.JMap.gisLink(addr)) + '" target="_blank" rel="noopener">2ГИС</a>';
  }
  function openLink(e) {
    var a = e.target.closest("a.gis");
    if (!a) return false;
    if (inTg && tg.openLink) { e.preventDefault(); try { tg.openLink(a.href); } catch (x) { location.href = a.href; } }
    return true;
  }
  function payTag(p, ch) { return p === "t" ? "💳 переводом" : "💵 наличными" + (ch ? ", сдача с " + rub(ch) : ""); }

  /* ══════════════════════ АДМИН ══════════════════════ */
  /* как называть варианты: у подов — цвета, у жидкостей/одноразок/снюса — вкусы */
  function vlab(p) {
    var t = (p && p.variants_title) || (p && p.cat === "pods" ? "Цвета" : "Вкусы");
    var one = /цвет/i.test(t) ? "цвет" : /вкус/i.test(t) ? "вкус" : "вариант";
    return { many: t, one: one };
  }
  function catLab(cat) { return vlab({ cat: cat, variants_title: cat === "pods" ? "Цвета" : cat === "parts" ? "Варианты" : "Вкусы" }); }
  var CAT_PH = { pods: "Чёрный\nСеребристый\nГрадиент синий", parts: "0.6 Ом\n0.8 Ом\n1.0 Ом" };
  var A = { pz: null, tr: 0, dl: {}, dlOpen: null, up: {}, pr: {}, prOpen: null, bc: "", nv: [], pq: "", nvOpen: null, gk: 0, ea: {}, nt: [], tab: "orders", st: {}, os: {}, oc: {}, rc: {}, np: [], dp: {}, nc: [], filter: "all", q: "", open: {} };

  function adminChanges() {
    return Object.keys(A.st).length + Object.keys(A.os).length + Object.keys(A.oc).length + Object.keys(A.rc).length +
      A.np.length + Object.keys(A.dp).length + A.nc.length + Object.keys(A.ea).length + (A.gk ? 1 : 0) + A.nv.length + (pzChanged() ? 1 : 0) + (A.tr ? 1 : 0) + Object.keys(A.dl).length + Object.keys(A.up).length + Object.keys(A.pr).length;
  }
  function pzOrig() { var p = D.tp || []; return [p[0] || "", p[1] || "", p[2] || ""]; }
  function pzChanged() { if (!A.pz) return false; var o = pzOrig(); return A.pz.some(function (x, i) { return x.trim() !== o[i]; }); }
  function adminSync() {
    var n = adminChanges();
    var m10 = n % 10, m100 = n % 100;
    var w = m10 === 1 && m100 !== 11 ? "изменение" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "изменения" : "изменений");
    setCta(n ? "Сохранить · " + n + " " + w : "", adminSave);
  }
  /* ── блокировка покупателя: уходит боту сразу, поэтому только со второго нажатия по той же кнопке ── */
  var banArm = { key: null, at: 0, t: null };
  function banLabel(key) { return key.charAt(0) === "u" ? "Разблокировать" : "🚫 Заблокировать" + (A.tab === "ban" ? "" : " покупателя"); }
  function banBtn(key) {
    var on = banArm.key === key;
    return '<button class="ban' + (on ? " is-armed" : "") + '" data-ban="' + key + '">' + (on ? "Точно? Нажми ещё раз" : banLabel(key)) + "</button>";
  }
  function banOff() {
    var b = banArm.key && root.querySelector('[data-ban="' + banArm.key + '"]');
    clearTimeout(banArm.t); banArm.key = null;
    if (b) { b.textContent = banLabel(b.dataset.ban); b.classList.remove("is-armed"); }
  }
  function banTap(b) {
    var key = b.dataset.ban;
    if (banArm.key !== key) {
      banOff();
      banArm = { key: key, at: Date.now(), t: setTimeout(banOff, 5000) };
      b.textContent = "Точно? Нажми ещё раз"; b.classList.add("is-armed"); U.haptic("impact", "medium");
      return;
    }
    if (Date.now() - banArm.at < 350) return;     // случайный двойной тап
    banOff();
    adminSave(key);
  }
  function adminBans() {
    var bn = D.bn || [], cl = D.cl || [], n = D.bnc || bn.length;
    var html = '<p class="muted small">Заблокированный не сможет оформить заказ ни с этого аккаунта, ни с другого, если укажет тот же телефон. ' +
      "Рассылки ему не приходят. Уже оформленные заказы остаются — отмени их сам, если везти не нужно.</p>" +
      '<h3 class="psec">Заблокированы' + (n ? " · " + n : "") + "</h3>";
    html += bn.length ? bn.map(function (r) {
      return '<div class="qrow banrow"><span><b>' + esc(r[1] || "Покупатель") + "</b>" + (r[2] ? " @" + esc(r[2]) : "") +
        "<small>" + (r[3] ? "+7" + esc(r[3]) + " · " : "") + "с " + esc(r[4]) + "</small></span>" + banBtn("u" + r[0]) + "</div>";
    }).join("") : '<p class="empty">Никто не заблокирован.</p>';
    if (n > bn.length) html += '<p class="muted small">Показаны последние ' + bn.length + " из " + n + ".</p>";
    if (cl.length) html += '<h3 class="psec">Недавние покупатели</h3><p class="muted small">Их заказы уже закрыты. У активных заказов кнопка блокировки — на самой карточке.</p>' +
      cl.map(function (r) {
        return '<div class="qrow banrow"><span><b>' + esc(r[1] || "Покупатель") + "</b><small>№" + r[0] + " · " + esc(r[3]) + " · " + (r[2] ? "доставлен" : "отменён") +
          "</small></span>" + banBtn("o" + r[0]) + "</div>";
      }).join("");
    return html;
  }
  function adminSave(ban) {
    var o = { a: "adm", cv: S.catalogVersion };
    if (typeof ban !== "string") ban = "";
    if (ban) o[ban.charAt(0) === "u" ? "ub" : "bl"] = [+ban.slice(1)];
    var st = Object.keys(A.st).map(function (k) { var a = k.split("."); return [+a[0], +a[1], A.st[k]]; });
    if (st.length) o.s = st;
    var os = Object.keys(A.os).map(function (k) { return [+k, A.os[k]]; });
    if (os.length) o.os = os;
    var oc = Object.keys(A.oc).map(function (k) { return [+k, A.oc[k]]; });
    if (oc.length) o.oc = oc;
    var rc = Object.keys(A.rc).map(Number);
    if (rc.length) o.rc = rc;
    if (A.np.length) o.np = A.np;
    var dp = Object.keys(A.dp);
    if (dp.length) o.dp = dp;
    var up = Object.keys(A.up);
    if (up.length) o.up = up;
    if (Object.keys(A.pr).length) o.pr = A.pr;
    if (A.nc.length) o.nc = A.nc;
    var ea = Object.keys(A.ea).map(function (k) { return A.ea[k]; });
    if (ea.length) o.ea = ea;
    if (A.nt.length) o.nt = A.nt;
    if (A.gk) o.gk = A.gk;
    if (pzChanged()) o.pz = A.pz.map(function (x) { return x.trim(); });
    if (A.tr) o.tr = 1;
    if (A.nv.length) o.nv = A.nv;
    if (Object.keys(A.dl).length) o.dl = A.dl;
    if (A.ph) o.ph = A.ph;
    send(o, A.nt.length ? "Клиент предупреждён" : ban ? (o.ub ? "Покупатель разблокирован" : "Покупатель заблокирован") : "Изменения отправлены");
  }
  function courierNameA(uid) {
    var c = (D.cr || []).filter(function (x) { return x[0] === uid; })[0];
    return c ? c[1] : "—";
  }

  /* если все заказы не влезли в кнопку — листаем страницами (бот пришлёт новую кнопку) */
  function pager(pg, what) {
    if (!pg) return "";
    var off = pg[0], total = pg[1], n = pg[2];
    return '<div class="pager"><span>Показаны ' + what + " <b>" + (off + 1) + "–" + (off + n) + "</b> из <b>" + total + "</b></span>" +
      (off > 0 ? '<button data-pg="' + Math.max(0, off - n) + '">← Предыдущие</button>' : "") +
      (off + n < total ? '<button data-pg="' + (off + n) + '">Следующие →</button>' : "") + "</div>";
  }
  /* заказы разложены по нескольким кнопкам внизу чата — говорим, какая часть открыта и где остальные */
  function chunkNote() {
    var c = D.ch;
    if (!c || (c[0] === 0 && c[1] >= c[2])) return "";
    return '<p class="warn">Здесь заказы ' + (c[0] + 1) + "–" + c[1] + " из <b>" + c[2] + "</b>. Остальные — в соседних кнопках внизу чата" +
      (D.r === "k" ? " или появятся, когда отдашь эти" : "") + ".</p>";
  }
  /* состав заказа: если бот прислал только номера позиций (так ссылка короче) — собираем названия из каталога */
  function itemsText(r) {
    if (r[9] || !r[12]) return r[9] || "";
    return r[12].map(function (it) {
      var p = S.products[it[0]], v = p && p.variants[it[1]];
      return (p ? p.name : "Товар") + (v ? " " + v.name : "") + "×" + it[2];
    }).join("; ");
  }
  function pageTo(off) {
    var dirty = D.r === "a" ? adminChanges() : kChanges();
    if (dirty) { window.JToast("Сначала сохрани изменения — потом листай"); U.haptic("notify", "error"); return; }
    if (D.r === "a") send({ a: "adm", cv: S.catalogVersion, pg: off }, "Открываю следующие заказы");
    else send({ a: "cur", pg: off }, "Открываю следующие заказы");
  }
  function adminOrders() {
    var list = D.o || [];
    if (!list.length) return '<p class="empty">Активных заказов нет 👌</p>';
    var html = D.lt ? "" : pager(D.pg, "заказы");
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
        '<div class="ocard__addr">📍 ' + esc(r[5] || "—") + gis(r[5]) + "</div>" +
        '<div class="ocard__who">👤 ' + esc(r[7]) + " " + telLink(r[6]) + (banned(id) ? ' <span class="pill pill--cancel">🚫 заблокирован</span>' : "") + "</div>" +
        '<div class="ocard__items">' + esc(itemsText(r)) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[3]) + '</b><span class="muted">' + r[4] + " шт · " + payTag(r[10], r[11]) + "</span></div>" +
        '<div class="ocard__ctl"><label><span>Статус</span><select data-os="' + id + '">' + stOpts + '</select></label>' +
        '<label><span>Курьер</span><select data-oc="' + id + '">' + cOpts + "</select></label></div>" +
        '<div class="ocard__btns"><button data-ocx="' + id + '" aria-pressed="' + (st === "canceled") + '">' +
        (st === "canceled" ? "✓ Будет отменён" : "❌ Отменить заказ") + "</button>" + (D.bo && !banned(id) ? banBtn("o" + id) : "") + "</div></article>";
    }).join("");
  }
  function banned(id) { return (D.bo || []).indexOf(id) >= 0; }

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
        if (p.cat !== c.id || p.hidden) return;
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
  /* ── сборка: сколько и чего отдать курьерам ── */
  function adminPick() {
    var list = (D.o || []).filter(function (r) {
      var st = A.os[r[0]] || r[1];
      return st !== "done" && st !== "canceled";
    });
    if (!list.length) return '<p class="empty">Собирать нечего — активных заказов нет 👌</p>';
    if (!list.some(function (r) { return r[12]; })) {
      return '<p class="warn">Состав заказов не пришёл. Обнови бота на сервере, чтобы видеть сборку.</p>';
    }
    var groups = {}, order = [];
    function bucket(cid) {
      if (!groups[cid]) { groups[cid] = { items: {}, ids: [], n: 0, sum: 0 }; order.push(cid); }
      return groups[cid];
    }
    var all = bucket("all");
    list.forEach(function (r) {
      var cid = A.oc[r[0]] != null ? A.oc[r[0]] : r[2];
      var g = bucket(String(cid || 0));
      [g, all].forEach(function (b) {
        b.ids.push(r[0]); b.sum += r[3];
        (r[12] || []).forEach(function (it) {
          var k = it[0] + "." + it[1];
          b.items[k] = (b.items[k] || 0) + it[2];
          b.n += it[2];
        });
      });
    });
    function block(key, title) {
      var g = groups[key];
      var rows = Object.keys(g.items).map(function (k) {
        var a = k.split("."), p = S.products[+a[0]], v = p && p.variants[+a[1]];
        return { name: p ? p.name : "Товар", v: v ? v.name : "", q: g.items[k], cat: p ? p.cat : "" };
      }).sort(function (x, y) { return (x.name + x.v).localeCompare(y.name + y.v, "ru"); });
      return '<section class="pick"><div class="pick__h"><b>' + esc(title) + '</b><span class="muted">' + g.n + " шт · " + g.ids.length + " зак. · " + rub(g.sum) + "</span></div>" +
        rows.map(function (x) { return '<div class="pick__row"><span>' + esc(x.name) + (x.v ? ' <span class="muted">· ' + esc(x.v) + "</span>" : "") + "</span><b>× " + x.q + "</b></div>"; }).join("") +
        '<div class="pick__orders muted">Заказы: ' + g.ids.map(function (i) { return "№" + i; }).join(", ") + "</div></section>";
    }
    var html = '<p class="muted small">Что выдать курьерам по активным заказам. Учтены изменения, которые ещё не сохранены.</p>';
    html += block("all", "Всего собрать");
    order.forEach(function (k) {
      if (k === "all") return;
      html += block(k, k === "0" ? "Без курьера" : "🛵 " + courierNameA(+k));
    });
    return html;
  }

  /* ── добавление товаров ── */
  function adminProducts() {
    var cats = S.cats.map(function (c) { return '<option value="' + c.id + '">' + esc(c.title) + "</option>"; }).join("");
    var html = '<form class="pform" id="npForm" autocomplete="off">' +
      '<label>Раздел<select id="npCat">' + cats + "</select></label>" +
      '<label>Название<input id="npName" maxlength="40" placeholder="Например, HUSKY Double Ice" required></label>' +
      '<div class="row2"><label>Цена, ₽<input id="npPrice" inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="500" required></label>' +
      '<label><span id="npQtyL">Штук каждого вкуса</span><input id="npQty" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0"></label></div>' +
      '<label><span id="npVarsL">Вкусы — каждый с новой строки</span><textarea id="npVars" maxlength="1200" placeholder="Клубника банан&#10;Вишня кола&#10;Мята"></textarea></label>' +
      '<label>Доставка этого товара, ₽ — 0 или пусто, если бесплатно<input id="npDl" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0"></label>' +
      '<label>Описание (необязательно) — например «Крепость: 20 мг»<input id="npSpec" maxlength="80"></label>' +
      '<p class="err" id="npErr"></p>' +
      '<button class="pbtn" type="submit">Добавить в список</button></form>';
    if (A.np.length) {
      html += '<h3 class="psec">Будут добавлены</h3>' + A.np.map(function (p, i) {
        return '<div class="qrow"><span><b>' + esc(p[1]) + "</b> · " + rub(p[2]) + " · " + p[3].length + " " + catLab(p[0]).one + "." + (p[6] ? " · 🚚 " + rub(p[6]) : "") + "</span>" +
          '<button data-npx="' + i + '">Убрать</button></div>';
      }).join("");
    }
    var custom = S.products.filter(function (p) { return p.custom; });
    html += '<h3 class="psec">Добавленные вручную</h3>' + (custom.length ? custom.map(function (p) {
      var del = A.dp[p.id];
      return '<div class="qrow"' + (del ? ' style="opacity:.5"' : "") + "><span><b>" + esc(p.name) + "</b> · " + rub(p.price) + " · " + p.variants.length + " " + vlab(p).one + ".</span>" +
        '<button data-dp="' + esc(p.id) + '">' + (del ? "Вернуть" : "Удалить") + "</button></div>";
    }).join("") : '<p class="muted small">Пока нет.</p>');
    // все товары: фото и новые вкусы
    var q = A.pq.trim().toLowerCase();
    var list = S.products.map(function (p, i) { return [p, i]; }).filter(function (x) { return !x[0].hidden && (!q || x[0].name.toLowerCase().indexOf(q) >= 0); });
    html += '<h3 class="psec">Все позиции</h3><p class="muted small">«📷 Фото» — панель закроется, бот попросит прислать фото в чат и сам поставит его в витрину. ' +
      "«+ Вкус» или «+ Цвет» — новый вариант товара. «🚚» — стоимость доставки. «🗑» — удалить позицию из витрины. Всё уходит по кнопке «Сохранить».</p>" +
      '<input class="pq" id="pq" type="search" placeholder="Найти товар" value="' + esc(A.pq) + '">' +
      list.map(function (x) {
        var p = x[0], i = x[1];
        var adds = A.nv.filter(function (r) { return r[0] === i; }), vl = vlab(p);
        var fee = A.dl[p.id] != null ? A.dl[p.id] : (p.dl || 0);
        var del = !!A.dp[p.id], pe = A.pr[p.id], price = pe ? pe[0] : p.price;
        var h = '<div class="prow' + (del ? " is-del" : "") + '"><img src="' + esc(p.image || "logo.jpg") + '" alt="" loading="lazy"><div class="prow__t"><b>' + esc(p.name) + "</b><small>" +
          rub(price) + (pe ? " ✎" : "") + " · " + p.variants.length + " " + vl.one + "." + (adds.length ? " · +" + adds.map(function (r) { return esc(r[1]); }).join(", ") : "") +
          " · 🚚 " + (fee ? rub(fee) : "бесплатно") + (A.dl[p.id] != null ? " ✎" : "") + "</small></div>" +
          '<div class="prow__b">' + (del ? '<span class="prow__note">Будет удалена после «Сохранить»</span><button data-dp="' + esc(p.id) + '">Вернуть</button>' :
          '<button data-ph="' + esc(p.id) + '">📷 Фото</button><button data-nvo="' + i + '">+ ' + vl.one.charAt(0).toUpperCase() + vl.one.slice(1) + "</button>" +
          '<button data-pro="' + i + '" aria-label="Цена">₽</button><button data-dlo="' + i + '" aria-label="Доставка">🚚</button>' +
          '<button class="is-danger" data-dp="' + esc(p.id) + '" aria-label="Удалить позицию">🗑</button>') + "</div></div>";
        if (A.nvOpen === i) {
          h += '<form class="nvform" data-nvf="' + i + '" autocomplete="off"><input name="n" maxlength="40" placeholder="Новый ' + vl.one + '" required>' +
            '<input name="q" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="шт"><button class="pbtn" type="submit">Добавить</button></form>';
        }
        if (A.prOpen === i) {
          var cur = pe || [p.price, p.pack ? p.pack.price : 0, p.tiers ? p.tiers.map(function (t) { return t[1]; }) : 0];
          h += '<form class="prform" data-prf="' + esc(p.id) + '" autocomplete="off"><label>Цена за штуку, ₽<input name="p" inputmode="numeric" pattern="[0-9]*" maxlength="7" value="' + cur[0] + '" required></label>' +
            (p.pack ? '<label>Цена пачки (' + p.pack.qty + " шт), ₽" + '<input name="pk" inputmode="numeric" pattern="[0-9]*" maxlength="7" value="' + (cur[1] || p.pack.price) + '"></label>' : "") +
            (p.tiers ? p.tiers.map(function (t, k) {
              return "<label>За штуку от " + t[0] + ' шт, ₽<input name="t' + k + '" inputmode="numeric" pattern="[0-9]*" maxlength="7" value="' + ((cur[2] && cur[2][k]) || t[1]) + '"></label>';
            }).join("") : "") +
            '<div class="prform__btns"><button class="pbtn" type="submit">Готово</button>' + (pe ? '<button class="pbtn pbtn--ghost" type="button" data-prx="' + esc(p.id) + '">Не менять</button>' : "") + "</div></form>";
        }
        if (A.dlOpen === i) {
          h += '<form class="nvform" data-dlf="' + esc(p.id) + '" autocomplete="off"><input name="f" inputmode="numeric" pattern="[0-9]*" maxlength="4" value="' + (fee || "") +
            '" placeholder="Доставка, ₽ (0 — бесплатно)"><button class="pbtn" type="submit">Готово</button></form>';
        }
        return h;
      }).join("");
    var gone = S.products.filter(function (p) { return p.hidden; });
    if (gone.length) {
      html += '<h3 class="psec">Удалённые из витрины</h3><p class="muted small">Их не видно покупателям. Остатки сохранены — можно вернуть.</p>' + gone.map(function (p) {
        var back = !!A.up[p.id];
        return '<div class="qrow"' + (back ? "" : ' style="opacity:.6"') + "><span><b>" + esc(p.name) + "</b>" + (back ? " · вернётся после «Сохранить»" : "") + "</span>" +
          '<button data-up="' + esc(p.id) + '">' + (back ? "Не возвращать" : "Вернуть") + "</button></div>";
      }).join("");
    }
    return html;
  }
  function addProductFromForm() {
    var name = $("npName").value.trim(), price = parseInt($("npPrice").value, 10);
    var vars = $("npVars").value.split(/\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    var qty = Math.max(0, parseInt($("npQty").value, 10) || 0);
    var err = !name ? "Напиши название" : !(price > 0) ? "Укажи цену" : "";
    if (err) { $("npErr").textContent = err; U.haptic("notify", "error"); return; }
    if (!vars.length) vars = ["Стандарт"];
    vars = vars.slice(0, 40).map(function (v) { return v.slice(0, 40); });
    var fee = Math.max(0, Math.min(5000, parseInt($("npDl").value, 10) || 0));
    A.np.push([$("npCat").value, name.slice(0, 40), price, vars, qty, $("npSpec").value.trim().slice(0, 80), fee]);
    U.haptic("notify", "success");
    adminRender();
    window.JToast("Добавлено в список — нажми «Сохранить»");
  }

  function adminCouriers() {
    var crs = D.cr || [];
    var html = '<form class="pform" id="ncForm" autocomplete="off"><label>Новый курьер — имя<input id="ncName" maxlength="24" placeholder="Например, Артём"></label>' +
      '<button class="pbtn" type="submit">Создать ссылку-приглашение</button>' +
      '<p class="muted small" style="margin:0">После «Сохранить» бот пришлёт тебе ссылку. Перешли её курьеру: он нажмёт и сразу получит свой кабинет, без пароля.</p></form>';
    if (A.nc.length) html += A.nc.map(function (n, i) {
      return '<div class="qrow"><span>🔗 Ссылка для <b>' + esc(n) + "</b></span><button data-ncx=\"" + i + '">Убрать</button></div>';
    }).join("");
    html += '<p class="muted small">Ставка: ' + rub((D.rate || [100, 600])[1]) + " за выход + " + rub((D.rate || [100, 600])[0]) + " с каждой проданной штуки.</p>";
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


  /* ── вкладка «Маршрут» (route.js) ── */
  function routePoints(rows, withCourier) {
    return (rows || []).filter(function (r) { return r[1] !== "done" && r[1] !== "canceled"; }).map(function (r) {
      return { oid: r[0], addr: r[5], phone: r[6], name: r[7], sum: r[3], n: r[4], items: itemsText(r), pay: payTag(r[10], r[11]),
        geo: Array.isArray(r[13]) ? r[13] : null, user: r[14] || "", cname: withCourier && r[2] ? courierNameA(r[2]) : "" };
    });
  }
  /* ── очередь клиентов: порядок считает бот, он же рассылает номера ── */
  function told(r) {   // r = [№ заказа, место, что клиент знает, второй заказ того же клиента]
    if (r[3]) return ["", "вместе с другим его заказом"];
    if (r[2] === -1) return ["cancel", "⚠️ не дошло, лучше позвонить"];
    if (!r[2]) return ["", "ещё не сообщали"];
    return r[2] === r[1] ? ["done", "🔔 сообщили"] : ["go", "🔔 знает прошлый номер: " + r[2]];
  }
  function queueBadge(id) {
    var r = (D.q || []).filter(function (x) { return x[0] === id; })[0];
    if (!r) return "";
    var t = told(r);
    return '<div class="oq"><b>' + (r[1] === 1 ? "Следующий в очереди" : r[1] + "-й в очереди") + '</b><span class="pill' + (t[0] ? " pill--" + t[0] : "") + '">' + t[1] + "</span></div>";
  }
  function adminQueue() {
    var qs = D.qs || [], byId = {}, free = 0;
    (D.o || []).forEach(function (r) { byId[r[0]] = r; if (r[1] === "new") free++; });
    var html = '<div class="aqtop"><p class="muted small">Порядок — как в маршруте курьера. Эти же номера бот пишет клиентам после каждой доставки.</p>' +
      (D.ap ? '<button class="rt__chg" id="aqRef">Обновить</button>' : "") + "</div>";
    if (!qs.length) html += '<p class="empty">Очереди пока нет: у курьеров нет взятых заказов.</p>';
    html += qs.map(function (c) {
      var cr = (D.cr || []).filter(function (x) { return x[0] === c[0]; })[0], one = c[2].filter(function (r) { return !r[3]; });
      var bad = one.filter(function (r) { return r[2] === -1; }).length, none = one.filter(function (r) { return !r[2]; }).length;
      return '<h3 class="psec">' + esc(cr ? cr[1] : "Курьер") + " · " + c[1] + '</h3><p class="muted small aqsum">Сообщили: ' + (one.length - bad - none) +
        " · ещё не сообщали: " + none + (bad ? ' · <b class="aqbad">не дошло: ' + bad + "</b>" : "") + "</p>" +
        c[2].slice().sort(function (a, b) { return a[1] - b[1]; }).map(function (r) {
          var o = byId[r[0]], t = told(r);
          return '<article class="rt__stop' + (r[1] === 1 ? " is-near" : "") + '"><div class="rt__num">' + r[1] + '</div><div class="rt__body">' +
            (o ? '<div class="rt__addr">' + esc(o[5] || "Адрес не указан") + '</div><div class="rt__who">👤 ' + esc(o[7]) + " " + telLink(o[6]) + "</div>" : "") +
            '<div class="aqmeta"><span class="muted">№' + r[0] + (o ? " · " + o[4] + " шт · " + rub(o[3]) : " · подробности в соседней кнопке внизу чата") +
            '</span><span class="pill' + (t[0] ? " pill--" + t[0] : "") + '">' + t[1] + "</span></div></div></article>";
        }).join("") + (c[1] > c[2].length ? '<p class="muted small">Показаны первые ' + c[2].length + " из " + c[1] + ".</p>" : "");
    }).join("");
    if (free) html += '<p class="muted small aqfree">Ещё без курьера: ' + free + ". В очередь они попадут, когда их возьмут.</p>";
    return html;
  }
  function queueRefresh(btn) {
    var ap = D.ap;
    if (adminChanges()) { window.JToast("Сначала сохрани изменения"); return; }
    btn.textContent = "Обновляю…";
    fetch(ap[0] + "/api/get", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ u: ap[1], e: ap[2], s: ap[3], m: "a" }) })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (r) {
        if (!r || !r.d) throw 0;
        ["o", "oc", "qs", "cr", "st", "ap", "bo", "bn", "bnc", "cl"].forEach(function (k) { D[k] = r.d[k]; });
        delete D.ch; delete D.pg; freshAt = new Date();
        if (A.tab === "queue" && !adminChanges()) { var y = window.scrollY; adminRender(); window.scrollTo(0, y); }
      }).catch(function () { btn.textContent = "Обновить"; window.JToast("Нет связи с сервером. Нажми «🔄 Обновить панель» в чате"); });
  }
  /* курьер переставил точки или сменил режим — бот сразу знает новый порядок, окно не закрывается */
  var rtTimer = null, rtSent = "";
  function syncRoute(ids) {
    var ap = D && D.ap;
    if (!ap || !D.q || D.ch || !ids.length || !window.fetch) return;
    clearTimeout(rtTimer);
    rtTimer = setTimeout(function () {
      var key = ids.join();
      if (busy || key === rtSent) return;
      rtSent = key;
      fetch(ap[0] + "/api/cur", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ u: ap[1], e: ap[2], s: ap[3], d: { rt: ids.slice(0, 200) } }) })
        .then(function (r) { return r.ok ? r.json() : null; }).then(function (r) {
          if (!r || !r.q || busy) return;
          D.q = r.q;
          if (K.view === "list") { var y = window.scrollY; kRender(); window.scrollTo(0, y); }
        }).catch(function () { rtSent = ""; });
    }, 1200);
  }

  function mountRoute(role, rows) {
    var el = $("rtRoot");
    if (el && window.JRoute) window.JRoute.mount(el, routeCfg(role, rows));
  }
  function routeCfg(role, rows) {
    var isA = role === "a";
    return {
      onOrder: isA ? null : syncRoute,
      busy: function () { return busy; },
      onDone: isA ? null : function (oid) { delete K.go[oid]; delete K.rl[oid]; delete K.cx[oid]; K.dn[oid] = 1; kSave(); },
      role: role, U: U, tg: inTg ? tg : null,
      start: { addr: "2-я Тесьминская улица, 74", geo: [55.18694, 59.70722] }, // центр улицы; точный дом уточнится по карте
      points: routePoints(rows, isA),
      isCanceled: function (oid) { return isA ? A.os[oid] === "canceled" : !!K.rl[oid]; },
      onCancel: function (oid) { if (isA) { A.os[oid] = "canceled"; adminSync(); } else { delete K.go[oid]; delete K.dn[oid]; K.rl[oid] = 1; kSync(); } },
      onEditAddr: function (oid, addr, geo) { (isA ? A : K).ea[oid] = [oid, addr, geo || 0]; isA ? adminSync() : kSync(); },
      notify: function (oid, mins) { if (isA) { A.nt = [[oid, mins]]; adminSave(); } else { K.nt = [[oid, mins]]; kSave(); } }
    };
  }

  function adminKeys() {
    var keys = D.gk || [], gs = D.gs || 30000;
    var html = '<div class="gkbox"><div class="gkbox__art" aria-hidden="true">ЧБ</div><div><b>Тема «Гетто ЧБ»</b>' +
      '<p class="muted small">Чёрно-белая уличная тема витрины. Открывается покупателю сама, когда его доставленные заказы наберут ' + rub(gs) +
      ". Раньше — по ключу. Админам открыта всегда.</p></div></div>";
    html += '<div class="pform"><label>Сколько ключей создать</label><div class="gkcount">' + [1, 3, 5, 10].map(function (n) {
      return '<button data-gk="' + n + '" aria-pressed="' + (A.gk === n) + '">' + n + "</button>";
    }).join("") + "</div>" +
      (A.gk ? '<p class="small">Создастся ключей: <b>' + A.gk + '</b>. Нажми «Сохранить» — бот пришлёт их в чат.</p>' : '<p class="muted small">Ключ одноразовый: покупатель отправляет его боту или вводит в 👤 Профиле.</p>') + "</div>";
    html += '<h3 class="psec">Выданные ключи</h3>' + (keys.length ? keys.map(function (k) {
      return '<div class="gkrow"><code>' + esc(k[0]) + "</code>" + (k[1] ? '<span class="pill pill--done">' + esc(k[1]) + "</span>" : '<span class="pill pill--taken">свободен</span>') + "</div>";
    }).join("") : '<p class="empty">Ключей пока нет.</p>');
    return html;
  }
  var MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  function adminTop() {
    var pz = A.pz || pzOrig(), top = D.top || [], medals = ["🥇", "🥈", "🥉"];
    var m = (D.tm || new Date().getMonth() + 1) - 1;
    var html = '<p class="muted small">Призы видят все покупатели — над ником в «Топе месяца». 1-го числа бот разошлёт всем итоги: кто какое место занял ' +
      "и какие призы. Тебе придёт список победителей с контактами.</p>";
    html += '<div class="pform">' + [0, 1, 2].map(function (i) {
      return "<label>" + medals[i] + " Приз за " + (i + 1) + ' место<input data-pz="' + i + '" maxlength="60" value="' + esc(pz[i]) +
        '" placeholder="' + ["Например, жижа на выбор", "Например, скидка 500 ₽", "Например, одноразка"][i] + '"></label>';
    }).join("") + '<p class="muted small">Оставь поле пустым, если приза за это место нет.</p></div>';
    html += '<h3 class="psec">Сейчас в топе · ' + MONTHS[m] + (D.tf ? ", с " + esc(D.tf) : "") + "</h3>" +
      '<div class="' + (A.tr ? "is-reset" : "") + '">' + (top.length ? top.map(function (r, i) {
      return '<div class="hrow"><span>' + (i < 3 ? medals[i] : i + 1 + ".") + " " + esc(r[0]) + "</span><span></span><b class=\"chrome\">" + rub(r[1]) + "</b></div>";
    }).join("") : '<p class="empty">Пока пусто — доставленных заказов ещё нет.</p>') + "</div>";
    html += '<div class="ocard__btns topreset"><button class="is-danger" data-tr="1" aria-pressed="' + !!A.tr + '">' +
      (A.tr ? "✓ Топ будет обнулён" : "🗑 Обнулить топ") + "</button></div>" +
      '<p class="muted small">' + (A.tr ? "Нажми «Сохранить» — топ начнётся с нуля с этой минуты. Нажми ещё раз, чтобы передумать." :
        "Топ начнётся с нуля: все места и суммы в нём сбросятся. Покупки в профилях покупателей и тема «Гетто ЧБ» не пропадут. 1-го числа топ и так начинается заново.") + "</p>";
    return html;
  }
  /* рассылка всем покупателям: текст уходит боту, бот показывает предпросмотр и ждёт подтверждения */
  function adminBroadcast() {
    var n = D.uc != null ? D.uc : null;
    return '<p class="muted small">Сообщение придёт в бота всем' + (n != null ? " — <b>" + n + "</b> чел." : "") +
      " Сначала бот пришлёт тебе предпросмотр: там можно добавить фото, отправить всем или отменить. Без подтверждения никто ничего не получит.</p>" +
      '<div class="pform"><label>Текст рассылки<textarea id="bcText" maxlength="3500" rows="7" placeholder="Например: Завезли новые жижи 🔥 Заказывай в витрине — доставка сегодня">' + esc(A.bc) + "</textarea></label>" +
      '<p class="muted small" id="bcLen">' + A.bc.length + " / 3500</p>" +
      '<button class="pbtn" id="bcSend" type="button">Показать предпросмотр в боте</button></div>';
  }
  function bcSend() {
    var t = (A.bc || "").trim();
    if (t.length < 2) { window.JToast("Напиши текст рассылки"); return; }
    if (adminChanges()) { window.JToast("Сначала сохрани другие изменения — потом рассылка"); U.haptic("notify", "error"); return; }
    send({ a: "adm", cv: S.catalogVersion, bc: t }, "Бот пришлёт предпросмотр");
  }
  function adminRoute() { return '<div id="rtRoot" class="rt"></div>'; }
  function adminRender() {
    var n = (D.o || []).length;
    root.innerHTML = '<div class="phead"><div><h1>' + (D.lt ? "Заказы" : "Админка") + "</h1>" + '<p class="muted small">Данные на ' + stamp() + ". Обновить — кнопка «🔄 Обновить панель» в чате.</p></div></div>" +
      oldBot() + chunkNote() + (D.ng ? '<p class="warn">Товары и наличие — в отдельной кнопке внизу чата. Нет её — нажми там «🔄 Обновить панель».</p>' : "") + tabs(D.lt ? [["orders", "Заказы · " + n], ["route", "Маршрут · " + n]] : [["orders", "Заказы" + (D.oc ? " · " + D.oc : "")], ["route", "Маршрут"], ["queue", "Очередь"], ["pick", "Сборка"], ["stock", "Наличие"], ["products", "Товары"], ["couriers", "Курьеры"], ["ban", "🚫 Блокировка"], ["top", "🏆 Топ"], ["bc", "📣 Рассылка"], ["keys", "🔑 Ключи"], ["stats", "Итоги"]].filter(function (t) {
        return !(t[0] === "queue" && !D.qs) && !(t[0] === "ban" && !D.bn) && !(D.ng && /^(pick|stock|products)$/.test(t[0]));   // товары в эту кнопку не влезли
      }), A.tab) +
      '<div class="pbody" id="pbody">' + ({ orders: adminOrders, route: adminRoute, queue: adminQueue, pick: adminPick, stock: adminStock, products: adminProducts, couriers: adminCouriers, ban: adminBans, top: adminTop, bc: adminBroadcast, keys: adminKeys, stats: adminStats }[A.tab])() + "</div>";
    adminSync();
    if (A.tab === "route") mountRoute("a", D.o);
    var at = root.querySelector('.ptabs [aria-selected="true"]');
    if (at && at.scrollIntoView) try { at.scrollIntoView({ block: "nearest", inline: "center" }); } catch (x) {}
    var q = $("stQ");
    if (q && A.focusQ) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); A.focusQ = false; }
  }
  function setStock(key, val) {
    var a = key.split("."), pi = +a[0], vi = +a[1];
    if (val === origVal(pi, vi)) delete A.st[key]; else A.st[key] = val;
  }
  function adminBind() {
    root.addEventListener("submit", function (e) {
      e.preventDefault();
      if (e.target.id === "npForm") addProductFromForm();
      if (e.target.dataset && e.target.dataset.nvf != null) {
        var pi = +e.target.dataset.nvf, nm = e.target.n.value.trim().slice(0, 40), qn = Math.max(0, parseInt(e.target.q.value, 10) || 0);
        if (!nm) { U.haptic("notify", "error"); return; }
        var exists = S.products[pi].variants.some(function (v) { return v.name.toLowerCase() === nm.toLowerCase(); }) ||
          A.nv.some(function (r) { return r[0] === pi && r[1].toLowerCase() === nm.toLowerCase(); });
        var one = vlab(S.products[pi]).one;
        if (exists) { window.JToast("Такой " + one + " уже есть"); return; }
        A.nv.push([pi, nm, qn]); A.nvOpen = null; U.haptic("notify", "success"); adminRender();
        window.JToast(one.charAt(0).toUpperCase() + one.slice(1) + " добавлен в список — нажми «Сохранить»");
      }
      if (e.target.dataset && e.target.dataset.prf != null) {
        var ppid = e.target.dataset.prf, pp = S.byId[ppid], f = e.target;
        var nv = parseInt(f.p.value, 10);
        if (!(nv > 0)) { window.JToast("Впиши цену больше нуля"); return; }
        var row = [nv, 0, 0];
        if (pp.pack && f.pk) row[1] = parseInt(f.pk.value, 10) || pp.pack.price;
        if (pp.tiers) row[2] = pp.tiers.map(function (t, k) { return parseInt(f["t" + k].value, 10) || t[1]; });
        var same = nv === pp.price && (!pp.pack || row[1] === pp.pack.price) &&
          (!pp.tiers || pp.tiers.every(function (t, k) { return row[2][k] === t[1]; }));
        if (same) delete A.pr[ppid]; else A.pr[ppid] = row;
        A.prOpen = null; U.haptic("notify", "success"); adminRender();
        window.JToast(same ? "Цена без изменений" : "Новая цена " + rub(nv) + " — нажми «Сохранить»");
      }
      if (e.target.dataset && e.target.dataset.dlf != null) {
        var pid = e.target.dataset.dlf, pr0 = S.byId[pid];
        var fv = Math.max(0, Math.min(5000, parseInt(e.target.f.value, 10) || 0));
        if (pr0 && fv === (pr0.dl || 0)) delete A.dl[pid]; else A.dl[pid] = fv;
        A.dlOpen = null; U.haptic("notify", "success"); adminRender();
        window.JToast(fv ? "Доставка " + rub(fv) + " — нажми «Сохранить»" : "Доставка бесплатно — нажми «Сохранить»");
      }
      if (e.target.id === "ncForm") {
        var n = $("ncName").value.trim();
        if (!n) { U.haptic("notify", "error"); $("ncName").focus(); return; }
        A.nc.push(n.slice(0, 24)); U.haptic("notify", "success"); adminRender();
      }
    });
    root.addEventListener("click", function (e) {
      if (openLink(e)) return;
      var phb = e.target.closest("[data-ph]");
      if (phb) { A.ph = phb.dataset.ph; adminSave(); return; }
      var bnb = e.target.closest("[data-ban]");
      if (bnb) { banTap(bnb); return; }
      var pro = e.target.closest("[data-pro]");
      if (pro) { var pri = +pro.dataset.pro; A.prOpen = A.prOpen === pri ? null : pri; A.dlOpen = null; A.nvOpen = null; adminRender(); var pin = root.querySelector("[data-prf] input"); if (pin) { pin.focus(); pin.select(); } return; }
      var prx = e.target.closest("[data-prx]");
      if (prx) { delete A.pr[prx.dataset.prx]; A.prOpen = null; adminRender(); return; }
      if (e.target.closest("#bcSend")) { bcSend(); return; }
      var dlo = e.target.closest("[data-dlo]");
      if (dlo) { var di = +dlo.dataset.dlo; A.dlOpen = A.dlOpen === di ? null : di; A.nvOpen = null; adminRender(); var fi = root.querySelector("[data-dlf] input"); if (fi) fi.focus(); return; }
      var pgb = e.target.closest("[data-pg]");
      if (pgb) { pageTo(+pgb.dataset.pg); return; }
      var nvo = e.target.closest("[data-nvo]");
      if (nvo) { var ii = +nvo.dataset.nvo; A.nvOpen = A.nvOpen === ii ? null : ii; adminRender(); var f = root.querySelector('[data-nvf="' + ii + '"] input'); if (f) f.focus(); return; }
      if (e.target.closest("[data-tr]")) { A.tr = A.tr ? 0 : 1; U.haptic("impact", A.tr ? "heavy" : "light"); adminRender(); return; }
      var ocx = e.target.closest("[data-ocx]");
      if (ocx) {
        var oid = ocx.dataset.ocx, r0 = (D.o || []).filter(function (x) { return x[0] === +oid; })[0];
        if (A.os[oid] === "canceled") delete A.os[oid]; else A.os[oid] = "canceled";
        if (r0 && A.os[oid] === r0[1]) delete A.os[oid];
        U.haptic("impact", "light"); adminRender(); return;
      }
      var gkb = e.target.closest("[data-gk]");
      if (gkb) { var n = +gkb.dataset.gk; A.gk = A.gk === n ? 0 : n; U.haptic("select"); adminRender(); return; }
      var npx = e.target.closest("[data-npx]");
      if (npx) { A.np.splice(+npx.dataset.npx, 1); adminRender(); return; }
      var ncx = e.target.closest("[data-ncx]");
      if (ncx) { A.nc.splice(+ncx.dataset.ncx, 1); adminRender(); return; }
      var upb = e.target.closest("[data-up]");
      if (upb) { var upid = upb.dataset.up; if (A.up[upid]) delete A.up[upid]; else A.up[upid] = 1; U.haptic("select"); adminRender(); return; }
      var dpb = e.target.closest("[data-dp]");
      if (dpb) { var pid = dpb.dataset.dp; if (A.dp[pid]) delete A.dp[pid]; else A.dp[pid] = 1; U.haptic("select"); adminRender(); return; }
      var t = e.target.closest("[data-tab]");
      if (t) { A.tab = t.dataset.tab; U.haptic("select"); adminRender(); window.scrollTo(0, 0); return; }
      if (e.target.id === "aqRef") { queueRefresh(e.target); return; }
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
      if (s.id === "npCat") {
        var cl = catLab(s.value), many = cl.many;
        $("npVarsL").textContent = many + " — каждый с новой строки";
        $("npQtyL").textContent = "Штук каждого " + (cl.one === "цвет" ? "цвета" : cl.one === "вкус" ? "вкуса" : "варианта");
        $("npVars").placeholder = CAT_PH[s.value] || "Клубника банан\nВишня кола\nМята";
        return;
      }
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
      if (e.target.id === "bcText") { A.bc = e.target.value; var bl = $("bcLen"); if (bl) bl.textContent = A.bc.length + " / 3500"; }
      if (e.target.dataset && e.target.dataset.pz != null) {
        if (!A.pz) A.pz = pzOrig();
        A.pz[+e.target.dataset.pz] = e.target.value; adminSync();
      }
      if (e.target.id === "pq") {
        A.pq = e.target.value; adminRender();
        var pq = $("pq"); if (pq) { pq.focus(); pq.setSelectionRange(pq.value.length, pq.value.length); }
      }
    });
  }

  /* ══════════════════════ КУРЬЕР ══════════════════════ */
  var K = { view: "list", per: "d", sh: null, tk: {}, go: {}, dn: {}, rl: {}, cx: {}, ea: {}, nt: [] };

  function kChanges() { return (K.sh !== null ? 1 : 0) + Object.keys(K.tk).length + Object.keys(K.go).length + Object.keys(K.dn).length + Object.keys(K.rl).length + Object.keys(K.cx).length + Object.keys(K.ea).length; }
  function kSync() {
    var n = kChanges();
    setCta(n ? "Отправить · " + n : "", kSave);
  }
  function kSave() {
    var o = { a: "cur" };
    if (K.sh !== null) o.sh = K.sh;
    ["tk", "go", "dn", "rl", "cx"].forEach(function (k) { var ids = Object.keys(K[k]).map(Number); if (ids.length) o[k] = ids; });
    var ea = Object.keys(K.ea).map(function (k) { return K.ea[k]; });
    if (ea.length) o.ea = ea;
    if (K.nt.length) o.nt = K.nt;
    // доставил — старт маршрута переезжает к курьеру, порядок точек остаётся
    if (o.dn && window.JRoute) try { window.JRoute.delivered(routeCfg("k", D.my), o.dn); } catch (e) {}
    // порядок маршрута — для очереди клиентов; в кнопке с частью заказов он неполный, тогда не шлём
    var left = (D.my || []).filter(function (r) { return !K.dn[r[0]] && !K.rl[r[0]] && !K.cx[r[0]]; });   // каким маршрут станет после отметок
    if (!D.ch && window.JRoute && left.length) try { o.rt = window.JRoute.order(routeCfg("k", left)).slice(0, 200); } catch (e) {}
    send(o, K.nt.length ? "Клиент предупреждён" : "Отправлено");
  }
  function kRender() {
    var rate = D.rate || [100, 600], me = D.me || {}, e = D.e || {};
    var onShift = K.sh !== null ? K.sh === 1 : !!me.on;
    var row = e[K.per] || [0, 0, 0, 0];
    var earnedSum = row[0] * rate[1] + row[1] * rate[0];
    var P = [["d", "Сегодня"], ["w", "Неделя"], ["m", "Месяц"], ["a", "Всё время"]];
    var html = '<div class="phead"><div><h1>Кабинет курьера</h1><p class="muted small">' + esc(me.n || "") + " · данные на " + stamp() + "</p></div></div>" + oldBot() + chunkNote();
    var myN = (D.my || []).filter(function (r) { return r[1] !== "done" && r[1] !== "canceled"; }).length;
    html += tabs([["list", "Заказы и заработок"], ["route", "Маршрут" + (myN ? " · " + myN : "")]], K.view);
    if (K.view === "route") {
      root.innerHTML = html + '<div id="rtRoot" class="rt"></div>';
      kSync();
      mountRoute("k", D.my);
      return;
    }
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
      var act = K.dn[id] ? "dn" : K.go[id] ? "go" : K.rl[id] ? "rl" : K.cx[id] ? "cx" : "";
      return '<article class="ocard' + (act ? " is-changed" : "") + '"><div class="ocard__top"><b>№' + id + '</b><span class="muted">' + esc(r[8]) +
        '</span><span class="pill pill--' + STATUS_CLS[st] + '">' + STATUS[st] + "</span></div>" + queueBadge(id) +
        '<div class="ocard__addr">📍 ' + esc(r[5]) + gis(r[5]) + "</div>" +
        '<div class="ocard__who">👤 ' + esc(r[7]) + " " + telLink(r[6]) + "</div>" +
        '<div class="ocard__items">' + esc(itemsText(r)) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[3]) + '</b><span class="muted">' + payTag(r[10], r[11]) + " · тебе +" + rub(bonus) + "</span></div>" +
        '<div class="ocard__btns">' +
        (st === "taken" ? '<button data-k="go" data-id="' + id + '" aria-pressed="' + (act === "go") + '">🚗 Выехал</button>' : "") +
        '<button data-k="dn" data-id="' + id + '" aria-pressed="' + (act === "dn") + '">✅ Доставлен</button>' +
        '<button data-k="rl" data-id="' + id + '" aria-pressed="' + (act === "rl") + '">↩️ Отказаться</button>' +
        '<button class="is-danger" data-k="cx" data-id="' + id + '" aria-pressed="' + (act === "cx") + '">❌ Отменить заказ</button></div>' +
        (act === "rl" ? '<p class="ocard__hint muted small">Заказ вернётся в общий список — его возьмёт другой курьер.</p>' :
          act === "cx" ? '<p class="ocard__hint muted small">Клиент отказался — заказ закроется, товар вернётся в наличие, админ получит уведомление.</p>' : "") + "</article>";
    }).join("") : '<p class="empty">Сейчас у тебя нет заказов.</p>');

    var av = D.av || [];
    if (!(D.ch && D.ch[0] > 0)) html += '<h3 class="psec">Свободные заказы</h3>' + pager(D.pg, "свободные заказы") + (av.length ? av.map(function (r) {
      var id = r[0], taken = !!K.tk[id] && !K.cx[id];
      return '<article class="ocard' + (taken ? " is-changed" : "") + '"><div class="ocard__top"><b>№' + id + '</b><span class="muted">' + esc(r[4]) + "</span></div>" +
        '<div class="ocard__addr">📍 ' + esc(r[3]) + gis(r[3]) + "</div>" +
        '<div class="ocard__items">' + esc(r[5]) + "</div>" +
        '<div class="ocard__sum"><b class="chrome">' + rub(r[1]) + '</b><span class="muted">' + r[2] + " шт · тебе +" + rub(r[2] * rate[0]) + "</span></div>" +
        '<div class="ocard__btns"><button data-k="tk" data-id="' + id + '" aria-pressed="' + taken + '">' + (taken ? "✓ Возьму" : "🛵 Взять заказ") + "</button>" +
        '<button class="is-danger" data-k="cx" data-id="' + id + '" aria-pressed="' + !!K.cx[id] + '">' + (K.cx[id] ? "✓ Будет отменён" : "❌ Отменить") + "</button></div>" +
        (K.cx[id] ? '<p class="ocard__hint muted small">Клиент отказался — заказ закроется, товар вернётся в наличие, админ получит уведомление.</p>' : "") + "</article>";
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
      if (openLink(e)) return;
      if (busy) { e.preventDefault(); return; }
      var tv = e.target.closest("[data-tab]");
      if (tv) { K.view = tv.dataset.tab; U.haptic("select"); kRender(); window.scrollTo(0, 0); return; }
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
        if (k === "tk") { if (K.tk[id]) delete K.tk[id]; else { K.tk[id] = 1; delete K.cx[id]; } }
        else if (k === "cx" && !(D.my || []).some(function (r) { return r[0] === +id; })) { if (K.cx[id]) delete K.cx[id]; else { K.cx[id] = 1; delete K.tk[id]; } }
        else {
          var was = K[k][id];
          delete K.go[id]; delete K.dn[id]; delete K.rl[id]; delete K.cx[id];
          if (!was) K[k][id] = 1;
        }
        U.haptic("select"); kRender();
      }
    });
  }

  function start(mode, state, tgObj, inTgFlag) {
    S = state; tg = tgObj; inTg = inTgFlag; U = window.JUtil; D = S.D;
    if (D && D.fr) freshAt = new Date(D.fr);
    root = $("panel");
    root.hidden = false;
    if (tg && tg.MainButton) tg.MainButton.onClick(function () { if (ctaAction) ctaAction(); });
    $("cta").addEventListener("click", function () { if (ctaAction) ctaAction(); });
    if (inTg && tg.BackButton) tg.BackButton.hide();
    if (!D || D.r !== mode) return noData(mode === "a" ? "Админка" : "Кабинет курьера");
    if (mode === "a") { adminBind(); adminRender(); }
    else {
      kBind(); kRender();
      if ((D.my || []).length && window.JRoute) try { syncRoute(window.JRoute.order(routeCfg("k", D.my))); } catch (e) {}
    }
  }

  window.JPanels = { start: start };
})();
