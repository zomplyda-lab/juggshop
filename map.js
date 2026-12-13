/* Карта Златоуста (подложка 2ГИС): зоны, куда не возим, поиск адреса */
(function () {
  "use strict";
  var LEAFLET_JS = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
  var LEAFLET_CSS = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
  var CENTER = [55.1674, 59.6793];
  var VIEWBOX = "59.54,55.24,59.80,55.06"; // запад,север,восток,юг — Златоуст
  var NOMI = "https://nominatim.openstreetmap.org";

  var zones = [];
  var map = null, pin = null, loading = null;

  function norm(s) { return String(s || "").toLowerCase().replace(/ё/g, "е"); }

  function setZones(list) { zones = list || []; }

  /* Зона по тексту адреса */
  function zoneByText(text) {
    var low = norm(text);
    for (var i = 0; i < zones.length; i++) {
      var kw = zones[i].kw || [];
      for (var j = 0; j < kw.length; j++) {
        try { if (new RegExp(kw[j]).test(low)) return zones[i].name; } catch (e) { if (low.indexOf(kw[j]) >= 0) return zones[i].name; }
      }
    }
    return null;
  }

  function dist(a, b, c, d) {
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (c - a) * toR, dLon = (d - b) * toR;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a * toR) * Math.cos(c * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  /* Зона по координатам */
  function zoneByPoint(lat, lon) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (z.lat != null && z.r && dist(lat, lon, z.lat, z.lon) <= z.r) return z.name;
    }
    return null;
  }

  function loadLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.href = LEAFLET_CSS;
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.src = LEAFLET_JS; s.async = true;
      s.onload = function () { resolve(window.L); };
      s.onerror = function () { loading = null; reject(new Error("map")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function tiles(L) {
    return L.tileLayer("https://tile{s}.maps.2gis.com/tiles?x={x}&y={y}&z={z}&v=1.5&r=g&ts=online_sd",
      { subdomains: "0123", maxZoom: 18, attribution: '<a href="https://2gis.ru/zlatoust" target="_blank" rel="noopener">© 2ГИС</a>' });
  }
  /* Рисует карту в контейнере. onPick(lat, lon) — тап по карте */
  function init(el, onPick) {
    return loadLeaflet().then(function (L) {
      if (map) { setTimeout(function () { map.invalidateSize(); }, 60); return map; }
      map = L.map(el, { zoomControl: false, attributionControl: true, tap: true }).setView(CENTER, 12);
      // Подложка 2ГИС; тёмный вид — фильтром из темы (--tile-filter в app.css)
      tiles(L).addTo(map);
      L.control.zoom({ position: "bottomright" }).addTo(map);
      zones.forEach(function (z) {
        if (z.lat == null || !z.r) return;
        L.circle([z.lat, z.lon], { radius: z.r, color: "#ff3b4a", weight: 1.5, fillColor: "#ff3b4a", fillOpacity: 0.22 })
          .addTo(map)
          .bindTooltip("Не возим: " + z.name, { direction: "center", className: "ztip", permanent: true });
      });
      map.on("click", function (e) { if (onPick) onPick(e.latlng.lat, e.latlng.lng); });
      setTimeout(function () { map.invalidateSize(); }, 80);
      return map;
    });
  }

  function setPin(lat, lon, zoom) {
    if (!map || !window.L) return;
    var icon = window.L.divIcon({ className: "jpin", html: "<span></span>", iconSize: [26, 26], iconAnchor: [13, 26] });
    if (!pin) pin = window.L.marker([lat, lon], { icon: icon }).addTo(map);
    else pin.setLatLng([lat, lon]);
    map.setView([lat, lon], zoom || Math.max(map.getZoom(), 15), { animate: true });
  }

  /* Ищет адрес в Златоусте. Возвращает {status:'house'|'street'|'none', lat, lon, label} */
  var ABBR = [[/(^|[\s,])ул\.?\s+/gi, "$1улица "], [/(^|[\s,])пр-?т\.?\s+/gi, "$1проспект "], [/(^|[\s,])пр\.\s*/gi, "$1проспект "],
    [/(^|[\s,])просп\.?\s+/gi, "$1проспект "], [/(^|[\s,])пер\.?\s+/gi, "$1переулок "], [/(^|[\s,])пл\.?\s+/gi, "$1площадь "],
    [/(^|[\s,])б-р\.?\s+/gi, "$1бульвар "], [/(^|[\s,])мкр\.?\s+/gi, "$1микрорайон "], [/(^|[\s,])д\.\s*(\d)/gi, "$1$2"]];
  function cleanAddr(text) {
    return text.replace(/[,\s]*(кв|квартира|подъезд|под|эт|этаж|домофон)\.?\s*\d+.*$/i, "").replace(/\s+/g, " ").trim();
  }
  function variants(text) {
    var base = cleanAddr(text), full = base;
    ABBR.forEach(function (r) { full = full.replace(r[0], r[1]); });
    var bare = full.replace(/(^|[\s,])(улица|проспект|переулок|площадь|бульвар|микрорайон|им\.|имени)\s+/gi, "$1").replace(/\s+/g, " ").trim();
    var out = [];
    [full, base, bare].forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
    return out;
  }
  function geocodeOne(q) {
    var url = NOMI + "/search?format=jsonv2&addressdetails=1&limit=1&accept-language=ru&bounded=1&viewbox=" + VIEWBOX +
      "&q=" + encodeURIComponent(q + ", Златоуст");
    return fetch(url, { headers: { "Accept": "application/json" } }).then(function (r) { return r.json(); });
  }
  function geocode(text) {
    var qs = variants(text), i = 0, street = null;
    function next() {
      if (i >= qs.length) return street || { status: "none" };
      return geocodeOne(qs[i++]).then(function (j) {
        if (j && j.length) {
          var x = j[0], a = x.address || {};
          var label = [a.road || a.pedestrian || a.neighbourhood || "", a.house_number || ""].filter(Boolean).join(", ");
          var res = { status: a.house_number ? "house" : "street", lat: +x.lat, lon: +x.lon, label: label || x.display_name };
          if (res.status === "house") return res;
          if (!street) street = res;
        }
        return next();
      });
    }
    return next();
  }

  function reverse(lat, lon) {
    var url = NOMI + "/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=ru&lat=" + lat + "&lon=" + lon;
    return fetch(url).then(function (r) { return r.json(); }).then(function (x) {
      var a = (x && x.address) || {};
      var city = a.city || a.town || a.village || "";
      var label = [a.road || a.pedestrian || a.suburb || a.neighbourhood || "", a.house_number || ""].filter(Boolean).join(", ");
      return { label: label, city: city, suburb: a.suburb || a.neighbourhood || "" };
    });
  }

  /* Ссылка «открыть адрес в 2ГИС» — для курьера и админа */
  function gisLink(addr, geo) {
    if (geo && geo.length === 2) return "https://2gis.ru/zlatoust/geo/" + (+geo[1]).toFixed(6) + "%2C" + (+geo[0]).toFixed(6);
    return "https://2gis.ru/zlatoust/search/" + encodeURIComponent(String(addr || "").replace(/[,\s]*(кв|квартира|подъезд|эт|этаж)\.?\s*\d+.*$/i, ""));
  }

  window.JMap = { gisLink: gisLink, setZones: setZones, zoneByText: zoneByText, zoneByPoint: zoneByPoint, init: init, setPin: setPin,
    geocode: geocode, reverse: reverse, loadLeaflet: loadLeaflet, tiles: tiles, zones: function () { return zones; } };
})();
