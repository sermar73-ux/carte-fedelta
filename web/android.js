// Ponte tra la pagina e l'app Android. Sul sito (iPhone, browser) non fa niente.
// Nell'app sostituisce il lettore di codici con ML Kit (veloce e offline),
// la condivisione con quella del telefono e alza la luminosità quando mostri una carta.
(function () {
  var A = window.AndroidApp;
  if (!A || window.__android) return;
  window.__android = true;

  var seq = 0, attese = {};
  window.__androidDone = function (id, err, val) {
    var w = attese[id];
    if (!w) return;
    delete attese[id];
    if (err) w.ko(new Error(err)); else w.ok(val);
  };
  function chiedi(avvia) {
    return new Promise(function (ok, ko) {
      var id = 'r' + (++seq);
      attese[id] = { ok: ok, ko: ko };
      try { avvia(id); } catch (e) { delete attese[id]; ko(e); }
    });
  }
  window.__chiediAndroid = chiedi;

  function jpeg(src, max) {
    var w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !h) return null;
    var k = Math.min(1, max / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  }

  // Codici a barre con ML Kit
  function Rilevatore() {}
  Rilevatore.getSupportedFormats = function () {
    return Promise.resolve(['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'codabar', 'itf', 'qr_code', 'data_matrix', 'pdf417', 'aztec']);
  };
  Rilevatore.prototype.detect = function (src) {
    var url = jpeg(src, 1280);
    if (!url) return Promise.resolve([]);
    return chiedi(function (id) { A.leggiCodice(url, id); }).then(function (s) {
      return JSON.parse(s).map(function (b) { return { rawValue: b.v, format: b.f }; });
    });
  };
  window.BarcodeDetector = Rilevatore;

  // Condivisione: testo (link della carta) o file (copia delle carte)
  function base64(blob) {
    return new Promise(function (ok, ko) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { ko(r.error); };
      r.readAsDataURL(blob);
    });
  }
  function definisci(nome, fn) { Object.defineProperty(navigator, nome, { value: fn, configurable: true, writable: true }); }
  definisci('canShare', function (d) { return !!d; });
  definisci('share', function (d) {
    d = d || {};
    if (d.files && d.files.length) {
      var f = d.files[0];
      return base64(f).then(function (b) { A.condividiFile(f.name || 'file', f.type || 'application/octet-stream', b, d.title || ''); });
    }
    A.condividiTesto(String(d.text || d.url || ''), String(d.title || ''));
    return Promise.resolve();
  });
})();
