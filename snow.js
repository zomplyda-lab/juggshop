/* JUUG SHOP — новогодняя тема: объёмные снежинки, звёздное небо над горами Таганая и отсчёт до Нового года.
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
  var stars = [], meteor = null, meteorIn = 4, hills = null;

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

  /* ── горы Таганая с ельником внизу экрана ── */
  function trees(y0, from, to, step, h) {
    var d = "";
    for (var x = from; x < to; x += step * (0.7 + Math.random() * 0.6)) {
      var hh = h * (0.6 + Math.random() * 0.6), w = hh * 0.42, yy = y0 + Math.sin(x / 37) * 4;
      d += "M" + (x - w).toFixed(1) + " " + yy.toFixed(1) + " L" + x.toFixed(1) + " " + (yy - hh).toFixed(1) + " L" + (x + w).toFixed(1) + " " + yy.toFixed(1) + "Z";
    }
    return d;
  }
  function makeHills() {
    if (hills) return;
    hills = document.createElement("div");
    hills.className = "nyhills";
    hills.setAttribute("aria-hidden", "true");
    hills.innerHTML = '<svg viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice">' +
      '<defs><linearGradient id="nyh1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22306f"/><stop offset="1" stop-color="#0c1238"/></linearGradient>' +
      '<linearGradient id="nyh2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#151d4f"/><stop offset="1" stop-color="#080c26"/></linearGradient>' +
      '<linearGradient id="nysnow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#b9c6ff" stop-opacity=".2"/></linearGradient></defs>' +
      // дальний хребет со снежными вершинами
      '<path fill="url(#nyh1)" opacity=".85" d="M0 112 L34 84 L52 92 L88 56 L112 74 L140 62 L176 30 L204 58 L230 50 L262 74 L296 44 L322 64 L352 52 L384 76 L400 70 V170 H0Z"/>' +
      '<path fill="url(#nysnow)" opacity=".8" d="M88 56 L100 65 L94 66 L88 62 L82 68 L76 66Z M176 30 L192 46 L184 45 L177 39 L170 47 L161 45Z M296 44 L308 55 L301 55 L296 51 L290 57 L284 54Z"/>' +
      // ближний хребет с красной подсветкой по краю
      '<path fill="url(#nyh2)" stroke="rgba(255,70,95,.45)" stroke-width="1.1" d="M0 132 L40 110 L72 120 L110 98 L150 116 L190 104 L236 122 L270 100 L308 118 L350 106 L400 124 V170 H0Z"/>' +
      // ельник
      '<path fill="#050819" d="' + trees(152, -6, 410, 9, 26) + '"/>' +
      '<rect x="0" y="150" width="400" height="20" fill="#050819"/></svg>';
    document.body.insertBefore(hills, document.body.firstChild);
    var tick = false;
    window.addEventListener("scroll", function () {
      if (tick) return; tick = true;
      requestAnimationFrame(function () {
        tick = false;
        if (hills) hills.style.transform = "translateY(" + Math.min(60, window.scrollY * 0.06).toFixed(1) + "px)";
      });
    }, { passive: true });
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
    makeHills();
    back.hidden = front.hidden = hills.hidden = false;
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
    if (hills) hills.hidden = true;
    var el = document.getElementById("nyCount");
    if (el) el.remove();
  }
  function sync() { if (root.dataset.theme === "ny") start(); else stop(); }

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sync); else sync();
})();
