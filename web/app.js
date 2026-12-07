'use strict';
// Carte fedeltà — tutto resta nel telefono (IndexedDB). Funziona uguale sul sito (iPhone)
// e dentro l'app Android, che aggiunge lettore ML Kit, luminosità e condivisione (android.js).

const VERSIONE = '1.0';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const IN_APP = !!window.__android;

const COLORI = ['#E30613', '#E6007E', '#F28C00', '#FFD100', '#78BE20', '#00843D', '#0E5E50',
  '#00A0DF', '#0050AA', '#1B3F94', '#6B3FA0', '#8B5E3C', '#555555', '#111111'];

// ————————————————————————— Archivio —————————————————————————

const archivio = (() => {
  let dbp;
  function apri() {
    if (!dbp) dbp = new Promise((ok, ko) => {
      const r = indexedDB.open('carte-fedelta', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('carte', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    return dbp;
  }
  async function op(modo, fn) {
    const db = await apri();
    return new Promise((ok, ko) => {
      const tx = db.transaction('carte', modo);
      const req = fn(tx.objectStore('carte'));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = () => ko(tx.error);
    });
  }
  return {
    tutte: () => op('readonly', s => s.getAll()),
    salva: c => op('readwrite', s => s.put(c)),
    elimina: id => op('readwrite', s => s.delete(id))
  };
})();

const IMP_KEY = 'carte.impostazioni';
const imp = Object.assign({ avvio: true, apri: true, paese: '' }, JSON.parse(localStorage.getItem(IMP_KEY) || '{}'));
const salvaImp = () => localStorage.setItem(IMP_KEY, JSON.stringify(imp));

let carte = [];
let filtro = 'tutte';

const catena = id => CATENE.find(c => c.id === id);
const categoria = id => CATEGORIE.find(c => c.id === id) || CATEGORIE[CATEGORIE.length - 1];
const nuovoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ————————————————————————— Utilità —————————————————————————

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function normalizza(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function testoSu(colore) {
  const h = colore.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111111' : '#FFFFFF';
}
function sigla(nome) {
  const p = String(nome).replace(/[^\p{L}\p{N}& ]/gu, ' ').trim().split(/\s+/);
  return (p.length > 1 ? p[0][0] + p[1][0] : p[0].slice(0, 3)).toUpperCase();
}
function distanza(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function metri(d) { return d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'; }

let toastTimer;
function avviso(msg, ms = 2800) {
  const t = $('#avviso');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function conferma(titolo, testo, si = 'Sì', no = 'Annulla') {
  return new Promise(ok => {
    const d = document.createElement('div');
    d.className = 'dialogo';
    d.innerHTML = `<div role="dialog" aria-modal="true"><h3>${esc(titolo)}</h3><p>${esc(testo)}</p>
      <div class="bottoni"><button class="secondario" data-r="0">${esc(no)}</button><button class="primario" data-r="1">${esc(si)}</button></div></div>`;
    d.addEventListener('click', e => {
      const b = e.target.closest('button[data-r]');
      if (b || e.target === d) { d.remove(); ok(b ? b.dataset.r === '1' : false); }
    });
    document.body.append(d);
  });
}

function caricaScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Impossibile caricare ' + src));
    document.head.append(s);
  });
}
let zxingP;
const zxing = () => window.ZXing ? Promise.resolve(window.ZXing) : (zxingP ||= caricaScript('lib/zxing.min.js').then(() => window.ZXing));

// Foto ridotte per non riempire il telefono
function comprimi(file, max = 1200) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Foto non valida')); };
    img.src = url;
  });
}

// ————————————————————————— Fogli (schermate sopra la lista) —————————————————————————

const pila = [];
let statoAttivo = false, ignoraPop = 0;
// Una sola voce nella cronologia finché c'è un foglio aperto: il tasto Indietro lo chiude
function apriFoglio(id, alChiudere) {
  const el = document.getElementById(id);
  el.hidden = false;
  pila.push({ el, alChiudere });
  document.body.classList.add('bloccato');
  if (!statoAttivo) { history.pushState({ foglio: 1 }, ''); statoAttivo = true; }
}
function chiudiFoglio(daStoria = false) {
  const f = pila.pop();
  if (!f) return false;
  f.el.hidden = true;
  if (f.alChiudere) f.alChiudere();
  if (!pila.length) {
    document.body.classList.remove('bloccato');
    // Se subito dopo si apre un altro foglio, la voce nella cronologia resta buona
    if (!daStoria) setTimeout(() => {
      if (!pila.length && statoAttivo) { statoAttivo = false; ignoraPop++; history.back(); }
    }, 0);
  }
  return true;
}
window.addEventListener('popstate', () => {
  if (ignoraPop) { ignoraPop--; return; }
  statoAttivo = false;
  const ing = $('.ingrandita');
  if (ing) ing.remove();
  else chiudiFoglio(true);
  if (pila.length) { history.pushState({ foglio: 1 }, ''); statoAttivo = true; }
});
document.addEventListener('click', e => {
  if (e.target.closest('[data-chiudi]')) chiudiFoglio();
});
// Tasto Indietro dell'app Android
window.__indietro = () => {
  const ing = $('.ingrandita');
  if (ing) { ing.remove(); return true; }
  return chiudiFoglio();
};

// ————————————————————————— Codici a barre —————————————————————————

const JSB = { ean_13: 'EAN13', ean_8: 'EAN8', upc_a: 'UPC', upc_e: 'UPCE', code_128: 'CODE128', code_39: 'CODE39', code_93: 'CODE93', itf: 'ITF', codabar: 'codabar' };
const D2 = ['qr_code', 'data_matrix', 'aztec'];

function checkEAN(cifre) {
  const n = cifre.split('').map(Number), last = n.pop();
  const s = n.reverse().reduce((a, v, i) => a + v * (i % 2 ? 1 : 3), 0);
  return (10 - s % 10) % 10 === last;
}
function formatoAuto(codice) {
  if (/^\d{13}$/.test(codice) && checkEAN(codice)) return 'ean_13';
  if (/^\d{8}$/.test(codice) && checkEAN(codice)) return 'ean_8';
  if (/^\d{12}$/.test(codice) && checkEAN(codice)) return 'upc_a';
  if (codice.length > 40) return 'qr_code';
  return 'code_128';
}
function formatoDi(c) { return !c.formato || c.formato === 'auto' ? formatoAuto(c.codice) : c.formato; }

function numeroLeggibile(codice) {
  return /^\d{9,}$/.test(codice) ? codice.replace(/(\d{4})(?=\d)/g, '$1 ') : codice;
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svgDaMatrice(m) {
  const w = m.getWidth(), h = m.getHeight(), q = 2;
  let d = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m.get(x, y)) d += `M${x + q} ${y + q}h1v1h-1z`;
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w + 2 * q} ${h + 2 * q}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('class', 'd2');
  svg.innerHTML = `<rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/>`;
  return svg;
}

async function disegnaCodice(box, codice, formato) {
  box.innerHTML = '';
  if (!codice || formato === 'nessuno') return false;
  if (D2.includes(formato)) {
    try {
      const Z = await zxing();
      const hints = new Map([[Z.EncodeHintType.MARGIN, 0]]);
      let m;
      if (formato === 'qr_code') m = new Z.QRCodeWriter().encode(codice, Z.BarcodeFormat.QR_CODE, 0, 0, hints);
      else if (formato === 'data_matrix') m = new Z.DataMatrixWriter().encode(codice, Z.BarcodeFormat.DATA_MATRIX, 0, 0, hints);
      else m = new Z.AztecCodeWriter().encode(codice, Z.BarcodeFormat.AZTEC, 0, 0, hints);
      box.append(svgDaMatrice(m));
      return true;
    } catch (e) { console.warn(e); return false; }
  }
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'd1');
  const prova = f => { JsBarcode(svg, codice, { format: f, displayValue: false, margin: 12, height: 100, width: 2, background: '#ffffff', lineColor: '#000000' }); };
  try { prova(JSB[formato] || 'CODE128'); }
  catch (e) { try { prova('CODE128'); } catch (e2) { return false; } }
  // Le barre si allargano a tutta la larghezza mantenendo le proporzioni giuste per i lettori
  const w = svg.getAttribute('width'), h = svg.getAttribute('height');
  svg.setAttribute('viewBox', `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('style');
  box.append(svg);
  return true;
}

// ————————————————————————— Elenco —————————————————————————

function stileTessera(c) {
  const col = c.colore || '#555555';
  return `--c:${col};--t:${c.testo || testoSu(col)}`;
}
function htmlTessera(c, extra = '') {
  return `<button class="tessera" data-id="${esc(c.id)}" style="${stileTessera(c)}">
    ${c.preferita ? '<span class="stella" aria-label="Preferita">★</span>' : ''}
    <b>${esc(c.nome)}</b>
    <span>${c.titolare ? `<span class="chi">${esc(c.titolare)}</span>` : ''}<small>${esc(c.carta || '')}</small>${extra}</span>
  </button>`;
}

function ordina(a, b) {
  return (b.preferita ? 1 : 0) - (a.preferita ? 1 : 0) || (b.usi || 0) - (a.usi || 0) || a.nome.localeCompare(b.nome, 'it');
}

function disegnaFiltri() {
  const conta = {};
  carte.forEach(c => { conta[c.categoria] = (conta[c.categoria] || 0) + 1; });
  const pref = carte.filter(c => c.preferita).length;
  const voci = [['tutte', 'Tutte', carte.length]];
  if (pref) voci.push(['preferite', '★ Preferite', pref]);
  CATEGORIE.forEach(k => { if (conta[k.id]) voci.push([k.id, k.icona + ' ' + k.nome, conta[k.id]]); });
  if (!voci.some(v => v[0] === filtro)) filtro = 'tutte';
  $('#filtri').hidden = carte.length < 2;
  $('#filtri').innerHTML = voci.map(([id, n, k]) =>
    `<button data-f="${id}" aria-pressed="${id === filtro}">${esc(n)}<small>${k}</small></button>`).join('');
}

function disegnaLista() {
  disegnaFiltri();
  const q = normalizza($('#cerca').value);
  const lista = $('#lista');
  if (!carte.length) {
    lista.innerHTML = `<div class="vuoto"><span class="grande-icona">💳</span><b>Nessuna carta per ora</b>
      Tocca <b style="display:inline;font-size:inherit">Aggiungi</b> e inquadra il codice a barre della tua prima carta fedeltà.</div>`;
    return;
  }
  let scelte = carte.filter(c => !q || normalizza([c.nome, c.carta, c.titolare, c.note].join(' ')).includes(q));
  if (filtro === 'preferite') scelte = scelte.filter(c => c.preferita);
  else if (filtro !== 'tutte') scelte = scelte.filter(c => c.categoria === filtro);
  if (!scelte.length) { lista.innerHTML = `<div class="vuoto">Nessuna carta trovata.</div>`; return; }
  const gruppi = CATEGORIE.map(k => [k, scelte.filter(c => c.categoria === k.id).sort(ordina)]).filter(g => g[1].length);
  lista.innerHTML = gruppi.map(([k, cs]) => `<section class="gruppo">
      ${gruppi.length > 1 || filtro === 'tutte' ? `<h3>${k.icona} ${esc(k.nome)}</h3>` : ''}
      <div class="griglia">${cs.map(c => htmlTessera(c)).join('')}</div></section>`).join('');
}

$('#filtri').addEventListener('click', e => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  filtro = b.dataset.f;
  disegnaLista();
});
$('#cerca').addEventListener('input', disegnaLista);
document.addEventListener('click', e => {
  const t = e.target.closest('.tessera[data-id]');
  if (!t || t.closest('.anteprima')) return;
  const c = carte.find(x => x.id === t.dataset.id);
  if (c) mostraCarta(c);
});

// ————————————————————————— Carta a schermo intero —————————————————————————

let inMostra = null, wakeLock = null;

async function tieniAcceso(si) {
  if (IN_APP && window.AndroidApp.schermo) { try { window.AndroidApp.schermo(si); } catch (e) {} return; }
  try {
    if (si && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!si && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}

async function mostraCarta(c, { auto = false } = {}) {
  const giaAperta = pila.length && pila[pila.length - 1].el.id === 'v-mostra';
  inMostra = c;
  const v = $('#v-mostra');
  $('#m-testa').setAttribute('style', stileTessera(c));
  $('#m-nome').textContent = c.nome;
  $('#m-carta').textContent = [c.carta, c.titolare].filter(Boolean).join(' · ');
  $('#m-numero').textContent = numeroLeggibile(c.codice || '');
  $('#m-nota').textContent = c.note || '';
  $('#m-nota').hidden = !c.note;
  $('#m-foto').innerHTML = [c.fronte, c.retro].filter(Boolean).map(f => `<img src="${f}" alt="Foto della carta">`).join('');
  aggiornaPreferita();
  aggiornaLuogo();
  if (!giaAperta) apriFoglio('v-mostra', () => { inMostra = null; tieniAcceso(false); });
  const ok = await disegnaCodice($('#m-codice'), c.codice, formatoDi(c));
  if (!ok && !c.fronte && c.codice && formatoDi(c) !== 'nessuno') avviso('Codice non disegnabile: mostra il numero alla cassa');
  tieniAcceso(true);
  c.usi = (c.usi || 0) + 1;
  c.ultimoUso = Date.now();
  archivio.salva(c);
  if (!auto) imparaLuogo(c, false);
}

function aggiornaPreferita() {
  const b = $('#m-preferita');
  b.innerHTML = `<span>${inMostra.preferita ? '★' : '☆'}</span>${inMostra.preferita ? 'Preferita' : 'Preferita'}`;
  b.setAttribute('aria-pressed', !!inMostra.preferita);
}
function aggiornaLuogo() {
  const n = (inMostra.luoghi || []).length;
  $('#m-luogo').textContent = n ? `📍 La propongo da sola in ${n === 1 ? '1 negozio' : n + ' negozi'}` : '';
}

$('#m-preferita').addEventListener('click', async () => {
  inMostra.preferita = !inMostra.preferita;
  await archivio.salva(inMostra);
  aggiornaPreferita(); disegnaLista();
});
$('#m-modifica').addEventListener('click', () => { const c = inMostra; chiudiFoglio(); apriModulo(c); });
$('#m-qui').addEventListener('click', () => imparaLuogo(inMostra, true));
$('#m-foto').addEventListener('click', e => {
  const img = e.target.closest('img');
  if (!img) return;
  const d = document.createElement('div');
  d.className = 'ingrandita';
  d.innerHTML = `<img src="${img.src}" alt="">`;
  d.addEventListener('click', () => d.remove());
  document.body.append(d);
});
$('#m-numero').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(inMostra.codice); avviso('Numero copiato'); } catch (e) {}
});

// Condividere una carta con un amico o in famiglia: un link che la aggiunge
function linkCarta(c) {
  const dati = { n: c.nome, k: c.carta, g: c.catena, c: c.codice, f: c.formato, o: c.colore, t: c.categoria };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(dati)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'https://sermar73-ux.github.io/carte-fedelta/#carta=' + b64;
}
$('#m-condividi').addEventListener('click', async () => {
  const c = inMostra;
  const url = linkCarta(c);
  const testo = `Carta ${c.nome}${c.carta ? ' (' + c.carta + ')' : ''}: ${c.codice}\nAggiungila alle tue carte: ${url}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Carta ' + c.nome, text: testo });
    else { await navigator.clipboard.writeText(testo); avviso('Link copiato: incollalo dove vuoi'); }
  } catch (e) {}
});

async function riceviLink() {
  const m = location.hash.match(/carta=([A-Za-z0-9_-]+)/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const d = JSON.parse(decodeURIComponent(escape(atob(b))));
    if (!d.c) return;
    const gia = carte.find(x => x.codice === d.c);
    if (gia) { avviso('Hai già questa carta'); mostraCarta(gia); return; }
    if (!await conferma('Aggiungere la carta?', `${d.n}${d.k ? ' — ' + d.k : ''}\nNumero ${d.c}`, 'Aggiungi')) return;
    const c = { id: nuovoId(), nome: d.n || 'Carta', carta: d.k || '', catena: d.g || '', codice: String(d.c), formato: d.f || 'auto',
      colore: d.o || '#555555', categoria: d.t || 'altro', creata: Date.now(), luoghi: [] };
    await archivio.salva(c);
    carte.push(c); disegnaLista();
    avviso('Carta aggiunta');
  } catch (e) { avviso('Link della carta non valido'); }
}

// ————————————————————————— Nuova carta: scelta del negozio —————————————————————————

function disegnaCatene() {
  const q = normalizza($('#cerca-catena').value);
  $$('#paese button').forEach(b => b.setAttribute('aria-pressed', b.dataset.paese === imp.paese));
  const scelte = CATENE.filter(c => (!imp.paese || c.paesi.includes(imp.paese)) &&
    (!q || normalizza(c.nome + ' ' + c.carta).includes(q)));
  const html = CATEGORIE.map(k => {
    const cs = scelte.filter(c => c.cat === k.id).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    if (!cs.length) return '';
    return `<h3>${k.icona} ${esc(k.nome)}</h3><div class="blocco">${cs.map(c => `
      <button class="riga-catena" data-catena="${c.id}">
        <span class="pastiglia" style="--c:${c.colore};--t:${c.testo || testoSu(c.colore)}">${esc(sigla(c.nome))}</span>
        <span><b>${esc(c.nome)}</b><small>${esc(c.carta)} · ${c.paesi.map(p => p === 'IT' ? '🇮🇹' : '🇨🇭').join(' ')}</small></span>
      </button>`).join('')}</div>`;
  }).join('');
  $('#lista-catene').innerHTML = html || `<p class="aiuto">Non c'è in elenco: usa <b>Altra carta</b>.</p>`;
}
$('#btn-aggiungi').addEventListener('click', () => {
  $('#cerca-catena').value = '';
  disegnaCatene();
  apriFoglio('v-scegli');
  $('.foglio-corpo', $('#v-scegli')).scrollTop = 0;
});
$('#cerca-catena').addEventListener('input', disegnaCatene);
$('#paese').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  imp.paese = b.dataset.paese; salvaImp(); disegnaCatene();
});
$('#lista-catene').addEventListener('click', e => {
  const b = e.target.closest('[data-catena]');
  if (!b) return;
  const k = catena(b.dataset.catena);
  chiudiFoglio();
  apriModulo(null, { nome: k.nome, carta: k.carta, catena: k.id, categoria: k.cat, colore: k.colore, testo: k.testo });
});
$('#btn-altra').addEventListener('click', () => {
  chiudiFoglio();
  apriModulo(null, { nome: '', carta: '', catena: '', categoria: 'super', colore: COLORI[6] });
});

// ————————————————————————— Modulo della carta —————————————————————————

let bozza = null, inModifica = null;

$('#f-categoria').innerHTML = CATEGORIE.map(k => `<option value="${k.id}">${k.icona} ${esc(k.nome)}</option>`).join('');

function apriModulo(c, base) {
  inModifica = c;
  bozza = c ? { ...c, luoghi: [...(c.luoghi || [])] } : { id: nuovoId(), formato: 'auto', codice: '', luoghi: [], creata: Date.now(), ...base };
  $('#f-titolo').textContent = c ? 'Modifica carta' : 'Nuova carta';
  $('#f-codice').value = bozza.codice || '';
  $('#f-formato').value = bozza.formato || 'auto';
  $('#f-nome').value = bozza.nome || '';
  $('#f-carta').value = bozza.carta || '';
  $('#f-categoria').value = bozza.categoria || 'altro';
  $('#f-titolare').value = bozza.titolare || '';
  $('#f-note').value = bozza.note || '';
  $('#f-elimina').hidden = !c;
  disegnaColori();
  disegnaFoto();
  disegnaLuoghi();
  aggiornaAnteprima();
  apriFoglio('v-modulo');
  $('.foglio-corpo', $('#v-modulo')).scrollTop = 0;
  if (!c && !bozza.nome) setTimeout(() => $('#f-nome').focus(), 200);
}

function leggiModulo() {
  bozza.codice = $('#f-codice').value.trim();
  bozza.formato = $('#f-formato').value;
  bozza.nome = $('#f-nome').value.trim();
  bozza.carta = $('#f-carta').value.trim();
  bozza.categoria = $('#f-categoria').value;
  bozza.titolare = $('#f-titolare').value.trim();
  bozza.note = $('#f-note').value.trim();
}

let anteprimaTimer;
function aggiornaAnteprima() {
  leggiModulo();
  $('#f-anteprima').innerHTML = htmlTessera({ ...bozza, nome: bozza.nome || 'Nome negozio' });
  clearTimeout(anteprimaTimer);
  anteprimaTimer = setTimeout(() => disegnaCodice($('#f-codice-vista'), bozza.codice, formatoDi(bozza)), 150);
}
['#f-codice', '#f-formato', '#f-nome', '#f-carta', '#f-titolare'].forEach(s => $(s).addEventListener('input', aggiornaAnteprima));
$('#f-formato').addEventListener('change', aggiornaAnteprima);

function disegnaColori() {
  const lista = COLORI.includes(bozza.colore) ? COLORI : [bozza.colore, ...COLORI];
  $('#f-colori').innerHTML = lista.map(c =>
    `<button type="button" role="radio" style="--c:${c}" data-c="${c}" aria-checked="${c === bozza.colore}" aria-label="Colore ${c}"></button>`).join('');
}
$('#f-colori').addEventListener('click', e => {
  const b = e.target.closest('[data-c]');
  if (!b) return;
  bozza.colore = b.dataset.c;
  bozza.testo = null;
  disegnaColori(); aggiornaAnteprima();
});

function disegnaFoto() {
  [['fronte', '#f-fronte-box'], ['retro', '#f-retro-box']].forEach(([k, s]) => {
    const box = $(s);
    box.classList.toggle('piena', !!bozza[k]);
    box.style.backgroundImage = bozza[k] ? `url(${bozza[k]})` : '';
    $('.togli', box)?.remove();
    if (bozza[k]) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'togli'; x.textContent = '✕'; x.setAttribute('aria-label', 'Togli la foto');
      x.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); bozza[k] = null; disegnaFoto(); });
      box.append(x);
    }
  });
}
[['#f-fronte', 'fronte'], ['#f-retro', 'retro']].forEach(([s, k]) => $(s).addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { bozza[k] = await comprimi(f); disegnaFoto(); } catch (err) { avviso(err.message); }
}));

function disegnaLuoghi() {
  const n = (bozza.luoghi || []).length;
  $('#f-luoghi-box').hidden = !n;
  $('#f-luoghi').textContent = n ? `L'app propone questa carta da sola in ${n === 1 ? '1 negozio' : n + ' negozi'} dove l'hai già usata.` : '';
}
$('#f-dimentica').addEventListener('click', () => { bozza.luoghi = []; disegnaLuoghi(); avviso('Negozi dimenticati: salva per confermare'); });

$('#f-scansiona').addEventListener('click', async () => {
  const r = await scansiona();
  if (!r) return;
  $('#f-codice').value = r.codice;
  $('#f-formato').value = r.formato in JSB || D2.includes(r.formato) ? r.formato : 'auto';
  aggiornaAnteprima();
  avviso('Codice letto ✓');
});

$('#f-salva').addEventListener('click', salvaModulo);
$('#modulo').addEventListener('submit', e => { e.preventDefault(); salvaModulo(); });
async function salvaModulo() {
  leggiModulo();
  if (!bozza.nome) { avviso('Scrivi il nome del negozio'); $('#f-nome').focus(); return; }
  if (!bozza.codice && !bozza.fronte) { avviso('Inquadra il codice, scrivi il numero o aggiungi una foto'); return; }
  if (bozza.formato === 'auto') bozza.formato = bozza.codice ? formatoAuto(bozza.codice) : 'nessuno';
  const c = bozza;
  await archivio.salva(c);
  const i = carte.findIndex(x => x.id === c.id);
  if (i >= 0) carte[i] = c; else carte.push(c);
  chiudiFoglio();
  disegnaLista();
  avviso(inModifica ? 'Carta aggiornata' : 'Carta salvata');
}
$('#f-elimina').addEventListener('click', async () => {
  if (!await conferma('Eliminare la carta?', `${bozza.nome}: non si potrà recuperare, a meno di avere una copia.`, 'Elimina')) return;
  await archivio.elimina(bozza.id);
  carte = carte.filter(x => x.id !== bozza.id);
  chiudiFoglio();
  disegnaLista();
  avviso('Carta eliminata');
});

// ————————————————————————— Lettore di codici —————————————————————————

let flusso = null, giro = null, risolvi = null;

function fermaLettore() {
  if (giro) clearTimeout(giro);
  giro = null;
  if (flusso) flusso.getTracks().forEach(t => t.stop());
  flusso = null;
  $('#s-video').srcObject = null;
}

async function lettoreZXing() {
  const Z = await zxing();
  const hints = new Map();
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E,
    Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_93, Z.BarcodeFormat.ITF, Z.BarcodeFormat.CODABAR,
    Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.AZTEC, Z.BarcodeFormat.PDF_417]);
  const reader = new Z.MultiFormatReader();
  reader.setHints(hints);
  return canvas => {
    try {
      const lum = new Z.HTMLCanvasElementLuminanceSource(canvas);
      const r = reader.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(lum)));
      return { codice: r.getText(), formato: String(Z.BarcodeFormat[r.getBarcodeFormat()]).toLowerCase().replace('pdf_417', 'pdf417') };
    } catch (e) { return null; }
  };
}

let rilevatore;
async function leggiDa(sorgente, lw, lh, ritaglia) {
  if ('BarcodeDetector' in window) {
    rilevatore ||= new BarcodeDetector();
    const r = await rilevatore.detect(sorgente);
    return r.length ? { codice: r[0].rawValue, formato: r[0].format } : null;
  }
  const leggi = await (leggiDa.z ||= lettoreZXing());
  const c = leggiDa.c ||= document.createElement('canvas');
  // Prima la zona del mirino, poi l'immagine intera
  const prove = ritaglia ? [[lw * 0.08, lh * 0.25, lw * 0.84, lh * 0.5], [0, 0, lw, lh]] : [[0, 0, lw, lh]];
  for (const [x, y, w, h] of prove) {
    const k = Math.min(1, 1280 / w);
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(sorgente, x, y, w, h, 0, 0, c.width, c.height);
    const r = leggi(c);
    if (r) return r;
  }
  return null;
}

function scansiona() {
  return new Promise(async ok => {
    risolvi = ok;
    apriFoglio('v-scanner', () => { fermaLettore(); const r = risolvi; risolvi = null; if (r) r(null); });
    const video = $('#s-video');
    try {
      flusso = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch (e) {
      avviso('Fotocamera non disponibile: usa "Da una foto" o scrivi il numero', 4000);
      return;
    }
    if (!risolvi) { fermaLettore(); return; }
    video.srcObject = flusso;
    await video.play().catch(() => {});
    const ciclo = async () => {
      if (!flusso) return;
      try {
        if (video.videoWidth) {
          const r = await leggiDa(video, video.videoWidth, video.videoHeight, true);
          if (r && risolvi) return trovato(r);
        }
      } catch (e) { console.warn(e); }
      if (flusso) giro = setTimeout(ciclo, 180);
    };
    ciclo();
  });
}
function trovato(r) {
  if (navigator.vibrate) navigator.vibrate(60);
  const f = risolvi; risolvi = null;
  chiudiFoglio();
  f(r);
}
$('#s-foto').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const r = await leggiDa(img, img.width, img.height, false);
    if (r && risolvi) trovato(r);
    else avviso('Nessun codice trovato nella foto: riprova più vicino', 3500);
  } catch (err) { avviso('Foto non leggibile'); }
});

// ————————————————————————— Dove sono: la carta del negozio —————————————————————————

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const RAGGIO = 220;          // metri in cui cercare i negozi sulla mappa
const VICINO_MEMO = 90;      // un negozio ricordato vale se sei entro questa distanza (più l'incertezza del GPS)
const APRI_SUBITO = 110;     // apertura automatica solo se il negozio è proprio qui
let ultimaPos = null;

function posizione() {
  return new Promise((ok, ko) => {
    if (!navigator.geolocation) return ko(new Error('Posizione non disponibile'));
    navigator.geolocation.getCurrentPosition(
      p => { ultimaPos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() }; ok(ultimaPos); },
      e => ko(new Error(e.code === 1 ? 'Permesso della posizione negato' : 'Posizione non trovata')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
}

async function negoziVicini(p) {
  const chiave = 'osm:' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  try {
    const c = JSON.parse(localStorage.getItem(chiave) || 'null');
    if (c && Date.now() - c.t < 14 * 864e5) return c;
  } catch (e) {}
  const r = RAGGIO + 120;
  const q = `[out:json][timeout:20];(nwr(around:${r},${p.lat},${p.lon})[shop];nwr(around:${r},${p.lat},${p.lon})[amenity~"^(fuel|pharmacy)$"];);out center tags;` +
    `is_in(${p.lat},${p.lon})->.a;area.a["ISO3166-1"][admin_level=2];out tags;`;
  let ultimoErrore;
  for (const url of OVERPASS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ctrl.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const j = await res.json();
      const paese = (j.elements.find(e => e.type === 'area') || { tags: {} }).tags['ISO3166-1'] || '';
      const negozi = j.elements.filter(e => e.type !== 'area').map(e => {
        const t = e.tags || {};
        return { n: t.name || '', b: t.brand || '', o: t.operator || '', lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon };
      }).filter(n => n.lat && (n.n || n.b));
      const dati = { t: Date.now(), paese, negozi };
      try { localStorage.setItem(chiave, JSON.stringify(dati)); } catch (e) { pulisciCache(); }
      return dati;
    } catch (e) { ultimoErrore = e; }
    finally { clearTimeout(timer); }
  }
  throw ultimoErrore || new Error('Mappa non raggiungibile');
}
function pulisciCache() {
  Object.keys(localStorage).filter(k => k.startsWith('osm:')).forEach(k => localStorage.removeItem(k));
}

function corrisponde(c, negozio, paese) {
  const nomi = [negozio.b, negozio.n, negozio.o].map(normalizza).filter(Boolean);
  const k = catena(c.catena);
  if (k) {
    if (paese && !k.paesi.includes(paese)) return false;
    if (k.m.some(m => { const re = new RegExp(m); return nomi.some(n => re.test(n)); })) return true;
  }
  const mio = normalizza(c.nome);
  return mio.length >= 3 && nomi.some(n => n.startsWith(mio) || (mio.length >= 5 && n.includes(mio)));
}

async function trovaVicine(p, { mappa = true } = {}) {
  const trovate = new Map();
  const metti = (c, d, negozio, fonte) => {
    const g = trovate.get(c.id);
    if (!g || d < g.d) trovate.set(c.id, { c, d, negozio, fonte });
  };
  const tolleranza = VICINO_MEMO + Math.min(p.acc || 0, 120) / 2;
  carte.forEach(c => (c.luoghi || []).forEach(l => {
    const d = distanza(p, l);
    if (d <= tolleranza) metti(c, d, l.n || '', 'memo');
  }));
  let errore = null;
  if (mappa) {
    try {
      const { paese, negozi } = await negoziVicini(p);
      negozi.forEach(n => {
        const d = distanza(p, n);
        if (d > RAGGIO + Math.min(p.acc || 0, 150) / 2) return;
        carte.forEach(c => { if (corrisponde(c, n, paese)) metti(c, d, n.n || n.b, 'mappa'); });
      });
    } catch (e) { errore = e; }
  }
  const lista = [...trovate.values()].sort((a, b) => (a.fonte === 'memo' ? 0 : 1) - (b.fonte === 'memo' ? 0 : 1) || a.d - b.d);
  return { lista, errore };
}

let cercando = false, ultimaRicerca = 0;
async function doveSono(manuale) {
  if (cercando) return;
  if (!carte.length) { if (manuale) avviso('Aggiungi prima qualche carta'); return; }
  cercando = true; ultimaRicerca = Date.now();
  const btn = $('#btn-dove');
  btn.classList.add('cerca-in-corso');
  try {
    const p = await posizione();
    const { lista, errore } = await trovaVicine(p);
    mostraVicine(lista, manuale);
    if (!lista.length && manuale) {
      avviso(errore ? 'Senza internet riconosco solo i negozi dove hai già usato una carta' : 'Nessun negozio delle tue carte qui vicino', 3500);
    }
    if (lista.length && !manuale && imp.apri && !pila.length) apriAutomatica(lista);
  } catch (e) {
    if (manuale) avviso(e.message + (e.message.includes('negato') ? ': attivala nelle impostazioni del telefono' : ''), 4000);
  } finally {
    cercando = false;
    btn.classList.remove('cerca-in-corso');
  }
}

function apriAutomatica(lista) {
  const [primo, secondo] = lista;
  const vicino = primo.fonte === 'memo' || primo.d <= APRI_SUBITO;
  const chiaro = !secondo || (secondo.d > primo.d * 2.5 && secondo.fonte !== 'memo') || (primo.fonte === 'memo' && secondo.fonte !== 'memo');
  if (!vicino || !chiaro) return;
  const memo = JSON.parse(sessionStorage.getItem('aperta') || '{}');
  if (memo.id === primo.c.id && Date.now() - memo.t < 30 * 60e3) return;   // non riaprirla di continuo
  sessionStorage.setItem('aperta', JSON.stringify({ id: primo.c.id, t: Date.now() }));
  mostraCarta(primo.c, { auto: true });
}

function mostraVicine(lista, manuale) {
  const box = $('#vicino');
  if (!lista.length) { box.hidden = true; return; }
  const negozio = lista[0].negozio;
  box.innerHTML = `<div class="titolo">📍<span>${lista.length === 1 && negozio ? 'Sei da <b>' + esc(negozio) + '</b>' : 'Negozi qui vicino'}</span>
      <button aria-label="Nascondi">✕</button></div>
    <div class="griglia">${lista.slice(0, 6).map(v => htmlTessera(v.c,
      `<span class="dist">${v.fonte === 'memo' ? 'Già usata qui' : metri(v.d)}</span>`)).join('')}</div>`;
  box.hidden = false;
  $('.titolo button', box).onclick = () => { box.hidden = true; };
  if (manuale) window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Quando mostri una carta in un negozio, l'app se lo ricorda.
// Automaticamente solo se c'è davvero un negozio di quella catena lì (così non impara casa tua);
// con "Sono qui" lo ricorda sempre.
async function imparaLuogo(c, aMano) {
  try {
    let p = ultimaPos && Date.now() - ultimaPos.t < 3 * 60e3 ? ultimaPos : null;
    if (!p) {
      if (!aMano) {
        // Senza permesso già dato non si chiede nulla: si impara solo in silenzio
        if (IN_APP) { if (!window.AndroidApp.posizioneConcessa()) return; }
        else {
          const perm = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
          if (!perm || perm.state !== 'granted') return;
        }
      }
      if (aMano) avviso('Cerco la posizione…');
      p = await posizione();
    }
    if (aMano && p.acc > 250) { avviso('Posizione troppo imprecisa, riprova tra poco'); return; }
    let nome = '';
    if (!aMano) {
      if (p.acc > 150) return;
      const { negozi, paese } = await negoziVicini(p);
      const qui = negozi.filter(n => distanza(p, n) <= 160 && corrisponde(c, n, paese));
      if (!qui.length) return;
      nome = qui[0].n || qui[0].b;
    }
    c.luoghi ||= [];
    if (c.luoghi.some(l => distanza(p, l) < 60)) { if (aMano) avviso('Questo negozio lo conosco già ✓'); return; }
    c.luoghi.push({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), n: nome, t: Date.now() });
    if (c.luoghi.length > 40) c.luoghi.shift();
    await archivio.salva(c);
    if (inMostra === c) aggiornaLuogo();
    if (aMano) avviso('Ricordato: qui ti proporrò questa carta 📍');
  } catch (e) {
    if (aMano) avviso(e.message);
  }
}

$('#btn-dove').addEventListener('click', () => doveSono(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && imp.avvio && !pila.length && Date.now() - ultimaRicerca > 2 * 60e3) doveSono(false);
});

// ————————————————————————— Impostazioni e copia —————————————————————————

$('#btn-impostazioni').addEventListener('click', () => {
  $('#i-avvio').checked = imp.avvio;
  $('#i-apri').checked = imp.apri;
  const u = localStorage.getItem('carte.ultimaCopia');
  $('#i-ultima').textContent = u ? 'Ultima copia: ' + new Date(+u).toLocaleDateString('it-IT') : '';
  $('#i-versione').textContent = `Carte fedeltà ${VERSIONE} · ${carte.length} carte${IN_APP ? ' · app Android' : ''}`;
  apriFoglio('v-impostazioni');
});
$('#i-avvio').addEventListener('change', e => { imp.avvio = e.target.checked; salvaImp(); });
$('#i-apri').addEventListener('change', e => { imp.apri = e.target.checked; salvaImp(); });

$('#i-esporta').addEventListener('click', async () => {
  const dati = JSON.stringify({ app: 'carte-fedelta', versione: 1, data: new Date().toISOString(), carte }, null, 1);
  const nome = `carte-fedelta-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([dati], nome, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Copia delle carte' });
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = nome; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    localStorage.setItem('carte.ultimaCopia', Date.now());
    $('#i-ultima').textContent = 'Ultima copia: oggi';
  } catch (e) { if (e.name !== 'AbortError') avviso('Copia non riuscita'); }
});
$('#i-importa').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const nuove = (j.carte || []).filter(c => c && c.id && c.nome);
    if (!nuove.length) throw new Error();
    let agg = 0;
    for (const c of nuove) {
      const gia = carte.find(x => x.id === c.id || (x.codice && x.codice === c.codice && x.nome === c.nome));
      if (gia) continue;
      await archivio.salva(c); carte.push(c); agg++;
    }
    disegnaLista();
    avviso(agg ? `Aggiunte ${agg} carte` : 'Avevi già tutte queste carte');
  } catch (err) { avviso('File non valido'); }
});

// ————————————————————————— Installazione su iPhone —————————————————————————

function suggerisciInstallazione() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installata = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (IN_APP || installata || localStorage.getItem('carte.noInstalla')) return;
  const box = $('#installa');
  if (ios) box.innerHTML = `<p>📲 <b>Mettila sulla schermata Home:</b> tocca <b>Condividi</b> in Safari e poi <b>Aggiungi alla schermata Home</b>. Si aprirà come un'app.</p><button aria-label="Chiudi">✕</button>`;
  else if (/android/i.test(navigator.userAgent)) box.innerHTML = `<p>📲 Su Android c'è l'app vera: <a href="https://github.com/sermar73-ux/carte-fedelta/releases/latest/download/CarteFedelta.apk">scarica l'APK</a>.</p><button aria-label="Chiudi">✕</button>`;
  else return;
  box.hidden = false;
  $('button', box).onclick = () => { box.hidden = true; localStorage.setItem('carte.noInstalla', '1'); };
}

// ————————————————————————— Avvio —————————————————————————

(async function avvio() {
  try { carte = await archivio.tutte(); }
  catch (e) { avviso('Archivio non disponibile in questo browser', 5000); carte = []; }
  disegnaLista();
  suggerisciInstallazione();
  await riceviLink();
  window.addEventListener('hashchange', riceviLink);
  if (imp.avvio && carte.length) doveSono(false);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && !IN_APP && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
