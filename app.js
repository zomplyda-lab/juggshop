/* JUGG SHOP — Telegram Mini App. Без сборщиков и библиотек. */
(function () {
  "use strict";

  var tg = window.Telegram && window.Telegram.WebApp;
  var inTg = !!(tg && tg.platform && tg.platform !== "unknown");
  var $ = function (id) { return document.getElementById(id); };

  var S = {
    cats: [], products: [], byId: {},
    cat: "all", q: "",
    cart: [],                 // [{pid, vi, qty}]
    off: {}, stock: {},       // из URL: что скрыто и реальные остатки
    cur: null, curVi: null, curQty: 1,
    method: "pickup",
    pay: "cash", change: 0,  // 0 — без сдачи
    view: "shop",
  };

  /* ───── Telegram ───── */
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (tg.isVersionAtLeast && tg.isVersionAtLeast("6.1")) {
        tg.setHeaderColor("#000000");
        tg.setBackgroundColor("#000000");
      }
      if (tg.isVersionAtLeast && tg.isVersionAtLeast("7.7") && tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      if (tg.isVersionAtLeast && tg.isVersionAtLeast("8.0") && tg.setBottomBarColor) tg.setBottomBarColor("#000000");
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

  /* ───── хранилище корзины ───── */
  var useCloud = inTg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast("6.9");
  function storeGet(key, cb) {
    if (useCloud) {
      try { tg.CloudStorage.getItem(key, function (err, v) { cb(err ? null : v); }); return; } catch (e) {}
    }
    try { cb(localStorage.getItem(key)); } catch (e) { cb(null); }
  }
  function storeSet(key, val) {
    if (useCloud) { try { tg.CloudStorage.setItem(key, val); } catch (e) {} }
    try { localStorage.setItem(key, val); } catch (e) {}
  }
  function saveCart() { storeSet("jugg_cart", JSON.stringify(S.cart)); }

  /* ───── наличие из ссылки бота: ?off=pid.vi,..&st=pid.vi.n,.. ───── */
  (function parseUrl() {
    var p = new URLSearchParams(location.search);
    (p.get("off") || "").split(",").forEach(function (k) { if (k) S.off[k] = true; });
    (p.get("st") || "").split(",").forEach(function (k) {
      var a = k.split(".");
      if (a.length === 3) S.stock[a[0] + "." + a[1]] = parseInt(a[2], 10);
    });
  })();

  /* ───── цены ───── */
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
  function stockOf(pid, vi) {
    var k = pid + "." + vi;
    if (k in S.stock) return S.stock[k];
    var v = S.byId[pid].variants[vi];
    return v.stock == null ? null : v.stock;
  }
  function avail(pid, vi) {
    if (S.off[pid + "." + vi]) return false;
    var s = stockOf(pid, vi);
    return s === null || s > 0;
  }
  function availList(p) {
    var out = [];
    for (var i = 0; i < p.variants.length; i++) if (avail(p.id, i)) out.push(i);
    return out;
  }
  function cartLines() {
    return S.cart.filter(function (it) { return S.byId[it.pid] && S.byId[it.pid].variants[it.vi]; })
      .map(function (it) { var p = S.byId[it.pid]; return { it: it, p: p, v: p.variants[it.vi].name, sum: priceFor(p, it.qty) }; });
  }
  function cartTotals() {
    var n = 0, t = 0;
    cartLines().forEach(function (l) { n += l.it.qty; t += l.sum; });
    return { n: n, t: t };
  }
  function tagOf(p) {
    var s = p.specs || [];
    for (var i = 0; i < s.length; i++) {
      var m = s[i].match(/^Затяжек:\s*([\d\s]+)/);
      if (m) return m[1].trim() + " затяжек";
    }
    for (i = 0; i < s.length; i++) {
      var k = s[i].match(/^(Крепость|Мощность):\s*(.+)$/);
      if (k) return k[2];
    }
    return "";
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  /* ───── витрина ───── */
  function renderChips() {
    var html = '<button class="chip" data-cat="all" aria-pressed="' + (S.cat === "all") + '">Всё</button>';
    S.cats.forEach(function (c) {
      var n = S.products.filter(function (p) { return p.cat === c.id && availList(p).length; }).length;
      if (!n) return;
      html += '<button class="chip" data-cat="' + c.id + '" aria-pressed="' + (S.cat === c.id) + '">' +
        esc(c.title) + "<sup>" + n + "</sup></button>";
    });
    $("chips").innerHTML = html;
  }

  function matches(p, q) {
    if (!q) return true;
    var hay = (p.name + " " + p.variants.map(function (v) { return v.name; }).join(" ")).toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
  }

  function card(p) {
    var tag = tagOf(p);
    return '<button class="card" data-pid="' + p.id + '">' +
      '<div class="card__img"><img loading="lazy" src="' + esc(p.image) + '" alt=""></div>' +
      (tag ? '<span class="card__tag">' + esc(tag) + "</span>" : "") +
      '<div class="card__body"><div class="card__name">' + esc(p.name) + "</div>" +
      '<div class="card__meta">' + availList(p).length + " " + plural(availList(p).length, (p.variants_title || "Вкусы")) + "</div>" +
      '<div class="card__price chrome">' + priceLabel(p) + "</div></div></button>";
  }
  function plural(n, title) {
    var forms = {
      "Вкусы": ["вкус", "вкуса", "вкусов"], "Цвета": ["цвет", "цвета", "цветов"],
      "Тип": ["тип", "типа", "типов"], "Сопротивление": ["вариант", "варианта", "вариантов"],
    }[title] || ["вариант", "варианта", "вариантов"];
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return forms[0];
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1];
    return forms[2];
  }

  function renderGrid() {
    var q = S.q.trim();
    var list = S.products.filter(function (p) {
      return availList(p).length && (S.cat === "all" || p.cat === S.cat) && matches(p, q);
    });
    if (!list.length) {
      $("grid").innerHTML = '<p class="empty">' + (q ? "По запросу «" + esc(q) + "» ничего нет. Попробуй другое слово." : "Здесь пока пусто.") + "</p>";
      return;
    }
    var html = "";
    if (S.cat === "all" && !q) {
      S.cats.forEach(function (c) {
        var part = list.filter(function (p) { return p.cat === c.id; });
        if (!part.length) return;
        html += '<h2 class="sec">' + esc(c.title) + "</h2>" + part.map(card).join("");
      });
    } else {
      html = list.map(card).join("");
    }
    $("grid").innerHTML = html;
  }

  /* ───── карточка товара ───── */
  function openProduct(pid) {
    var p = S.byId[pid];
    if (!p) return;
    S.cur = p;
    var av = availList(p);
    S.curVi = av.length === 1 ? av[0] : null;
    S.curQty = minQty(p);
    $("pImg").src = p.image;
    var cat = S.cats.filter(function (c) { return c.id === p.cat; })[0];
    $("pCat").textContent = cat ? cat.title : "";
    $("pName").textContent = p.name;
    $("pPrice").textContent = priceLabel(p);
    $("pPack").textContent = p.pack ? "пачка " + p.pack.qty + " шт — " + rub(p.pack.price) : "";
    $("pSpecs").innerHTML = (p.specs || []).map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("");
    $("pTiers").innerHTML = p.tiers ? '<div class="tiers">' + p.tiers.slice().sort(function (a, b) { return a[0] - b[0]; })
      .map(function (t) { return "<div><span>от " + t[0] + " шт</span><b>" + rub(t[1]) + " за шт</b></div>"; }).join("") + "</div>" : "";
    $("pVarT").textContent = p.variants_title || "Вкусы";
    $("pVars").innerHTML = p.variants.map(function (v, i) {
      var ok = avail(p.id, i), st = stockOf(p.id, i);
      var note = !ok ? "нет в наличии" : (st !== null && st <= 3 ? "осталось " + st : "");
      return '<button class="var" data-vi="' + i + '" aria-pressed="' + (S.curVi === i) + '"' + (ok ? "" : " disabled") + ">" +
        esc(v.name) + (note ? "<small>" + note + "</small>" : "") + "</button>";
    }).join("");
    $("sheet").querySelector(".sheet__panel").scrollTop = 0;
    updateBuy();
    $("sheet").classList.add("open");
    $("sheet").setAttribute("aria-hidden", "false");
    S.view = "sheet";
    syncChrome();
    haptic("impact", "light");
  }
  function closeProduct() {
    $("sheet").classList.remove("open");
    $("sheet").setAttribute("aria-hidden", "true");
    S.view = "shop";
    syncChrome();
  }
  function maxQty() {
    if (S.curVi === null) return 999;
    var st = stockOf(S.cur.id, S.curVi);
    var inCart = 0;
    S.cart.forEach(function (it) { if (it.pid === S.cur.id && it.vi === S.curVi) inCart += it.qty; });
    return st === null ? 999 : Math.max(0, st - inCart);
  }
  function updateBuy() {
    var p = S.cur, mx = maxQty();
    if (S.curQty > mx && mx >= minQty(p)) S.curQty = mx;
    $("qVal").textContent = S.curQty;
    $("qMinus").disabled = S.curQty - stepOf(p) < minQty(p);
    $("qPlus").disabled = S.curQty + stepOf(p) > mx;
    var btn = $("addBtn");
    if (S.curVi === null) {
      btn.disabled = true;
      btn.textContent = "Выбери " + ((p.variants_title || "вкус").toLowerCase() === "цвета" ? "цвет" : "вариант");
      $("pHint").textContent = "";
    } else if (mx < minQty(p)) {
      btn.disabled = true;
      btn.textContent = "Уже всё в корзине";
      $("pHint").textContent = "";
    } else {
      btn.disabled = false;
      btn.textContent = "Добавить · " + rub(priceFor(p, S.curQty));
      var hint = "";
      if (p.pack && S.curQty < p.pack.qty) hint = "Возьми " + p.pack.qty + " шт — выйдет " + rub(p.pack.price);
      if (p.tiers) hint = "За штуку: " + rub(priceFor(p, S.curQty) / S.curQty);
      if (p.min_qty > 1 && !p.tiers) hint = "Минимум " + p.min_qty + " шт";
      $("pHint").textContent = hint;
    }
  }
  function addToCart() {
    var p = S.cur;
    if (!p || S.curVi === null) return;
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
      var canPlus = st === null || l.it.qty + stepOf(l.p) <= st;
      return '<div class="line"><img src="' + esc(l.p.image) + '" alt="">' +
        '<div><div class="line__name">' + esc(l.p.name) + '</div><div class="line__var">' + esc(l.v) + "</div>" +
        '<div class="line__sum chrome">' + rub(l.sum) + "</div></div>" +
        '<div class="step"><button data-ci="' + i + '" data-d="-1" aria-label="Меньше">−</button><output>' + l.it.qty +
        '</output><button data-ci="' + i + '" data-d="1" aria-label="Больше"' + (canPlus ? "" : " disabled") + ">+</button></div></div>";
    }).join("");
    var t = cartTotals();
    $("cartTotal").innerHTML = '<span class="muted">Итого, ' + t.n + " шт</span><b class=\"chrome\">" + rub(t.t) + "</b>";
  }
  function changeLine(i, d) {
    var l = cartLines()[i];
    if (!l) return;
    var nq = l.it.qty + d * stepOf(l.p);
    if (nq < minQty(l.p)) S.cart.splice(S.cart.indexOf(l.it), 1);
    else l.it.qty = nq;
    saveCart();
    haptic("select");
    renderCart();
    syncChrome();
  }

  /* ───── оформление ───── */
  function pickupOnly() { return cartLines().some(function (l) { return l.p.pickup_only; }); }
  function renderCheckout() {
    var po = pickupOnly();
    if (po) S.method = "pickup";
    Array.prototype.forEach.call(document.querySelectorAll("#methodSeg button"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.m === S.method));
      if (b.dataset.m === "delivery") b.disabled = po;
    });
    $("mNote").textContent = po ? "В корзине оптовая позиция — только самовывоз." :
      (S.method === "delivery" ? "Доставка бесплатная. Курьер позвонит перед приездом." : "Адрес самовывоза менеджер пришлёт после подтверждения.");
    $("fAddr").hidden = S.method !== "delivery";
    $("fPhone").hidden = S.method !== "delivery";
    var html = cartLines().map(function (l) {
      return "<div><span>" + esc(l.p.name) + ", " + esc(l.v) + " × " + l.it.qty + "</span><span>" + rub(l.sum) + "</span></div>";
    }).join("");
    var t = cartTotals();
    $("summary").innerHTML = html + '<div class="sum"><span>Итого</span><span>' + rub(t.t) + "</span></div>";
    $("coErr").textContent = "";
    renderPay(false);
  }

  /* ───── оплата: веер купюр / карта ───── */
  var BILLS = [
    { v: 100, c1: "#d9c7a0", c2: "#b89b6a" },
    { v: 200, c1: "#b9d6b0", c2: "#7fae80" },
    { v: 500, c1: "#cdb7dc", c2: "#9b7fb8" },
    { v: 1000, c1: "#a9d3cf", c2: "#5fa3a0" },
    { v: 2000, c1: "#9fbfe6", c2: "#5b86c4" },
    { v: 5000, c1: "#f0b48a", c2: "#d47a4f" },
  ];
  function renderPay(animate) {
    var total = cartTotals().t;
    Array.prototype.forEach.call(document.querySelectorAll("#paySeg button"), function (b) {
      b.setAttribute("aria-checked", String(b.dataset.p === S.pay));
    });
    $("payCash").hidden = S.pay !== "cash";
    $("payCard").hidden = S.pay !== "transfer";
    if (S.change && S.change < total) S.change = 0;
    var n = BILLS.length, html = "";
    BILLS.forEach(function (b, i) {
      var r = (i - (n - 1) / 2) * 13;
      html += '<button class="bill" role="radio" data-v="' + b.v + '" aria-checked="' + (S.change === b.v) + '"' +
        (b.v < total ? " disabled" : "") + ' style="--r:' + r + "deg;--c1:" + b.c1 + ";--c2:" + b.c2 + ";background-image:url(bill" + b.v + ".jpg);z-index:" + (S.change === b.v ? 20 : i + 1) + '">' +
        '<span class="sr">' + b.v + " рублей</span></button>";
    });
    $("fan").innerHTML = html + "";
    var nc = document.querySelector(".nochange");
    if (!nc) {
      nc = document.createElement("button");
      nc.className = "nochange";
      nc.setAttribute("role", "radio");
      nc.textContent = "Без сдачи";
      $("payCash").insertBefore(nc, $("cashNote"));
    }
    nc.setAttribute("aria-checked", String(!S.change));
    $("cashNote").textContent = S.change ? "Сдача с " + rub(S.change) + " — вернём " + rub(S.change - total) + "."
      : "Нужна сдача? Выбери купюру, которой будешь платить.";
    $("jcardSum").textContent = rub(total);
    if (animate && S.pay === "transfer") {
      var card = $("jcard");
      card.classList.remove("show");
      void card.offsetWidth;
      card.classList.add("show");
    }
  }
  function submitOrder() {
    var addr = $("addr").value.trim(), phone = $("phone").value.trim(), comment = $("comment").value.trim();
    if (S.method === "delivery" && addr.length < 5) {
      $("coErr").textContent = "Укажи адрес доставки — улицу и дом.";
      haptic("notify", "error");
      $("addr").focus();
      return;
    }
    if (S.method === "delivery" && phone.replace(/\D/g, "").length < 10) {
      $("coErr").textContent = "Укажи телефон, чтобы курьер мог позвонить.";
      haptic("notify", "error");
      $("phone").focus();
      return;
    }
    var payload = {
      v: 1,
      i: cartLines().map(function (l) { return [l.p.id, l.it.vi, l.it.qty]; }),
      m: S.method === "delivery" ? "d" : "p",
      a: S.method === "delivery" ? addr : "",
      ph: S.method === "delivery" ? phone : "",
      c: comment,
      t: cartTotals().t,
      p: S.pay === "transfer" ? "t" : "c",
      ch: S.pay === "cash" ? S.change : 0,
    };
    var data = JSON.stringify(payload);
    if (!inTg) {
      $("coErr").textContent = "Открой витрину в Telegram, чтобы оформить заказ.";
      return;
    }
    // sendData работает, только если витрина открыта кнопкой внизу чата с ботом
    if (tg.initDataUnsafe && tg.initDataUnsafe.query_id) {
      $("coErr").textContent = "Чтобы оформить заказ, открой витрину кнопкой «Витрина» внизу чата с ботом. Корзина сохранится.";
      haptic("notify", "warning");
      return;
    }
    if (data.length > 4000) {
      $("coErr").textContent = "Слишком большой заказ для одной отправки. Раздели его на два.";
      return;
    }
    S.cart = [];
    saveCart();
    show("done");
    haptic("notify", "success");
    setTimeout(function () {
      try { tg.sendData(data); } catch (e) { $("coErr").textContent = "Не удалось отправить заказ. Открой витрину кнопкой «Витрина» в чате с ботом."; }
    }, 350);
  }

  /* ───── навигация ───── */
  function show(view) {
    ["cart", "checkout", "done"].forEach(function (id) {
      var open = id === view;
      $(id).classList.toggle("open", open);
      $(id).setAttribute("aria-hidden", String(!open));
    });
    if (view === "cart") renderCart();
    if (view === "checkout") renderCheckout();
    if (view === "shop") { renderChips(); renderGrid(); }
    S.view = view;
    syncChrome();
  }
  function goBack() {
    if (S.view === "sheet") return closeProduct();
    if (S.view === "checkout") return show("cart");
    if (S.view === "cart") return show("shop");
    if (S.view === "done" && inTg) return tg.close();
    show("shop");
  }

  // главная кнопка: нативная в Telegram, своя в браузере
  var ctaAction = null;
  function setCta(text, action) {
    ctaAction = action;
    if (inTg) {
      var mb = tg.MainButton;
      if (!text) { mb.hide(); return; }
      var params = { text: text, color: "#e4e4ea", text_color: "#0b0b0c", is_visible: true, is_active: true };
      if (tg.isVersionAtLeast && tg.isVersionAtLeast("7.10")) params.has_shine_effect = true;
      mb.setParams(params);
      mb.show();
    } else {
      $("cta").hidden = !text;
      $("cta").textContent = text || "";
    }
  }
  function syncChrome() {
    var t = cartTotals();
    if (S.view === "shop") setCta(t.n ? "Корзина · " + t.n + " шт · " + rub(t.t) : "", function () { show("cart"); });
    else if (S.view === "cart") setCta(t.n ? "Оформить · " + rub(t.t) : "", function () { show("checkout"); });
    else if (S.view === "checkout") setCta("Подтвердить заказ · " + rub(t.t), submitOrder);
    else setCta("", null);
    if (inTg && tg.BackButton && tg.isVersionAtLeast && tg.isVersionAtLeast("6.1")) {
      if (S.view === "shop") tg.BackButton.hide(); else tg.BackButton.show();
    }
  }

  var toastTimer;
  function toast(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1800);
  }

  /* ───── события ───── */
  function bind() {
    $("chips").addEventListener("click", function (e) {
      var b = e.target.closest(".chip");
      if (!b) return;
      S.cat = b.dataset.cat;
      haptic("select");
      renderChips();
      renderGrid();
      window.scrollTo({ top: $("bar").offsetTop - 2, behavior: "smooth" });
    });
    $("q").addEventListener("input", function (e) { S.q = e.target.value; renderGrid(); });
    $("q").addEventListener("keydown", function (e) { if (e.key === "Enter") e.target.blur(); });
    $("grid").addEventListener("click", function (e) {
      var c = e.target.closest(".card");
      if (c) openProduct(c.dataset.pid);
    });
    $("sheet").addEventListener("click", function (e) { if (e.target.closest("[data-close]")) closeProduct(); });
    $("pVars").addEventListener("click", function (e) {
      var b = e.target.closest(".var");
      if (!b || b.disabled) return;
      S.curVi = parseInt(b.dataset.vi, 10);
      S.curQty = minQty(S.cur);
      Array.prototype.forEach.call($("pVars").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      haptic("select");
      updateBuy();
    });
    $("qMinus").addEventListener("click", function () { S.curQty = Math.max(minQty(S.cur), S.curQty - stepOf(S.cur)); haptic("select"); updateBuy(); });
    $("qPlus").addEventListener("click", function () { S.curQty += stepOf(S.cur); haptic("select"); updateBuy(); });
    $("addBtn").addEventListener("click", addToCart);
    $("cartList").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ci]");
      if (b && !b.disabled) changeLine(parseInt(b.dataset.ci, 10), parseInt(b.dataset.d, 10));
    });
    $("clearBtn").addEventListener("click", function () {
      S.cart = []; saveCart(); renderCart(); syncChrome(); haptic("impact", "medium");
    });
    $("paySeg").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || b.dataset.p === S.pay) return;
      S.pay = b.dataset.p;
      haptic("select");
      renderPay(true);
    });
    $("payCash").addEventListener("click", function (e) {
      var b = e.target.closest(".bill, .nochange");
      if (!b || b.disabled) return;
      S.change = b.classList.contains("bill") ? parseInt(b.dataset.v, 10) : 0;
      haptic("impact", "light");
      renderPay(false);
    });
    $("methodSeg").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || b.disabled) return;
      S.method = b.dataset.m;
      haptic("select");
      renderCheckout();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-back]"), function (b) { b.addEventListener("click", goBack); });
    $("cta").addEventListener("click", function () { if (ctaAction) ctaAction(); });
    if (inTg) {
      tg.MainButton.onClick(function () { if (ctaAction) ctaAction(); });
      if (tg.BackButton) tg.BackButton.onClick(goBack);
    }
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && S.view !== "shop") goBack(); });
    $("gateYes").addEventListener("click", function () { storeSet("jugg_age", "1"); $("gate").hidden = true; haptic("notify", "success"); });
    $("gateNo").addEventListener("click", function () {
      $("gate").querySelector(".gate__box").innerHTML = '<h2>Доступ закрыт</h2><p class="muted">Витрина только для совершеннолетних.</p>';
      setTimeout(function () { if (inTg) tg.close(); }, 1500);
    });
  }

  /* ───── старт ───── */
  function start(catalog) {
    S.cats = catalog.categories;
    S.products = catalog.products;
    S.products.forEach(function (p) { S.byId[p.id] = p; });
    bind();
    storeGet("jugg_age", function (v) { if (v !== "1") $("gate").hidden = false; });
    storeGet("jugg_cart", function (v) {
      try {
        var c = JSON.parse(v || "[]");
        S.cart = c.filter(function (it) { return S.byId[it.pid] && S.byId[it.pid].variants[it.vi] && avail(it.pid, it.vi); });
      } catch (e) { S.cart = []; }
      show("shop");
    });
  }

  fetch("catalog.json", { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(start)
    .catch(function () {
      $("grid").innerHTML = '<p class="empty">Не удалось загрузить витрину. Проверь интернет и открой ещё раз.</p>';
    });
})();
