/* JUUG SHOP — новогодняя тема: объёмные снежинки, звёздное небо, отсчёт до Нового года
   и логотип, который по тапу рассыпается на снежинки и собирается обратно.
   Два слоя: дальний (за витриной) и ближний (крупные размытые хлопья перед ней).
   Снежинки кружатся в 3D, бликуют, сносятся ветром от наклона телефона, тап — вихрь. */
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var DPR = Math.min(window.devicePixelRatio || 1, 1.75);
  var back, front, bctx, fctx, W = 0, H = 0;
  var flakes = [], fronts = [], sparks = [];
  var running = false, raf = 0, last = 0, wind = 0, windT = 0, tiltWind = 0, gust = 0;
  var sprites = null;
  var stars = [], meteor = null, meteorIn = 4;

  /* ── звёзды и падающая звезда ── */
  function makeStars() {
    stars = [];
    var n = Math.round(Math.min(140, W * H / 4200));
    for (var i = 0; i < n; i++) {
      var y = Math.pow(Math.random(), 1.6) * H * 0.78;
      stars.push({ x: Math.random() * W, y: y, r: rnd(0.35, 1.25) * (Math.random() < 0.08 ? 1.8 : 1),
        ph: rnd(0, 6.28), sp: rnd(0.6, 2.2), c: Math.random() < 0.18 ? "255,170,185" : Math.random() < 0.3 ? "180,200,255" : "255,255,255" });
    }
  }
  function drawSky(dt, t) {
    var ctx = bctx;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i], a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
      ctx.globalAlpha = a * (1 - s.y / H * 0.6);
      ctx.fillStyle = "rgb(" + s.c + ")";
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
      if (s.r > 1.6) {                                   // крупные звёзды — мягкий ореол
        ctx.globalAlpha = a * 0.18;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 4, 0, 6.283); ctx.fill();
      }
    }
    meteorIn -= dt;
    if (!meteor && meteorIn <= 0) {
      meteor = { x: rnd(W * 0.35, W * 1.05), y: rnd(-10, H * 0.25), vx: -rnd(380, 520), vy: rnd(150, 230), life: 0, max: rnd(0.9, 1.4) };
      meteorIn = rnd(7, 15);
    }
    if (meteor) {
      var m = meteor;
      m.life += dt; m.x += m.vx * dt; m.y += m.vy * dt;
      var k = m.life / m.max, fade = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
      var tx = m.x - m.vx * 0.22, ty = m.y - m.vy * 0.22;
      var g = ctx.createLinearGradient(m.x, m.y, tx, ty);
      g.addColorStop(0, "rgba(255,255,255," + 0.95 * fade + ")");
      g.addColorStop(0.25, "rgba(255,120,140," + 0.55 * fade + ")");
      g.addColorStop(1, "rgba(90,120,255,0)");
      ctx.globalAlpha = 1;
      ctx.strokeStyle = g; ctx.lineWidth = 2; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255," + fade + ")";
      ctx.beginPath(); ctx.arc(m.x, m.y, 1.6, 0, 6.283); ctx.fill();
      if (m.life >= m.max) meteor = null;
    }
  }

  /* ── спрайты: снежинка-кристалл с объёмом (тень + блик), рисуется один раз ── */
  function crystal(size, kind, blur) {
    var pad = Math.ceil(size * 0.35 + blur * 2 + 4);
    var c = document.createElement("canvas");
    var S = Math.ceil(size + pad * 2);
    c.width = c.height = S;
    var x = c.getContext("2d");
    x.translate(S / 2, S / 2);
    if (blur && "filter" in x) x.filter = "blur(" + blur + "px)";
    var r = size / 2;
    function arms(color, width, off) {
      x.save();
      x.translate(off, off);
      x.strokeStyle = color;
      x.lineWidth = width;
      x.lineCap = "round";
      for (var i = 0; i < 6; i++) {
        x.save();
        x.rotate(i * Math.PI / 3);
        x.beginPath();
        x.moveTo(0, 0); x.lineTo(0, -r);
        if (kind === 0) {           // папоротник: три пары веточек
          [0.35, 0.58, 0.8].forEach(function (k, j) {
            var L = r * (0.34 - j * 0.07);
            x.moveTo(0, -r * k); x.lineTo(-L * 0.75, -r * k - L * 0.7);
            x.moveTo(0, -r * k); x.lineTo(L * 0.75, -r * k - L * 0.7);
          });
        } else if (kind === 1) {    // звезда с ромбиками
          x.moveTo(0, -r * 0.55); x.lineTo(-r * 0.18, -r * 0.72); x.lineTo(0, -r * 0.9); x.lineTo(r * 0.18, -r * 0.72); x.closePath();
          x.moveTo(0, -r * 0.3); x.lineTo(-r * 0.22, -r * 0.42);
          x.moveTo(0, -r * 0.3); x.lineTo(r * 0.22, -r * 0.42);
        } else {                    // пластинка: шестигранник + лучи
          x.moveTo(-r * 0.2, -r * 0.62); x.lineTo(r * 0.2, -r * 0.62);
          x.moveTo(0, -r * 0.5); x.lineTo(-r * 0.3, -r * 0.78);
          x.moveTo(0, -r * 0.5); x.lineTo(r * 0.3, -r * 0.78);
        }
        x.stroke();
        x.restore();
      }
      x.restore();
    }
    var w = Math.max(1.1, size / 15);
    x.shadowColor = "rgba(170,215,255,.85)";
    x.shadowBlur = size * 0.28;
    arms("rgba(120,165,215,.55)", w * 1.5, w * 0.55);   // тень — даёт объём
    x.shadowBlur = 0;
    arms("rgba(255,255,255,.96)", w, 0);                 // тело
    arms("rgba(255,255,255,.7)", w * 0.45, -w * 0.35);  // блик сверху
    var g = x.createRadialGradient(-r * 0.08, -r * 0.08, 0, 0, 0, r * 0.3);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.5, "rgba(225,240,255,.85)");
    g.addColorStop(1, "rgba(160,200,240,0)");
    x.fillStyle = g;
    x.beginPath();
    for (var k = 0; k < 6; k++) {
      var a = k * Math.PI / 3 - Math.PI / 2;
      x[k ? "lineTo" : "moveTo"](Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24);
    }
    x.closePath();
    x.fill();
    return c;
  }
  function bokeh(size, blur) {
    var S = Math.ceil(size * 2 + blur * 4);
    var c = document.createElement("canvas");
    c.width = c.height = S;
    var x = c.getContext("2d");
    var g = x.createRadialGradient(S / 2 - size * 0.15, S / 2 - size * 0.15, 0, S / 2, S / 2, size);
    g.addColorStop(0, "rgba(255,255,255,.95)");
    g.addColorStop(0.45, "rgba(230,242,255,.6)");
    g.addColorStop(1, "rgba(200,225,255,0)");
    x.fillStyle = g;
    x.beginPath(); x.arc(S / 2, S / 2, size, 0, Math.PI * 2); x.fill();
    return c;
  }
  function makeSprites() {
    sprites = { far: [], mid: [], near: [], dot: [] };
    for (var k = 0; k < 3; k++) {
      sprites.far.push(crystal(14 * DPR, k, 0.6 * DPR));
      sprites.mid.push(crystal(26 * DPR, k, 0));
      sprites.near.push(crystal(64 * DPR, k, 3.2 * DPR));
    }
    sprites.dot.push(bokeh(4 * DPR, 0), bokeh(7 * DPR, 1));
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function newFlake(f, top) {
    var z = Math.random();                     // глубина: 0 далеко, 1 близко
    f.z = z;
    f.kind = z < 0.45 ? "dot" : z < 0.75 ? "far" : "mid";
    f.spr = sprites[f.kind][(Math.random() * sprites[f.kind].length) | 0];
    f.scale = (0.55 + z * 0.75) * rnd(0.8, 1.2);
    f.x = rnd(-20, W + 20);
    f.y = top ? rnd(-H * 0.2, -10) : rnd(-20, H);
    f.vy = (18 + z * 42) * rnd(0.8, 1.2);      // пикселей в секунду
    f.sway = rnd(8, 26) * (0.5 + z);
    f.ph = rnd(0, 6.28); f.fr = rnd(0.4, 1.1);
    f.rot = rnd(0, 6.28); f.vr = rnd(-0.9, 0.9);
    f.tilt = rnd(0, 6.28); f.vt = rnd(0.6, 2.2);   // кувырок в 3D
    f.a = 0.35 + z * 0.6;
    return f;
  }
  function newFront(f, top) {
    f.spr = sprites.near[(Math.random() * 3) | 0];
    f.scale = rnd(0.7, 1.25);
    f.x = rnd(0, W); f.y = top ? rnd(-H * 0.5, -60) : rnd(-60, H);
    f.vy = rnd(55, 95); f.sway = rnd(20, 50); f.ph = rnd(0, 6.28); f.fr = rnd(0.3, 0.7);
    f.rot = rnd(0, 6.28); f.vr = rnd(-0.6, 0.6); f.tilt = rnd(0, 6.28); f.vt = rnd(0.5, 1.4);
    f.a = rnd(0.28, 0.5);
    return f;
  }

  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    [back, front].forEach(function (c) {
      c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
      c.style.width = W + "px"; c.style.height = H + "px";
    });
    var target = Math.round(Math.min(110, Math.max(45, W * H / 7000)));
    while (flakes.length < target) flakes.push(newFlake({}, false));
    flakes.length = target;
    var ft = W > 700 ? 5 : 3;
    while (fronts.length < ft) fronts.push(newFront({}, false));
    fronts.length = ft;
    makeStars();
  }

  function drawFlake(ctx, f, t) {
    var spr = f.spr, s = f.scale;
    var c = Math.cos(f.tilt);
    var sx = Math.max(0.18, Math.abs(c));                 // сплющивание при повороте ребром
    ctx.globalAlpha = f.a * (0.55 + 0.45 * Math.abs(c));
    ctx.setTransform(DPR * s * sx * Math.cos(f.rot), DPR * s * sx * Math.sin(f.rot),
      -DPR * s * Math.sin(f.rot), DPR * s * Math.cos(f.rot), f.x * DPR, f.y * DPR);
    ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
  }

  function step(dt, t) {
    windT += dt;
    wind = Math.sin(windT * 0.23) * 14 + Math.sin(windT * 0.71) * 6 + tiltWind + gust;
    gust *= Math.pow(0.25, dt);
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, back.width, back.height);
    drawSky(dt, t);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.ph += f.fr * dt; f.rot += f.vr * dt; f.tilt += f.vt * dt;
      f.y += f.vy * dt;
      f.x += (Math.sin(f.ph) * f.sway * 0.9 + wind * (0.4 + f.z)) * dt;
      if (f.y > H + 30) newFlake(f, true);
      if (f.x < -40) f.x = W + 30; else if (f.x > W + 40) f.x = -30;
      drawFlake(bctx, f, t);
    }
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, front.width, front.height);
    for (var j = 0; j < fronts.length; j++) {
      var g = fronts[j];
      g.ph += g.fr * dt; g.rot += g.vr * dt; g.tilt += g.vt * dt;
      g.y += g.vy * dt;
      g.x += (Math.sin(g.ph) * g.sway + wind * 1.8) * dt;
      if (g.y > H + 80) newFront(g, true);
      if (g.x < -90) g.x = W + 80; else if (g.x > W + 90) g.x = -80;
      drawFlake(fctx, g, t);
    }
    for (var k = sparks.length - 1; k >= 0; k--) {
      var p = sparks[k];
      p.life -= dt;
      if (p.life <= 0) { sparks.splice(k, 1); continue; }
      p.vx *= Math.pow(0.35, dt); p.vy = p.vy * Math.pow(0.35, dt) + 40 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.tilt += 4 * dt;
      p.a = Math.min(1, p.life / p.max * 1.6) * 0.95;
      drawFlake(fctx, p, t);
    }
    fctx.globalAlpha = 1; bctx.globalAlpha = 1;
  }

  function loop(now) {
    if (!running) return;
    var dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    step(dt, now / 1000);
    raf = requestAnimationFrame(loop);
  }

  /* ── тап: вихрь снежинок из точки касания ── */
  function burst(e) {
    if (!running || !sprites) return;
    var n = 14;
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2), sp = rnd(90, 220);
      sparks.push({ spr: sprites.mid[i % 3], kind: "mid", scale: rnd(0.35, 0.7), x: e.clientX, y: e.clientY,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40, rot: rnd(0, 6.28), vr: rnd(-4, 4), tilt: rnd(0, 6.28),
        life: rnd(0.9, 1.5), max: 1.5, a: 1, z: 1 });
    }
    if (sparks.length > 80) sparks.splice(0, sparks.length - 80);
    gust += (e.clientX < W / 2 ? 1 : -1) * 25;
  }

  /* ── ветер от наклона телефона / движения мыши ── */
  function onTilt(e) { if (e.gamma != null) tiltWind = Math.max(-45, Math.min(45, e.gamma)) * 1.6; }
  function onMove(e) { if (e.pointerType === "mouse") tiltWind = (e.clientX / (W || 1) - 0.5) * 50; }

  /* ── гирлянда: провод + лампочки, бегущие огни ── */
  var COLORS = ["#ff4d5e", "#ffd166", "#4fe08f", "#5ab8ff", "#ff9a3c", "#d78bff"];
  function garland() {
    var g = document.getElementById("garland");
    if (!g || g.dataset.svg) return;
    var w = 360, n = 13, sag = 14, path = "M0 4", bulbs = "";
    var seg = w / (n - 1) * 2;
    for (var i = 0; i < (n - 1) / 2; i++) {
      var x0 = i * seg;
      path += " Q" + (x0 + seg / 4) + " " + (4 + sag) + " " + (x0 + seg / 2) + " 6 Q" + (x0 + seg * 3 / 4) + " " + (4 + sag) + " " + (x0 + seg) + " 4";
    }
    for (var k = 0; k < n; k++) {
      var bx = k * (w / (n - 1)), by = 4 + (k % 2 ? sag * 0.5 + 6 : 2);
      var col = COLORS[k % COLORS.length];
      bulbs += '<g class="bulb" style="--c:' + col + ";--i:" + k + '" transform="translate(' + bx.toFixed(1) + " " + by.toFixed(1) + ')">' +
        '<rect x="-2.2" y="-1" width="4.4" height="3.2" rx="1" fill="#c9a44a"/>' +
        '<ellipse class="bulb__glass" cx="0" cy="7" rx="3.6" ry="5.6" fill="' + col + '"/>' +
        '<ellipse cx="-1.2" cy="5" rx="1" ry="2" fill="rgba(255,255,255,.75)"/></g>';
    }
    g.innerHTML = '<svg viewBox="-6 0 372 34" preserveAspectRatio="none" aria-hidden="true">' +
      '<path d="' + path + '" fill="none" stroke="#2c4a33" stroke-width="1.4"/>' + bulbs + "</svg>";
    g.dataset.svg = "1";
  }

  /* ── отсчёт до Нового года ── */
  var cdTimer = 0;
  function plural(n, a, b, c) { var m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c); }
  function countdown() {
    var hero = document.querySelector(".hero");
    if (!hero) return;
    var el = document.getElementById("nyCount");
    if (!el) {
      el = document.createElement("div");
      el.id = "nyCount"; el.className = "nycount";
      hero.appendChild(el);
    }
    function tick() {
      var now = new Date(), y = now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1;
      var target = new Date(y, 0, 1, 0, 0, 0), ms = target - now;
      if (now.getMonth() === 0 && now.getDate() <= 14) {
        el.innerHTML = '<b class="chrome">С Новым ' + now.getFullYear() + " годом!</b><span>Дарим подарки себе и близким 🎁</span>";
        return;
      }
      var d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, mi = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
      function p2(v) { return (v < 10 ? "0" : "") + v; }
      el.innerHTML = '<span>До Нового года</span><b class="chrome">' + d + " " + plural(d, "день", "дня", "дней") +
        " " + p2(h) + ":" + p2(mi) + ":" + p2(s) + "</b>";
    }
    tick();
    clearInterval(cdTimer);
    cdTimer = setInterval(tick, 1000);
  }

  function start() {
    if (running) return;
    if (!back) {
      back = document.createElement("canvas"); back.className = "snowfx snowfx--back";
      front = document.createElement("canvas"); front.className = "snowfx snowfx--front";
      back.setAttribute("aria-hidden", "true"); front.setAttribute("aria-hidden", "true");
      document.body.insertBefore(back, document.body.firstChild);
      document.body.appendChild(front);
      bctx = back.getContext("2d"); fctx = front.getContext("2d");
      makeSprites();
      window.addEventListener("resize", function () { if (running) resize(); });
      document.addEventListener("pointerdown", burst, { passive: true });
      window.addEventListener("deviceorientation", onTilt, { passive: true });
      window.addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) { cancelAnimationFrame(raf); last = 0; }
        else if (running) raf = requestAnimationFrame(loop);
      });
    }
    back.hidden = front.hidden = false;
    running = true;
    resize();
    countdown();
    if (reduce) { step(0, 0); running = false; return; }   // без анимации — один кадр
    last = 0;
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    clearInterval(cdTimer);
    if (back) { back.hidden = front.hidden = true; }
    var el = document.getElementById("nyCount");
    if (el) el.remove();
  }
  /* ── логотип с прозрачным фоном для цветных тем ──
     На телефонах mix-blend-mode не всегда срабатывает, и чёрная подложка картинки остаётся видна.
     Поэтому один раз делаем из hero.jpg PNG, где прозрачность = яркость пикселя. */
  var cutURL = null;
  function cutout(img) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var x = c.getContext("2d");
    x.drawImage(img, 0, 0);
    var d = x.getImageData(0, 0, w, h), p = d.data;
    for (var i = 0; i < p.length; i += 4) {
      var lum = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
      var a = Math.max(0, Math.min(1, (lum - 28) / 130));
      if (a > 0) {                                   // «вынимаем» чёрный фон из полупрозрачных краёв
        p[i] = Math.min(255, p[i] / a); p[i + 1] = Math.min(255, p[i + 1] / a); p[i + 2] = Math.min(255, p[i + 2] / a);
      }
      p[i + 3] = Math.round(a * 255);
    }
    x.putImageData(d, 0, 0);
    return c.toDataURL("image/png");
  }
  function syncLogo() {
    var img = document.querySelector(".hero__logo");
    if (!img) return;
    if (!img.dataset.orig) img.dataset.orig = img.getAttribute("src");
    var colored = !!root.dataset.theme && root.dataset.theme !== "dark";
    if (colored) {
      if (!cutURL) {
        if (!img.complete || !img.naturalWidth) { img.addEventListener("load", syncLogo, { once: true }); return; }
        try { cutURL = cutout(img); } catch (e) { return; }
      }
      if (img.getAttribute("src") !== cutURL) img.setAttribute("src", cutURL);
      img.classList.add("is-cut");
    } else {
      if (img.getAttribute("src") !== img.dataset.orig) img.setAttribute("src", img.dataset.orig);
      img.classList.remove("is-cut");
    }
  }

  function sync() { syncLogo(); if (root.dataset.theme === "ny") start(); else stop(); }

  /* ══════════ логотип: рассыпается на снежинки и собирается заново ══════════ */
  var LB = { busy: false, cv: null, ctx: null, parts: [], spr: null, sprDark: null, t0: 0 };
  var T_BOOM = 1.15, T_HOLD = 0.35, T_BACK = 1.35, T_FADE = 0.35;

  function lbSprites() {
    if (LB.spr) return;
    LB.spr = [crystal(11 * DPR, 0, 0), crystal(11 * DPR, 1, 0), crystal(9 * DPR, 2, 0), bokeh(2.6 * DPR, 0), bokeh(2 * DPR, 0)];
    LB.sprDark = LB.spr.map(function (c) {       // для светлой темы — графитовые снежинки
      var d = document.createElement("canvas");
      d.width = c.width; d.height = c.height;
      var x = d.getContext("2d");
      x.drawImage(c, 0, 0);
      x.globalCompositeOperation = "source-in";
      x.fillStyle = "#1d1d24";
      x.fillRect(0, 0, d.width, d.height);
      return d;
    });
  }

  /* точки логотипа: берём светлые пиксели картинки так, как она лежит в блоке (object-fit: cover + маска) */
  function lbSample(img, bw, bh) {
    var c = document.createElement("canvas");
    var sw = Math.max(1, Math.round(bw)), sh = Math.max(1, Math.round(bh));
    c.width = sw; c.height = sh;
    var x = c.getContext("2d");
    var nw = img.naturalWidth, nh = img.naturalHeight, k = Math.max(sw / nw, sh / nh);
    x.drawImage(img, (sw - nw * k) / 2, (sh - nh * k) / 2, nw * k, nh * k);
    var data = x.getImageData(0, 0, sw, sh).data, pts = [];
    var light = root.dataset.theme === "light";
    for (var y = 0; y < sh; y += 2) {
      for (var xx = 0; xx < sw; xx += 2) {
        var i = (y * sw + xx) * 4, lum = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
        var ex = (xx - sw / 2) / (sw * 0.7), ey = (y - sh / 2) / (sh * 0.75);
        if (lum > 105 && ex * ex + ey * ey < 0.6) pts.push([xx, y, lum]);
      }
    }
    var want = Math.min(900, Math.max(350, Math.round(sw * sh / 230)));
    var out = [];
    if (pts.length <= want) out = pts;
    else for (var j = 0; j < want; j++) out.push(pts[(Math.random() * pts.length) | 0]);
    return { pts: out, light: light };
  }

  function ease(u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }

  function lbFrame(now) {
    var t = (now - LB.t0) / 1000, ctx = LB.ctx, cv = LB.cv;
    var r = LB.img.getBoundingClientRect();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    var end = T_BOOM + T_HOLD + T_BACK + T_FADE;
    if (t >= T_BOOM + T_HOLD + T_BACK - 0.05 && !LB.shown) {      // логотип возвращается под собранными снежинками
      LB.shown = true;
      LB.img.style.visibility = "";
      haptic("light");
    }
    var sprs = LB.dark ? LB.sprDark : LB.spr;
    for (var i = 0; i < LB.parts.length; i++) {
      var p = LB.parts[i], tx = r.left + p.tx, ty = r.top + p.ty, x, y, a = 1, sc = p.s;
      if (t < T_BOOM + T_HOLD) {                                     // взрыв и парение
        var tt = Math.min(t, T_BOOM + T_HOLD);
        var dr = (1 - Math.exp(-2.4 * tt)) / 2.4;                    // торможение воздухом
        x = tx + p.vx * dr + Math.sin(tt * p.fr + p.ph) * 10 * Math.min(1, tt * 2);
        y = ty + p.vy * dr + 26 * tt * tt;
        p.sx = x - r.left; p.sy = y - r.top;
      } else {                                                      // сборка обратно с завихрением
        var u = Math.min(1, Math.max(0, (t - T_BOOM - T_HOLD - p.delay) / (T_BACK - 0.35)));
        var e = ease(u), sw = Math.sin(u * Math.PI) * p.swirl;
        var bx = r.left + p.sx, by = r.top + p.sy;
        x = bx + (tx - bx) * e + Math.cos(p.ph) * sw;
        y = by + (ty - by) * e + Math.sin(p.ph) * sw;
        sc = p.s * (1 - 0.45 * e);
        if (t > T_BOOM + T_HOLD + T_BACK) a = Math.max(0, 1 - (t - T_BOOM - T_HOLD - T_BACK) / T_FADE);
      }
      var spr = sprs[p.k], rot = p.rot + p.vr * t, c = Math.cos(p.tilt + t * p.vt), sx = Math.max(0.2, Math.abs(c));
      ctx.globalAlpha = a * p.a * (0.6 + 0.4 * Math.abs(c));
      ctx.setTransform(DPR * sc * sx * Math.cos(rot), DPR * sc * sx * Math.sin(rot), -DPR * sc * Math.sin(rot), DPR * sc * Math.cos(rot), x * DPR, y * DPR);
      ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
    }
    if (t < end) requestAnimationFrame(lbFrame);
    else { ctx.clearRect(0, 0, cv.width, cv.height); cv.hidden = true; LB.busy = false; }
  }

  function haptic(kind) {
    try {
      var h = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.HapticFeedback;
      if (h) h.impactOccurred(kind);
    } catch (e) {}
  }

  function logoBurst(img, ev, toNY) {
    if (LB.busy || !img.complete || !img.naturalWidth) return;
    var r = img.getBoundingClientRect();
    if (r.width < 20) return;
    var smp;
    try { smp = lbSample(img, r.width, r.height); } catch (e) { return; }
    if (!smp.pts.length) return;
    lbSprites();
    if (!LB.cv) {
      LB.cv = document.createElement("canvas");
      LB.cv.className = "logoburst";
      LB.cv.setAttribute("aria-hidden", "true");
      document.body.appendChild(LB.cv);
      LB.ctx = LB.cv.getContext("2d");
    }
    LB.cv.width = Math.round(window.innerWidth * DPR); LB.cv.height = Math.round(window.innerHeight * DPR);
    LB.cv.style.width = window.innerWidth + "px"; LB.cv.style.height = window.innerHeight + "px";
    LB.cv.hidden = false;
    var cx = ev && ev.clientX != null ? ev.clientX - r.left : r.width / 2, cy = ev && ev.clientY != null ? ev.clientY - r.top : r.height / 2;
    LB.parts = smp.pts.map(function (pt) {
      var dx = pt[0] - cx, dy = pt[1] - cy, d = Math.sqrt(dx * dx + dy * dy) || 1;
      var sp = rnd(140, 420) * (0.6 + 0.4 * Math.min(1, 90 / d));        // ближе к пальцу — разлетается сильнее
      var big = Math.random() < 0.55;
      return { tx: pt[0], ty: pt[1], vx: dx / d * sp + rnd(-60, 60), vy: dy / d * sp - rnd(40, 160),
        k: big ? (Math.random() * 3) | 0 : 3 + ((Math.random() * 2) | 0), s: big ? rnd(0.55, 1.05) : rnd(0.8, 1.3),
        a: Math.min(1, 0.55 + pt[2] / 400), rot: rnd(0, 6.28), vr: rnd(-5, 5), tilt: rnd(0, 6.28), vt: rnd(2, 6),
        ph: rnd(0, 6.28), fr: rnd(1.5, 3.5), delay: rnd(0, 0.35), swirl: rnd(20, 70), sx: pt[0], sy: pt[1] };
    });
    LB.img = img; LB.dark = smp.light && !toNY; LB.busy = true; LB.shown = false;
    img.style.visibility = "hidden";
    haptic("heavy");
    LB.t0 = performance.now();
    requestAnimationFrame(lbFrame);
  }

  document.addEventListener("click", function (e) {
    var img = e.target.closest && e.target.closest(".hero__logo");
    if (!img) return;
    if (root.dataset.theme === "ghetto" && window.JGhetto) { window.JGhetto.shoot(e); return; }   // в «Гетто» логотип стреляет
    var toNY = root.dataset.theme !== "ny" && root.dataset.theme !== "ghetto" && window.JTheme && window.JTheme.set;
    logoBurst(img, e, toNY);
    if (toNY && LB.busy) {                         // тап по логотипу включает новогоднюю тему
      window.JTheme.set("ny");
      setTimeout(function () { if (window.JToast) window.JToast("🎄 Новогодняя тема включена"); }, 900);
    }
  });

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sync); else sync();
})();
