/* JUUG SHOP — тема «Гетто ЧБ» в дрилл-стиле: глок с гравировкой, рамка камеры наблюдения, выстрел по тапу. */
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Глок с гравировкой JUUG SHOP на затворе (рисунок свой, без логотипов производителя)
  var GLOCK = '<svg viewBox="0 0 300 190" aria-hidden="true"> <defs> <linearGradient id="ghsl" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#3a3a3a"/><stop offset=".18" stop-color="#1c1c1c"/><stop offset="1" stop-color="#0c0c0c"/> </linearGradient> <linearGradient id="ghfr" x1="0" y1="0" x2="0" y2="1"> <stop offset="0" stop-color="#202020"/><stop offset="1" stop-color="#0a0a0a"/> </linearGradient> <pattern id="ghst" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".7" fill="#3c3c3c"/></pattern> </defs> <g class="frame"> <path fill="url(#ghfr)" stroke="#bdbdbd" stroke-width="1.1" stroke-linejoin="round" d="M52 60 H272 V70 L266 82 H212 L208 86 V118 Q208 124 202 124 H168 Q158 124 154 114 L148 96 H134 L128 104 Q122 110 122 118 L121 128 Q120 136 114 144 L111 150 Q107 156 108 164 L107 172 Q106 178 100 178 H42 Q34 178 36 170 L52 112 Q56 98 52 88 L46 76 Q42 70 48 64 Z"/> <path fill="#050505" stroke="#6a6a6a" stroke-width=".8" d="M150 86 H200 V112 Q200 116 196 116 H170 Q163 116 160 108 Z"/> <path fill="#1a1a1a" stroke="#cfcfcf" stroke-width="1" d="M162 86 Q170 92 168 106 L164 106 Q165 94 158 88 Z"/> <path stroke="#cfcfcf" stroke-width="1" d="M165 95 L167 101"/> <g fill="#050505"><rect x="222" y="74" width="5" height="6"/><rect x="232" y="74" width="5" height="6"/><rect x="242" y="74" width="5" height="6"/><rect x="252" y="74" width="5" height="6"/></g> <path fill="url(#ghst)" d="M64 104 H116 L102 166 H48 Z" opacity=".9"/> <path fill="none" stroke="#5a5a5a" stroke-width=".8" d="M64 104 H116 L102 166 H48 Z"/> <path fill="#151515" stroke="#bdbdbd" stroke-width="1" d="M38 170 H108 Q109 178 103 182 H40 Q32 182 34 176 Z"/> <rect x="130" y="88" width="9" height="7" rx="1.5" fill="#141414" stroke="#8a8a8a" stroke-width=".8"/> </g> <g class="slide"> <path fill="url(#ghsl)" stroke="#d6d6d6" stroke-width="1.2" stroke-linejoin="round" d="M28 22 H280 L292 30 V58 Q292 62 288 62 H32 Q26 62 26 56 V26 Q26 22 28 22 Z"/> <path stroke="#f0f0f0" stroke-width="1.4" opacity=".55" d="M34 24.5 H276"/> <g stroke="#060606" stroke-width="2.6"><path d="M38 27 L34 59 M46 27 L42 59 M54 27 L50 59 M62 27 L58 59 M70 27 L66 59 M78 27 L74 59"/></g> <g stroke="#4a4a4a" stroke-width=".8"><path d="M40 27 L36 59 M48 27 L44 59 M56 27 L52 59 M64 27 L60 59 M72 27 L68 59 M80 27 L76 59"/></g> <path fill="#050505" stroke="#7a7a7a" stroke-width=".8" d="M178 25 H226 V43 H178 Z"/> <path fill="#262626" stroke="#9a9a9a" stroke-width=".6" d="M182 29 H222 V39 H182 Z"/> <text x="96" y="52" font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="700" font-size="13" letter-spacing="3.2" fill="#e9e9e9" opacity=".92">JUUG SHOP</text> <text x="236" y="53" font-family="ui-monospace,Menlo,Consolas,monospace" font-weight="700" font-size="6.5" letter-spacing="1" fill="#bdbdbd" opacity=".8">ZLT·74</text> <rect x="276" y="17" width="6" height="5" fill="#1a1a1a" stroke="#d6d6d6" stroke-width=".8"/> <rect x="34" y="16" width="12" height="6" fill="#1a1a1a" stroke="#d6d6d6" stroke-width=".8"/> <rect x="286" y="38" width="6" height="12" rx="1" fill="#000" stroke="#6a6a6a" stroke-width=".6"/> </g> </svg>';

  function hole(seed) {
    var a = seed || Math.random() * 6.28, rays = "";
    for (var i = 0; i < 7; i++) {
      var t = a + i * 0.9 + (i % 2) * 0.3, len = 13 + ((i * 7 + Math.round(a * 10)) % 9);
      var mx = 20 + Math.cos(t) * len * 0.55 + Math.sin(t) * 2, my = 20 + Math.sin(t) * len * 0.55 - Math.cos(t) * 2;
      rays += '<path d="M' + (20 + Math.cos(t) * 5).toFixed(1) + " " + (20 + Math.sin(t) * 5).toFixed(1) + "L" + mx.toFixed(1) + " " + my.toFixed(1) +
        "L" + (20 + Math.cos(t) * len).toFixed(1) + " " + (20 + Math.sin(t) * len).toFixed(1) + '"/>';
    }
    return '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#f4f4f4" stroke-width=".9" fill="none" opacity=".75">' + rays + "</g>" +
      '<circle cx="20" cy="20" r="7.5" fill="none" stroke="#f4f4f4" stroke-width=".8" opacity=".35"/>' +
      '<circle cx="20" cy="20" r="4.6" fill="#000" stroke="#f4f4f4" stroke-width="1.6"/><circle cx="19" cy="19" r="1.6" fill="#222"/></svg>';
  }

  function build() {
    var hero = document.querySelector(".hero"), sub = document.querySelector(".hero__sub");
    if (hero && sub && !hero.querySelector(".ghglock")) {
      var g = document.createElement("div");
      g.className = "ghglock";
      g.innerHTML = GLOCK + '<i class="ghglock__flash"></i>';
      hero.insertBefore(g, sub);
      var cty = document.createElement("div");
      cty.className = "ghcity";
      cty.setAttribute("aria-hidden", "true");
      cty.innerHTML = city() + '<i class="ghfence"></i>';
      hero.insertBefore(cty, hero.firstChild);
      var cam = document.createElement("div");
      cam.className = "ghcam";
      cam.setAttribute("aria-hidden", "true");
      cam.innerHTML = '<span class="ghcam__rec">REC</span><span class="ghcam__id">CAM 03 · ЗЛАТОУСТ</span><span class="ghcam__t" id="ghTime"></span>';
      hero.appendChild(cam);
      tick();
    }
    if (!document.querySelector(".ghholes")) {
      var h = document.createElement("div");
      h.className = "ghholes";
      h.setAttribute("aria-hidden", "true");
      // пара «старых» пробоин на стене — фиксированы, чтобы фон не прыгал
      h.innerHTML = '<i style="left:94%;top:31%;--s:1">' + hole(0.4) + '</i><i style="left:5%;top:57%;--s:.8">' + hole(2.1) +
        '</i><i style="left:91%;top:79%;--s:.7">' + hole(4.4) + "</i>";
      document.body.appendChild(h);
    }
  }

  /* Панельки на районе: силуэты девятиэтажек с горящими окнами, провода с кроссовками, сетка-рабица.
     Рисуется один раз с постоянным «зерном», чтобы город не менялся при каждом открытии. */
  function city() {
    var W = 420, H = 170, seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var out = "", x = -6, blocks = [[62, 118], [48, 84], [70, 140], [40, 66], [76, 124], [54, 96], [66, 132]];
    blocks.forEach(function (b, bi) {
      var w = b[0], h = b[1], y = H - h, cols = Math.floor((w - 10) / 9), rows = Math.floor((h - 12) / 11);
      out += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#0b0b0b" stroke="#262626" stroke-width="1"/>';
      // межпанельные швы
      for (var sx = x + 3 + 9 * 3; sx < x + w - 4; sx += 9 * 3) out += '<path d="M' + sx + " " + (y + 2) + "V" + H + '" stroke="#161616" stroke-width="1"/>';
      // техэтаж и антенна
      out += '<rect x="' + (x + 4) + '" y="' + (y - 5) + '" width="' + (w * 0.3) + '" height="5" fill="#0b0b0b" stroke="#262626" stroke-width="1"/>';
      if (bi % 2 === 0) out += '<path d="M' + (x + w - 12) + " " + y + "v-14m-5 4h10m-8 4h6" + '" stroke="#3a3a3a" stroke-width="1" fill="none"/>';
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var wx = x + 6 + c * 9, wy = y + 7 + r * 11, v = rnd();
          if (v < 0.17) out += '<rect class="' + (v < 0.025 ? "ghw ghw--blink" : "ghw") + '" x="' + wx + '" y="' + wy + '" width="5" height="6" style="--o:' + (0.35 + rnd() * 0.5).toFixed(2) + '"/>';
          else out += '<rect x="' + wx + '" y="' + wy + '" width="5" height="6" fill="#141414"/>';
        }
      }
      x += w + 2 + Math.round(rnd() * 8);
    });
    // провода между столбами и кроссовки на проводе
    var wires = '<path d="M0 40 Q210 76 420 34" stroke="#4a4a4a" stroke-width="1" fill="none"/>' +
      '<path d="M0 48 Q210 86 420 42" stroke="#3a3a3a" stroke-width="1" fill="none"/>' +
      '<path d="M12 22V170M404 18V170" stroke="#2e2e2e" stroke-width="3"/><path d="M4 30h18M396 26h18" stroke="#2e2e2e" stroke-width="2"/>' +
      '<g class="ghshoes" transform="translate(276 64)"><path d="M0 0 L-6 16 M0 0 L7 19" stroke="#6a6a6a" stroke-width=".8" fill="none"/>' +
      '<path d="M-3 16 h-6 l-1 7 q-7 1 -9 6 v3 h17 v-4 z" fill="#d9d9d9"/><path d="M-19 31 h17" stroke="#050505" stroke-width="1.6"/>' +
      '<path d="M-9 19 l-3 2 M-9 22 l-3 2 M-10 25 l-3 2" stroke="#050505" stroke-width=".9"/>' +
      '<path d="M4 19 h6 l1 7 q7 1 9 6 v3 h-17 v-4 z" fill="#bdbdbd"/><path d="M3 34 h17" stroke="#050505" stroke-width="1.6"/>' +
      '<path d="M10 22 l3 2 M10 25 l3 2 M11 28 l3 2" stroke="#050505" stroke-width=".9"/></g>';
    return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' + out + wires + "</svg>";
  }

  var shots = [];
  function shoot(ev, onGun) {
    var x = ev.clientX, y = ev.clientY;
    fire();
    if (onGun) {                       // стреляли из ствола — пуля уходит вправо-вверх, в «стену»
      var gr = document.querySelector(".ghglock").getBoundingClientRect();
      x = Math.min(window.innerWidth - 24, gr.right - 10 + Math.random() * 20);
      y = gr.top - 40 - Math.random() * 90;
    }
    if (x == null) { var r = ev.target.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2; }
    try { var tg = window.Telegram && window.Telegram.WebApp; if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred("heavy"); } catch (e) {}
    // вспышка
    var f = document.createElement("div");
    f.className = "ghflash";
    f.style.setProperty("--x", x + "px"); f.style.setProperty("--y", y + "px");
    document.body.appendChild(f);
    setTimeout(function () { f.remove(); }, 380);
    // пробоина остаётся там, куда попал (прокручивается вместе со страницей)
    var b = document.createElement("i");
    b.className = "ghshot";
    b.style.left = (x + window.scrollX) + "px"; b.style.top = (y + window.scrollY) + "px";
    b.style.setProperty("--r", Math.round(Math.random() * 360) + "deg");
    b.innerHTML = hole();
    document.body.appendChild(b);
    shots.push(b);
    if (shots.length > 6) shots.shift().remove();
    if (reduce) return;
    var hero = document.querySelector(".hero");
    if (hero) { hero.classList.remove("is-shake"); void hero.offsetWidth; hero.classList.add("is-shake"); }
  }

  var clock = null;
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function tick() {
    var el = document.getElementById("ghTime");
    if (!el) return;
    var d = new Date();
    el.textContent = pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + String(d.getFullYear()).slice(2) + "  " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  /* выстрел из глока: затвор назад, вспышка у дула, гильза из окна */
  function fire() {
    var g = document.querySelector(".ghglock");
    if (!g) return;
    g.classList.remove("is-fire"); void g.offsetWidth; g.classList.add("is-fire");
    if (reduce) return;
    var c = document.createElement("i");
    c.className = "ghcase";
    c.style.setProperty("--dx", Math.round(40 + Math.random() * 40) + "px");
    c.style.setProperty("--rot", Math.round(300 + Math.random() * 400) + "deg");
    g.appendChild(c);
    setTimeout(function () { c.remove(); }, 900);
  }

  function sync() {
    var on = root.dataset.theme === "ghetto";
    if (on) { build(); if (!clock) clock = setInterval(tick, 1000); }
    if (!on) { shots.forEach(function (s) { s.remove(); }); shots = []; if (clock) { clearInterval(clock); clock = null; } }
  }
  document.addEventListener("click", function (e) {
    if (root.dataset.theme !== "ghetto" || !e.target.closest || !e.target.closest(".ghglock")) return;
    shoot(e, true);
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sync); else sync();
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  window.JGhetto = { shoot: shoot };
})();
