/* Распаковка raw DEFLATE (для старых телефонов без DecompressionStream). По мотивам puff.c */
(function (root) {
  "use strict";
  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
    4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function inflateRaw(src) {
    var pos = 0, bitbuf = 0, bitcnt = 0, out = [];
    function bits(n) {
      while (bitcnt < n) {
        if (pos >= src.length) throw new Error("inflate: eof");
        bitbuf |= src[pos++] << bitcnt;
        bitcnt += 8;
      }
      var v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return v;
    }
    function build(lengths) {
      var counts = new Uint16Array(16), offs = new Uint16Array(16), i;
      for (i = 0; i < lengths.length; i++) counts[lengths[i]]++;
      counts[0] = 0;
      for (i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
      var symbols = new Uint16Array(lengths.length);
      for (i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
      return { counts: counts, symbols: symbols };
    }
    function decode(h) {
      var code = 0, first = 0, index = 0;
      for (var len = 1; len < 16; len++) {
        code |= bits(1);
        var count = h.counts[len];
        if (code - count < first) return h.symbols[index + (code - first)];
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
      }
      throw new Error("inflate: bad code");
    }
    function codes(lit, dist) {
      for (;;) {
        var sym = decode(lit);
        if (sym < 256) out.push(sym);
        else if (sym === 256) return;
        else {
          sym -= 257;
          var len = LBASE[sym] + bits(LEXT[sym]);
          var ds = decode(dist);
          var d = DBASE[ds] + bits(DEXT[ds]);
          var start = out.length - d;
          for (var k = 0; k < len; k++) out.push(out[start + k]);
        }
      }
    }
    var fixedLit = null, fixedDist = null, last;
    do {
      last = bits(1);
      var type = bits(2), i;
      if (type === 0) {
        bitbuf = 0; bitcnt = 0;
        var n = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        for (i = 0; i < n; i++) out.push(src[pos++]);
      } else if (type === 1) {
        if (!fixedLit) {
          var l = [];
          for (i = 0; i < 144; i++) l.push(8);
          for (; i < 256; i++) l.push(9);
          for (; i < 280; i++) l.push(7);
          for (; i < 288; i++) l.push(8);
          fixedLit = build(l);
          var dl = [];
          for (i = 0; i < 30; i++) dl.push(5);
          fixedDist = build(dl);
        }
        codes(fixedLit, fixedDist);
      } else if (type === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        var cl = new Array(19);
        for (i = 0; i < 19; i++) cl[i] = 0;
        for (i = 0; i < hclen; i++) cl[ORDER[i]] = bits(3);
        var clh = build(cl), lengths = [];
        while (lengths.length < hlit + hdist) {
          var sym = decode(clh);
          if (sym < 16) lengths.push(sym);
          else {
            var rep = 0, val = 0;
            if (sym === 16) { val = lengths[lengths.length - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            while (rep--) lengths.push(val);
          }
        }
        codes(build(lengths.slice(0, hlit)), build(lengths.slice(hlit)));
      } else throw new Error("inflate: bad block");
    } while (!last);
    return new Uint8Array(out);
  }

  function b64urlToBytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  /* Возвращает Promise<object> из параметра d (base64url + raw deflate + JSON) */
  function unpackData(d) {
    var bytes = b64urlToBytes(d);
    function finish(u8) { return JSON.parse(new TextDecoder("utf-8").decode(u8)); }
    if (typeof DecompressionStream === "function") {
      try {
        var ds = new DecompressionStream("deflate-raw");
        var stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Response(stream).arrayBuffer().then(function (buf) { return finish(new Uint8Array(buf)); })
          .catch(function () { return finish(inflateRaw(bytes)); });
      } catch (e) { /* падаем на ручную распаковку */ }
    }
    return Promise.resolve().then(function () { return finish(inflateRaw(bytes)); });
  }

  root.JInflate = { inflateRaw: inflateRaw, unpackData: unpackData, b64urlToBytes: b64urlToBytes };
  if (typeof module !== "undefined") module.exports = root.JInflate;
})(typeof window !== "undefined" ? window : globalThis);
