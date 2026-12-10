'use strict';
// Carte fedeltà — tutto resta nel telefono (IndexedDB). Funziona uguale sul sito (iPhone)
// e dentro l'app Android, che aggiunge lettore ML Kit, luminosità e condivisione (android.js).

const VERSIONE = '1.4';
const SITO = 'https://sermar73-ux.github.io/carte-fedelta/';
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
    salva: c => op('readwrite', s => s.put(c)).finally(sincronizzaApp),
    elimina: id => op('readwrite', s => s.delete(id)).finally(sincronizzaApp)
  };
})();

const IMP_KEY = 'carte.impostazioni';
const imp = Object.assign({ avvio: true, apri: true, paese: '', arrivo: false, loghi: true }, JSON.parse(localStorage.getItem(IMP_KEY) || '{}'));
const salvaImp = () => localStorage.setItem(IMP_KEY, JSON.stringify(imp));

let carte = [];
let filtro = 'tutte';

const catena = id => CATENE.find(c => c.id === id);
// Le carte dello stesso negozio (la tua, quella di tua moglie…) stanno insieme
const chiave = c => c.catena || normalizza(c.nome);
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

function chiediTesto(titolo, valore = '', segnaposto = '') {
  return new Promise(ok => {
    const d = document.createElement('div');
    d.className = 'dialogo';
    d.innerHTML = `<div role="dialog" aria-modal="true"><h3>${esc(titolo)}</h3>
      <form><input class="campo" value="${esc(valore)}" placeholder="${esc(segnaposto)}" enterkeyhint="done">
      <div class="bottoni"><button type="button" class="secondario" data-r="0">Annulla</button><button class="primario">Salva</button></div></form></div>`;
    const fine = v => { d.remove(); ok(v); };
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-r="0"]')) fine(null); });
    $('form', d).addEventListener('submit', e => { e.preventDefault(); fine($('input', d).value); });
    document.body.append(d);
    setTimeout(() => { const i = $('input', d); i.focus(); i.select(); }, 60);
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
// Logo del negozio (immagini libere di Wikimedia Commons, nella cartella loghi/)
const logoDi = id => imp.loghi && id && LOGHI[id] ? 'loghi/' + id + '.webp' : '';
// Se il logo non si carica resta il nome scritto
const LOGO_KO = `onerror="const b=document.createElement('b');b.textContent=this.alt;this.replaceWith(b)"`;
// Il logo che si vede: quello fatto da te dalla foto, altrimenti quello del negozio
const logoCarta = c => imp.loghi ? (c.logo || logoDi(c.catena)) : '';
function mettiLogo(box, c) {
  const l = logoCarta(c);
  box.hidden = !l;
  box.innerHTML = l ? `<img src="${l}" alt="" onerror="this.parentNode.hidden=true">` : '';
}
function htmlTessera(c, extra = '') {
  const nb = buoniAttivi(c).length;
  if (imp.loghi) {
    const col = c.colore || '#555555', logo = logoCarta(c);
    // Su bianco il nome va nel colore del negozio, se si legge; altrimenti scuro
    const inchiostro = testoSu(col) === '#FFFFFF' ? col : '#333333';
    return `<button class="tessera chiara" data-id="${esc(c.id)}" style="${stileTessera(c)};--n:${inchiostro}">
    ${c.preferita ? '<span class="stella" aria-label="Preferita">★</span>' : ''}
    <span class="logo">${logo ? `<img src="${logo}" alt="${esc(c.nome)}" ${LOGO_KO}>` : `<b>${esc(c.nome)}</b>`}</span>
    <span class="fascia"><span><small>${c.titolare ? `<span class="chi">👤 ${esc(c.titolare)}</span> · ` : ''}${esc(c.carta || (logo ? c.nome : 'Carta fedeltà'))}</small>${extra}</span>
      ${nb ? `<span class="badge" aria-label="${nb} buoni">🎟 ${nb}</span>` : ''}</span>
  </button>`;
  }
  return `<button class="tessera" data-id="${esc(c.id)}" style="${stileTessera(c)}">
    ${c.preferita ? '<span class="stella" aria-label="Preferita">★</span>' : ''}
    <b>${esc(c.nome)}</b>
    <span>${c.titolare ? `<span class="chi">👤 ${esc(c.titolare)}</span>` : ''}<small>${esc(c.carta || '')}</small>${extra}</span>
    ${nb ? `<span class="badge" aria-label="${nb} buoni">🎟 ${nb}</span>` : ''}
  </button>`;
}

const punteggio = c => (c.preferita ? 1e6 : 0) + (c.usi || 0);
function ordina(a, b) {
  return punteggio(b) - punteggio(a) || a.nome.localeCompare(b.nome, 'it') || String(a.titolare || '').localeCompare(String(b.titolare || ''), 'it');
}
// Ordine per uso, ma le carte dello stesso negozio una vicina all'altra
function ordinaGruppi(cs) {
  const gruppi = new Map();
  cs.forEach(c => { const k = chiave(c); if (!gruppi.has(k)) gruppi.set(k, []); gruppi.get(k).push(c); });
  return [...gruppi.values()].map(g => g.sort(ordina))
    .sort((a, b) => punteggio(b[0]) - punteggio(a[0]) || a[0].nome.localeCompare(b[0].nome, 'it')).flat();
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
  disegnaScadenze();
  disegnaPromemoria();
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
  const gruppi = CATEGORIE.map(k => [k, ordinaGruppi(scelte.filter(c => c.categoria === k.id))]).filter(g => g[1].length);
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
  $('.mostra-corpo', $('#v-mostra')).scrollTop = 0;
  $('.mostra-azioni', $('#v-mostra')).hidden = !!c.temp;
  $('#m-testa').setAttribute('style', stileTessera(c));
  $('#m-nome').textContent = c.nome;
  mettiLogo($('#m-logo'), c);
  $('#m-carta').textContent = [c.carta, c.titolare].filter(Boolean).join(' · ');
  $('#m-numero').textContent = numeroLeggibile(c.codice || '');
  $('#m-nota').textContent = c.note || '';
  $('#m-nota').hidden = !c.note;
  $('#m-foto').innerHTML = [c.fronte, c.retro].filter(Boolean).map(f => `<img src="${f}" alt="Foto della carta">`).join('');
  aggiornaPreferita();
  aggiornaLuogo();
  disegnaSaldo();
  disegnaFamiglia(c);
  disegnaBuoni(c);
  disegnaSpesa(c);
  if (!giaAperta) apriFoglio('v-mostra', () => { inMostra = null; tieniAcceso(false); });
  const ok = await disegnaCodice($('#m-codice'), c.codice, formatoDi(c));
  if (!ok && !c.fronte && c.codice && formatoDi(c) !== 'nessuno') avviso('Codice non disegnabile: mostra il numero alla cassa');
  tieniAcceso(true);
  if (c.temp) return;
  c.usi = (c.usi || 0) + 1;
  c.ultimoUso = Date.now();
  archivio.salva(c);
  // Anche quando si apre da sola: così la volta dopo l'avviso all'arrivo sa già di questo negozio
  imparaLuogo(c, false);
}

function aggiornaPreferita() {
  const b = $('#m-preferita');
  b.innerHTML = `<span>${inMostra.preferita ? '★' : '☆'}</span>${inMostra.preferita ? 'Preferita' : 'Preferita'}`;
  b.setAttribute('aria-pressed', !!inMostra.preferita);
}
// ——— Punti / saldo ———
function quandoFa(t) {
  if (!t) return '';
  const g = Math.round((oggi0() - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return g <= 0 ? 'aggiornato oggi' : g === 1 ? 'aggiornato ieri' : g < 30 ? `aggiornato ${g} giorni fa`
    : 'aggiornato il ' + new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}
function disegnaSaldo() {
  const c = inMostra, b = $('#m-saldo');
  b.hidden = !!c.temp;
  b.classList.toggle('vuoto', !c.saldo);
  b.innerHTML = c.saldo ? `<b>⭐ ${esc(c.saldo)}</b><small>${esc(quandoFa(c.saldoData))} · tocca per aggiornare</small>`
    : '<small>＋ Segna i punti o il saldo</small>';
}
$('#m-saldo').addEventListener('click', async () => {
  const c = inMostra;
  const v = await chiediTesto('Punti o saldo', c.saldo || '', 'es. 2.350 punti oppure 12,50 CHF');
  if (v === null || v.trim() === (c.saldo || '')) return;
  c.saldo = v.trim();
  c.saldoData = c.saldo ? Date.now() : null;
  await archivio.salva(c);
  disegnaSaldo();
  avviso(c.saldo ? 'Saldo aggiornato' : 'Saldo tolto');
});

function aggiornaLuogo() {
  const n = (inMostra.luoghi || []).length;
  $('#m-luogo').textContent = inMostra.temp ? 'Aperta dal link: per i buoni e le altre funzioni apri l\'app' :
    n ? `📍 La propongo da sola in ${n === 1 ? '1 negozio' : n + ' negozi'}` : '';
}

function disegnaFamiglia(c) {
  const box = $('#m-famiglia');
  const tutte = c.temp ? [] : carte.filter(x => chiave(x) === chiave(c)).sort(ordina);
  if (tutte.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  box.setAttribute('style', stileTessera(c));
  box.innerHTML = `<span>Carte ${esc(c.nome)} di famiglia</span>` + tutte.map(x =>
    `<button data-fam="${esc(x.id)}" aria-pressed="${x.id === c.id}">👤 ${esc(x.titolare || x.carta || x.nome)}</button>`).join('');
}
$('#m-famiglia').addEventListener('click', e => {
  const b = e.target.closest('[data-fam]');
  if (!b || b.getAttribute('aria-pressed') === 'true') return;
  const c = carte.find(x => x.id === b.dataset.fam);
  if (c) mostraCarta(c, { auto: true });
});

// ——— Lista della spesa di "Scadenze alimenti" ———
// Sul sito le due app hanno lo stesso indirizzo e quindi lo stesso archivio; nell'app Android si apre Scadenze.
function listaSpesa() {
  try {
    const d = JSON.parse(localStorage.getItem('casa.v1') || 'null');
    return (d && Array.isArray(d.shop) ? d.shop : []).filter(x => x && !x.done && x.name);
  } catch (e) { return []; }
}
function disegnaSpesa(c) {
  const box = $('#m-spesa');
  const superm = c.categoria === 'super';
  const app = IN_APP && window.AndroidApp.scadenzeInstallata && window.AndroidApp.scadenzeInstallata();
  const lista = IN_APP ? [] : listaSpesa();
  if (!superm || c.temp || (!app && !lista.length)) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<h4>🛒 Lista della spesa</h4>` +
    (lista.length ? `<p>${lista.slice(0, 12).map(x => esc(x.name)).join(', ')}${lista.length > 12 ? '…' : ''}</p>` : '') +
    `<button id="m-apri-spesa">${app ? 'Apri la lista in Scadenze' : 'Apri la lista completa'}</button>`;
  $('#m-apri-spesa').onclick = () => {
    if (app) window.AndroidApp.apriSpesa();
    else window.open('https://sermar73-ux.github.io/scadenze-alimenti/#lista', '_blank');
  };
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
const inB64 = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const daB64 = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
function linkCarta(c) {
  return SITO + '#carta=' + inB64({ n: c.nome, k: c.carta, g: c.catena, c: c.codice, f: c.formato, o: c.colore, t: c.categoria });
}
// Link per l'app Comandi di iPhone: contiene tutto il necessario per mostrare la carta, anche in Safari
function linkComandi(c) {
  return SITO + '#mostra=' + inB64({ n: c.nome, k: c.carta, c: c.codice, f: formatoDi(c), o: c.colore, x: c.testo || undefined, h: c.titolare || undefined });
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
  const h = location.hash;
  const apri = h.match(/apri=([A-Za-z0-9]+)(?:&b=([A-Za-z0-9]+))?/);
  const mostra = h.match(/mostra=([A-Za-z0-9_-]+)/);
  const m = h.match(/carta=([A-Za-z0-9_-]+)/);
  if (!apri && !mostra && !m) return;
  history.replaceState(null, '', location.pathname + location.search);
  while (pila.length) chiudiFoglio(true);
  if (apri) {   // dalle notifiche e dalle scorciatoie dell'app Android
    const c = carte.find(x => x.id === apri[1]);
    if (!c) return;
    const b = apri[2] && (c.buoni || []).find(x => x.id === apri[2]);
    if (b) mostraBuono(c, b); else mostraCarta(c, { auto: true });
    return;
  }
  if (mostra) {   // dall'automazione di Comandi
    try {
      const d = daB64(mostra[1]);
      const mia = carte.find(x => x.codice === d.c && normalizza(x.nome) === normalizza(d.n)) || carte.find(x => x.codice === d.c);
      mostraCarta(mia || { id: 'link', temp: true, nome: d.n || 'Carta', carta: d.k || '', codice: String(d.c || ''), formato: d.f || 'auto',
        colore: d.o || '#555555', testo: d.x, titolare: d.h, categoria: 'altro' });
    } catch (e) { avviso('Link della carta non valido'); }
    return;
  }
  try {
    const d = daB64(m[1]);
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
        ${logoDi(c.id) ? `<span class="pastiglia con-logo"><img src="${logoDi(c.id)}" alt="${esc(sigla(c.nome))}" ${LOGO_KO}></span>`
          : `<span class="pastiglia" style="--c:${c.colore};--t:${c.testo || testoSu(c.colore)}">${esc(sigla(c.nome))}</span>`}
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

let bozza = null, inModifica = null, saldoPrima = '';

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
  $('#f-ingresso').checked = !!bozza.ingresso;
  $('#f-saldo').value = saldoPrima = bozza.saldo || '';
  $('#f-saldo-data').textContent = bozza.saldo ? quandoFa(bozza.saldoData) : 'Scrivilo come vuoi: ti dico io da quanto non lo aggiorni.';
  $('#f-ingresso-box').hidden = !IN_APP;
  $('#f-elimina').hidden = !c;
  $('#f-comandi-box').hidden = IN_APP;
  $('.come', $('#v-modulo')).open = false;
  disegnaColori();
  disegnaFoto();
  disegnaLogo();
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
  bozza.ingresso = $('#f-ingresso').checked;
  bozza.saldo = $('#f-saldo').value.trim();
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
  $('#f-logo-tessera').hidden = !bozza.fronte;
}
// Su Android la foto passa dallo scanner del telefono: trova i bordi della tessera, la raddrizza e la schiarisce.
// Restituisce la foto, null se hai annullato, undefined se lo scanner non c'è (allora si usa la fotocamera normale).
async function scansionaFoto() {
  if (!(IN_APP && window.AndroidApp.scansiona && window.__chiediAndroid)) return undefined;
  try {
    const url = await window.__chiediAndroid(id => window.AndroidApp.scansiona(id));
    return url ? await (await fetch(url)).blob() : null;
  } catch (e) { return undefined; }
}
function collegaFoto(sel, gestore, { scanner = true } = {}) {
  const input = $(sel);
  input.addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) gestore(f);
  });
  if (!scanner) return;
  input.closest('label').addEventListener('click', async e => {
    if (input.dataset.diretto) { delete input.dataset.diretto; return; }
    if (!(IN_APP && window.AndroidApp.scansiona) || e.target.closest('.togli')) return;
    e.preventDefault();
    const foto = await scansionaFoto();
    if (foto) gestore(foto);
    else if (foto === undefined) { input.dataset.diretto = '1'; input.click(); }
  });
}
[['#f-fronte', 'fronte'], ['#f-retro', 'retro']].forEach(([s, k]) => collegaFoto(s, async f => {
  try { bozza[k] = await comprimi(f); disegnaFoto(); } catch (err) { avviso(err.message); }
}));

// ————————————————————————— Logo fatto da te: foto ritagliata, raddrizzata e schiarita —————————————————————————

function disegnaLogo() {
  const negozio = bozza.catena && LOGHI[bozza.catena] ? 'loghi/' + bozza.catena + '.webp' : '';
  const l = bozza.logo || negozio;
  $('#f-logo-vista').innerHTML = l ? `<img src="${l}" alt="">` : `<b>${esc(bozza.nome || 'Nome')}</b>`;
  $('#f-logo-togli').hidden = !bozza.logo;
  $('#f-logo-tessera').hidden = !bozza.fronte;
  $('#f-logo-aiuto').textContent = (bozza.logo ? 'Questo logo l\'hai fatto tu.' + (negozio ? ' Togliendolo torna quello del negozio.' : '')
    : negozio ? 'È il logo del negozio. Se preferisci, puoi usare la foto della tua tessera o dell\'insegna.'
    : 'Senza logo sulla carta compare il nome. Fotografa l\'insegna o la tessera: la ritaglio, la raddrizzo e la schiarisco io.')
    + (imp.loghi ? '' : ' (Ora i loghi sono spenti nelle impostazioni.)');
}
$('#f-logo-togli').addEventListener('click', () => { bozza.logo = null; disegnaLogo(); aggiornaAnteprima(); });
$('#f-logo-tessera').addEventListener('click', () => { if (bozza.fronte) apriRitaglio(bozza.fronte); });
collegaFoto('#f-logo-foto', f => apriRitaglio(f));
collegaFoto('#f-logo-file', f => apriRitaglio(f), { scanner: false });

const R = { orig: null, ruotata: null, quarti: 0, angolo: 0, box: [0, 0, 1, 1], luce: true, livelli: null };

function caricaImmagine(src, max = 1400) {
  return new Promise((ok, ko) => {
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      if (url !== src) URL.revokeObjectURL(url);
      ok(c);
    };
    img.onerror = () => { if (url !== src) URL.revokeObjectURL(url); ko(new Error('Foto non valida')); };
    img.src = url;
  });
}
function tela(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
function piccola(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const c = tela(Math.round(src.width * k), Math.round(src.height * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// La foto girata di quarti di giro e dell'angolo scelto, con gli angoli vuoti bianchi
function ruotata() {
  const o = R.orig, a = (R.quarti * 90 + R.angolo) * Math.PI / 180;
  const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const c = tela(Math.round(o.width * cos + o.height * sin), Math.round(o.width * sin + o.height * cos));
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(a);
  x.drawImage(o, -o.width / 2, -o.height / 2);
  return c;
}

// Di quanto è storta la foto: cerco l'angolo in cui i bordi (della tessera, dell'insegna, delle scritte)
// si mettono meglio in fila, in orizzontale e in verticale
function stimaAngolo(src) {
  const c = piccola(src, 400), w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
  const mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let i = 1; i < w - 1; i++) {
    const p = y * w + i;
    const gx = g[p - w + 1] + 2 * g[p + 1] + g[p + w + 1] - g[p - w - 1] - 2 * g[p - 1] - g[p + w - 1];
    const gy = g[p + w - 1] + 2 * g[p + w] + g[p + w + 1] - g[p - w - 1] - 2 * g[p - w] - g[p - w + 1];
    mag[p] = Math.hypot(gx, gy);
  }
  const ordinati = Float32Array.from(mag).sort();
  const soglia = Math.max(40, ordinati[Math.floor(ordinati.length * 0.93)]);
  const px = [], py = [];
  for (let p = 0; p < w * h; p++) if (mag[p] > soglia) { px.push(p % w - w / 2); py.push(Math.floor(p / w) - h / 2); }
  if (px.length < 200) return 0;
  const passo = Math.max(1, Math.floor(px.length / 15000)), diag = Math.ceil(Math.hypot(w, h)) + 2;
  const punteggio = a => {
    const sn = Math.sin(a * Math.PI / 180), cs = Math.cos(a * Math.PI / 180);
    const righe = new Uint16Array(diag), colonne = new Uint16Array(diag);
    for (let i = 0; i < px.length; i += passo) {
      righe[Math.round(-px[i] * sn + py[i] * cs + diag / 2)]++;
      colonne[Math.round(px[i] * cs + py[i] * sn + diag / 2)]++;
    }
    let t = 0;
    for (let i = 0; i < diag; i++) t += righe[i] * righe[i] + colonne[i] * colonne[i];
    return t;
  };
  let migliore = 0, valore = -1;
  for (let a = -20; a <= 20; a += 0.5) { const v = punteggio(a); if (v > valore) { valore = v; migliore = a; } }
  // Solo se raddrizzando le cose si allineano davvero meglio
  return Math.abs(migliore) >= 1 && valore > punteggio(0) * 1.08 ? -migliore : 0;
}

// Colore dello sfondo: il valore di mezzo lungo i bordi della foto (prima di girarla)
function coloreBordo(src) {
  const c = piccola(src, 220), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const v = [[], [], []];
  const somma = p => { v[0].push(d[p]); v[1].push(d[p + 1]); v[2].push(d[p + 2]); };
  for (let i = 0; i < w; i++) { somma(i * 4); somma(((h - 1) * w + i) * 4); }
  for (let y = 0; y < h; y++) { somma(y * w * 4); somma((y * w + w - 1) * 4); }
  return v.map(x => x.sort((a, b) => a - b)[x.length >> 1]);
}
// Dove sta il soggetto: quello che si stacca dal colore dello sfondo
function trovaContenuto(src, [r, g, b]) {
  const c = piccola(src, 220), w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const col = new Uint16Array(w), riga = new Uint16Array(h);
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const p = (y * w + i) * 4;
    if (d[p] + d[p + 1] + d[p + 2] >= 762) continue;   // angoli bianchi lasciati dalla rotazione
    if (Math.abs(d[p] - r) + Math.abs(d[p + 1] - g) + Math.abs(d[p + 2] - b) > 90) { col[i]++; riga[y]++; }
  }
  const estremi = (v, lung) => {
    const s = Math.max(2, lung * 0.05);   // le righe sottili (bordi della rotazione) non contano
    let a = 0, z = v.length - 1;
    while (a < z && v[a] < s) a++;
    while (z > a && v[z] < s) z--;
    return [a, z + 1];
  };
  const [x0, x1] = estremi(col, h), [y0, y1] = estremi(riga, w);
  let box = [x0 / w, y0 / h, x1 / w, y1 / h];
  const area = (box[2] - box[0]) * (box[3] - box[1]);
  if (area > 0.85 || area < 0.01) box = [0.1, 0.2, 0.9, 0.8];
  const m = 0.012;
  return [Math.max(0, box[0] - m), Math.max(0, box[1] - m), Math.min(1, box[2] + m), Math.min(1, box[3] + m)];
}

// Luce automatica: allarga i toni dal più scuro al più chiaro della zona scelta e schiarisce se è buia
function calcolaLivelli() {
  const rc = R.ruotata, [x0, y0, x1, y1] = R.box;
  const sw = Math.max(1, (x1 - x0) * rc.width), sh = Math.max(1, (y1 - y0) * rc.height);
  const k = Math.min(1, 240 / Math.max(sw, sh));
  const c = tela(Math.round(sw * k), Math.round(sh * k));
  c.getContext('2d').drawImage(rc, x0 * rc.width, y0 * rc.height, sw, sh, 0, 0, c.width, c.height);
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, ist = new Uint32Array(256);
  for (let p = 0; p < d.length; p += 4) ist[Math.round(d[p] * .299 + d[p + 1] * .587 + d[p + 2] * .114)]++;
  const n = d.length / 4;
  let lo = 0, hi = 255, s = 0;
  for (let i = 0; i < 256; i++) { s += ist[i]; if (s >= n * 0.01) { lo = i; break; } }
  s = 0;
  for (let i = 255; i >= 0; i--) { s += ist[i]; if (s >= n * 0.01) { hi = i; break; } }
  if (hi - lo < 30) { lo = 0; hi = 255; }
  let media = 0;
  for (let i = 0; i < 256; i++) media += ist[i] * Math.min(1, Math.max(0, (i - lo) / (hi - lo)));
  media /= n;
  const gamma = media > 0.02 && media < 0.45 ? Math.max(0.55, Math.log(0.5) / Math.log(media)) : 1;
  return { lo, hi, gamma };
}
function applicaLuce(x, w, h, L) {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(Math.min(1, Math.max(0, (i - L.lo) / (L.hi - L.lo))), L.gamma);
  const im = x.getImageData(0, 0, w, h), d = im.data;
  for (let p = 0; p < d.length; p += 4) {
    const r = lut[d[p]], g = lut[d[p + 1]], b = lut[d[p + 2]], m = (r + g + b) / 3;
    d[p] = m + (r - m) * 1.15; d[p + 1] = m + (g - m) * 1.15; d[p + 2] = m + (b - m) * 1.15;   // colori un po' più vivi
  }
  x.putImageData(im, 0, 0);
}

function risultatoRitaglio(max = [420, 200]) {
  const rc = R.ruotata, [x0, y0, x1, y1] = R.box;
  const sx = x0 * rc.width, sy = y0 * rc.height, sw = Math.max(1, (x1 - x0) * rc.width), sh = Math.max(1, (y1 - y0) * rc.height);
  const k = Math.min(1, max[0] / sw, max[1] / sh);
  const c = tela(Math.round(sw * k), Math.round(sh * k)), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(rc, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (R.luce) applicaLuce(x, c.width, c.height, R.livelli);
  return c.toDataURL('image/jpeg', 0.88);
}

function posizionaBox() {
  const [x0, y0, x1, y1] = R.box, b = $('#r-box').style;
  b.left = x0 * 100 + '%'; b.top = y0 * 100 + '%'; b.width = (x1 - x0) * 100 + '%'; b.height = (y1 - y0) * 100 + '%';
}
let anteprimaR;
function anteprimaRitaglio() {
  clearTimeout(anteprimaR);
  anteprimaR = setTimeout(() => {
    R.livelli = calcolaLivelli();
    disegnaVista();
    $('#r-anteprima').innerHTML = `<div class="tessera chiara" style="${stileTessera(bozza)}">
      <span class="logo"><img src="${risultatoRitaglio()}" alt=""></span>
      <span class="fascia"><span><small>${esc(bozza.carta || bozza.nome || 'Carta fedeltà')}</small></span></span></div>`;
  }, 120);
}
function disegnaVista() {
  const rc = R.ruotata, t = $('#r-tela'), k = Math.min(1, 900 / Math.max(rc.width, rc.height));
  t.width = Math.round(rc.width * k); t.height = Math.round(rc.height * k);
  const x = t.getContext('2d');
  x.drawImage(rc, 0, 0, t.width, t.height);
  if (R.luce) applicaLuce(x, t.width, t.height, R.livelli);
}
function rifaiRitaglio(nuovoBox) {
  R.ruotata = ruotata();
  if (nuovoBox) R.box = trovaContenuto(R.ruotata, coloreBordo(R.orig));
  R.livelli = calcolaLivelli();
  disegnaVista();
  posizionaBox();
  anteprimaRitaglio();
}

async function apriRitaglio(src) {
  try { R.orig = await caricaImmagine(src); } catch (e) { avviso(e.message); return; }
  R.quarti = 0; R.luce = true; $('#r-luce').checked = true;
  R.angolo = stimaAngolo(R.orig);
  $('#r-angolo').value = R.angolo;
  $('#r-gradi').textContent = R.angolo ? (R.angolo > 0 ? '+' : '') + R.angolo + '°' : '0°';
  rifaiRitaglio(true);
  apriFoglio('v-ritaglio');
  if (R.angolo) avviso(`Raddrizzata di ${Math.abs(R.angolo)}°`, 2000);
}

let giroAngolo = 0;
$('#r-angolo').addEventListener('input', e => {
  R.angolo = +e.target.value;
  $('#r-gradi').textContent = (R.angolo > 0 ? '+' : '') + R.angolo + '°';
  cancelAnimationFrame(giroAngolo);
  giroAngolo = requestAnimationFrame(() => rifaiRitaglio(false));
});
$('#r-ruota').addEventListener('click', () => { R.quarti = (R.quarti + 1) % 4; rifaiRitaglio(true); });
$('#r-luce').addEventListener('change', e => { R.luce = e.target.checked; rifaiRitaglio(false); });
$('#r-ok').addEventListener('click', () => {
  bozza.logo = risultatoRitaglio();
  chiudiFoglio();
  disegnaLogo();
  aggiornaAnteprima();
  avviso('Logo pronto: ricordati di salvare la carta');
});

// Il riquadro si sposta col dito e si allarga dagli angoli
let trascina = null;
$('#r-box').addEventListener('pointerdown', e => {
  e.preventDefault();
  const r = $('#r-tela').getBoundingClientRect();
  trascina = { m: e.target.dataset.m || 'sposta', x: e.clientX, y: e.clientY, b: [...R.box], w: r.width, h: r.height };
  $('#r-box').setPointerCapture(e.pointerId);
});
$('#r-box').addEventListener('pointermove', e => {
  if (!trascina) return;
  const t = trascina, dx = (e.clientX - t.x) / t.w, dy = (e.clientY - t.y) / t.h, min = 0.06;
  let [x0, y0, x1, y1] = t.b;
  if (t.m === 'sposta') {
    const bw = x1 - x0, bh = y1 - y0;
    x0 = Math.min(Math.max(0, x0 + dx), 1 - bw); y0 = Math.min(Math.max(0, y0 + dy), 1 - bh);
    x1 = x0 + bw; y1 = y0 + bh;
  } else {
    if (t.m.includes('w')) x0 = Math.min(Math.max(0, x0 + dx), x1 - min);
    if (t.m.includes('e')) x1 = Math.max(Math.min(1, x1 + dx), x0 + min);
    if (t.m.includes('n')) y0 = Math.min(Math.max(0, y0 + dy), y1 - min);
    if (t.m.includes('s')) y1 = Math.max(Math.min(1, y1 + dy), y0 + min);
  }
  R.box = [x0, y0, x1, y1];
  posizionaBox();
  anteprimaRitaglio();
});
['pointerup', 'pointercancel'].forEach(t => $('#r-box').addEventListener(t, () => { trascina = null; }));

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
  if (bozza.saldo !== saldoPrima) bozza.saldoData = bozza.saldo ? Date.now() : null;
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
  const chiave = 'osm2:' + p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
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
      const negozi = j.elements.filter(e => e.type !== 'area').map(e => {
        const t = e.tags || {};
        return { n: t.name || '', b: t.brand || '', o: t.operator || '', pa: paeseNegozio(t), lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon };
      }).filter(n => n.lat && (n.n || n.b));
      // Il paese dalla mappa; se il server non lo sa, dagli indirizzi dei negozi qui intorno
      let paese = (j.elements.find(e => e.type === 'area') || { tags: {} }).tags['ISO3166-1'] || '';
      if (!paese) {
        const conta = {};
        negozi.forEach(n => { if (n.pa) conta[n.pa] = (conta[n.pa] || 0) + 1; });
        paese = Object.keys(conta).sort((a, b) => conta[b] - conta[a])[0] || '';
      }
      // Senza paese non la tengo a lungo: la volta dopo riprovo
      const dati = { t: paese ? Date.now() : Date.now() - 13 * 864e5, paese, negozi };
      try { localStorage.setItem(chiave, JSON.stringify(dati)); } catch (e) { pulisciCache(); }
      return dati;
    } catch (e) { ultimoErrore = e; }
    finally { clearTimeout(timer); }
  }
  throw ultimoErrore || new Error('Mappa non raggiungibile');
}
// Paese del singolo negozio: dall'indirizzo, o dal codice postale (CH 4 cifre, IT 5)
// Marche con lo stesso nome nei due paesi (codice Wikidata della marca → paese)
const MARCA_PAESE = { Q432564: 'CH', Q1129774: 'IT', Q3689971: 'IT', Q4004708: 'IT' };
function paeseNegozio(t) {
  const m = MARCA_PAESE[t['brand:wikidata']] || MARCA_PAESE[t['operator:wikidata']];
  if (m) return m;
  const c = String(t['addr:country'] || '').toUpperCase();
  if (c === 'CH' || c === 'IT' || c === 'LI') return c === 'LI' ? 'CH' : c;
  const cap = String(t['addr:postcode'] || '').replace(/^(CH|I)-/i, '').trim();
  return /^\d{4}$/.test(cap) ? 'CH' : /^\d{5}$/.test(cap) ? 'IT' : '';
}
function pulisciCache() {
  Object.keys(localStorage).filter(k => k.startsWith('osm')).forEach(k => localStorage.removeItem(k));
}

function corrisponde(c, negozio, paese) {
  const nomi = [negozio.b, negozio.n, negozio.o].map(normalizza).filter(Boolean);
  const k = catena(c.catena);
  if (k) {
    // Una carta di un altro paese non vale qui (es. Coop italiana in una Coop svizzera)
    const dove = negozio.pa || paese;
    if (dove && !k.paesi.includes(dove)) return false;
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

function apriAutomatica(tutte) {
  // Più carte dello stesso negozio contano come una: si apre la più usata, le altre sono un tocco più in là
  const lista = [];
  tutte.forEach(v => {
    const i = lista.findIndex(u => chiave(u.c) === chiave(v.c));
    if (i < 0) lista.push(v);
    else if (punteggio(v.c) > punteggio(lista[i].c)) lista[i] = { ...v, d: Math.min(v.d, lista[i].d), fonte: lista[i].fonte === 'memo' ? 'memo' : v.fonte };
  });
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
  $('#i-loghi').checked = imp.loghi;
  $('#i-arrivo-box').hidden = !(IN_APP && window.AndroidApp.statoAvvisi);
  $('#i-comandi-box').hidden = IN_APP;
  if (IN_APP && window.AndroidApp.statoAvvisi) aggiornaStatoAvvisi();
  const u = localStorage.getItem('carte.ultimaCopia');
  $('#i-ultima').textContent = u ? 'Ultima copia: ' + new Date(+u).toLocaleDateString('it-IT') : '';
  $('#i-versione').textContent = `Carte fedeltà ${VERSIONE} · ${carte.length} carte${IN_APP ? ' · app Android' : ''}`;
  apriFoglio('v-impostazioni');
});
$('#i-avvio').addEventListener('change', e => { imp.avvio = e.target.checked; salvaImp(); });
$('#i-apri').addEventListener('change', e => { imp.apri = e.target.checked; salvaImp(); });
$('#i-loghi').addEventListener('change', e => { imp.loghi = e.target.checked; salvaImp(); disegnaLista(); $('#vicino').hidden = true; });

$('#i-esporta').addEventListener('click', salvaCopia);
async function salvaCopia() {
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
    disegnaPromemoria();
    sincronizzaApp();
  } catch (e) { if (e.name !== 'AbortError') avviso('Copia non riuscita'); }
}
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

// ————————————————————————— Buoni sconto —————————————————————————

const oggi0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const giorniA = data => data ? Math.round((new Date(data + 'T00:00') - oggi0()) / 864e5) : null;
const buoniAttivi = c => (c.buoni || []).filter(b => !b.usato && (b.scadenza ? giorniA(b.scadenza) >= 0 : true));
function quando(d) {
  if (d === null) return '';
  if (d < 0) return 'scaduto';
  if (d === 0) return 'scade oggi';
  if (d === 1) return 'scade domani';
  if (d <= 30) return `tra ${d} giorni`;
  return 'fino al ' + new Date(Date.now() + d * 864e5).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}
function htmlBuono(c, b, conCarta = false) {
  const d = giorniA(b.scadenza);
  const cls = d !== null && d < 0 ? 'scaduto' : d !== null && d <= 3 ? 'urgente' : '';
  return `<button class="buono ${cls}" data-carta="${esc(c.id)}" data-buono="${esc(b.id)}">
    <span class="tag">🎟</span>
    <span><b>${esc(b.nome || 'Buono')}</b>${conCarta ? `<small>${esc(c.nome)}${c.titolare ? ' · ' + esc(c.titolare) : ''}</small>` : b.note ? `<small>${esc(b.note)}</small>` : ''}</span>
    <span class="quando">${esc(quando(d))}</span>
  </button>`;
}
function disegnaBuoni(c) {
  const box = $('#m-buoni');
  if (c.temp) { box.innerHTML = ''; return; }
  const tutti = (c.buoni || []).filter(b => !b.usato)
    .sort((a, b) => (a.scadenza || '9999') < (b.scadenza || '9999') ? -1 : 1);
  box.innerHTML = `<h4><span>Buoni sconto${tutti.length ? ' (' + tutti.length + ')' : ''}</span><button id="m-nuovo-buono">+ Buono</button></h4>` +
    (tutti.length ? tutti.map(b => htmlBuono(c, b)).join('') : '<p class="nessuno">Nessun buono. Salva qui coupon e sconti con la scadenza: ti avviso prima che scadano.</p>');
  $('#m-nuovo-buono').onclick = () => apriModuloBuono(c, null);
}
document.addEventListener('click', e => {
  const t = e.target.closest('.buono[data-buono]');
  if (!t) return;
  const c = carte.find(x => x.id === t.dataset.carta);
  const b = c && (c.buoni || []).find(x => x.id === t.dataset.buono);
  if (b) mostraBuono(c, b);
});

let buonoC = null, buonoB = null;
async function mostraBuono(c, b) {
  buonoC = c; buonoB = b;
  $('#b-testa').setAttribute('style', stileTessera(c));
  mettiLogo($('#b-logo'), c);
  $('#b-titolo').textContent = b.nome || 'Buono';
  $('#b-carta').textContent = [c.nome, c.carta, c.titolare].filter(Boolean).join(' · ');
  const d = giorniA(b.scadenza);
  $('#b-scadenza').textContent = d === null ? '' : d < 0 ? 'Scaduto il ' + new Date(b.scadenza).toLocaleDateString('it-IT')
    : (quando(d).replace(/^tra/, 'Scade tra').replace(/^fino al/, 'Valido fino al').replace(/^scade/, 'Scade'));
  $('#b-numero').textContent = numeroLeggibile(b.codice || '');
  $('#b-nota').textContent = b.note || ''; $('#b-nota').hidden = !b.note;
  $('#b-foto').innerHTML = b.foto ? `<img src="${b.foto}" alt="Foto del buono">` : '';
  if (!pila.length || pila[pila.length - 1].el.id !== 'v-buono') apriFoglio('v-buono', () => { buonoC = buonoB = null; tieniAcceso(!!inMostra); });
  await disegnaCodice($('#b-codice'), b.codice, b.codice ? (b.formato === 'auto' || !b.formato ? formatoAuto(b.codice) : b.formato) : 'nessuno');
  tieniAcceso(true);
}
$('#b-foto').addEventListener('click', e => {
  const img = e.target.closest('img');
  if (!img) return;
  const d = document.createElement('div');
  d.className = 'ingrandita'; d.innerHTML = `<img src="${img.src}" alt="">`;
  d.addEventListener('click', () => d.remove());
  document.body.append(d);
});
async function salvaCarta(c) {
  await archivio.salva(c);
  const i = carte.findIndex(x => x.id === c.id);
  if (i >= 0) carte[i] = c; else carte.push(c);
  disegnaLista();
  if (inMostra && inMostra.id === c.id) disegnaBuoni(c);
}
$('#b-usato').addEventListener('click', async () => {
  const c = buonoC, b = buonoB;
  b.usato = Date.now();
  chiudiFoglio();
  await salvaCarta(c);
  avviso('Buono segnato come usato ✓');
});
$('#b-elimina').addEventListener('click', async () => {
  const c = buonoC, b = buonoB;
  if (!await conferma('Eliminare il buono?', b.nome || 'Buono', 'Elimina')) return;
  c.buoni = (c.buoni || []).filter(x => x.id !== b.id);
  chiudiFoglio();
  await salvaCarta(c);
  avviso('Buono eliminato');
});
$('#b-modifica').addEventListener('click', () => { const c = buonoC, b = buonoB; chiudiFoglio(); apriModuloBuono(c, b); });

$('#bm-formato').innerHTML = $('#f-formato').innerHTML;
let bozzaB = null, cartaB = null;
function apriModuloBuono(c, b) {
  cartaB = c;
  bozzaB = b ? { ...b } : { id: nuovoId(), nome: '', codice: '', formato: 'auto', scadenza: '', note: '', foto: null, creato: Date.now() };
  $('#bm-titolo').textContent = b ? 'Modifica buono' : 'Nuovo buono';
  $('#bm-carta').textContent = 'Buono di ' + [c.nome, c.titolare].filter(Boolean).join(' · ');
  $('#bm-nome').value = bozzaB.nome;
  $('#bm-scadenza').value = bozzaB.scadenza || '';
  $('#bm-codice').value = bozzaB.codice || '';
  $('#bm-formato').value = bozzaB.formato || 'auto';
  $('#bm-note').value = bozzaB.note || '';
  disegnaFotoBuono();
  apriFoglio('v-buono-mod');
  $('.foglio-corpo', $('#v-buono-mod')).scrollTop = 0;
}
function disegnaFotoBuono() {
  const box = $('#bm-foto-box');
  box.classList.toggle('piena', !!bozzaB.foto);
  box.style.backgroundImage = bozzaB.foto ? `url(${bozzaB.foto})` : '';
  $('.togli', box)?.remove();
  if (bozzaB.foto) {
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'togli'; x.textContent = '✕'; x.setAttribute('aria-label', 'Togli la foto');
    x.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); bozzaB.foto = null; disegnaFotoBuono(); });
    box.append(x);
  }
}
$('#bm-foto').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    bozzaB.foto = await comprimi(f);
    disegnaFotoBuono();
    // Se nella foto c'è un codice, lo leggo io
    if (!$('#bm-codice').value) {
      const img = await createImageBitmap(f);
      const r = await leggiDa(img, img.width, img.height, false).catch(() => null);
      if (r) { $('#bm-codice').value = r.codice; $('#bm-formato').value = r.formato in JSB || D2.includes(r.formato) ? r.formato : 'auto'; avviso('Codice letto dalla foto ✓'); }
    }
  } catch (err) { avviso(err.message); }
});
$('#bm-scansiona').addEventListener('click', async () => {
  const r = await scansiona();
  if (!r) return;
  $('#bm-codice').value = r.codice;
  $('#bm-formato').value = r.formato in JSB || D2.includes(r.formato) ? r.formato : 'auto';
  avviso('Codice letto ✓');
});
$('#modulo-buono').addEventListener('submit', e => { e.preventDefault(); salvaBuono(); });
$('#bm-salva').addEventListener('click', salvaBuono);
async function salvaBuono() {
  bozzaB.nome = $('#bm-nome').value.trim();
  bozzaB.scadenza = $('#bm-scadenza').value;
  bozzaB.codice = $('#bm-codice').value.trim();
  bozzaB.formato = $('#bm-formato').value;
  bozzaB.note = $('#bm-note').value.trim();
  if (!bozzaB.nome && !bozzaB.codice && !bozzaB.foto) { avviso('Scrivi cos\'è il buono, il codice o aggiungi una foto'); return; }
  if (!bozzaB.nome) bozzaB.nome = 'Buono';
  const c = cartaB;
  c.buoni = (c.buoni || []).filter(x => x.id !== bozzaB.id).concat(bozzaB);
  chiudiFoglio();
  await salvaCarta(c);
  avviso('Buono salvato' + (bozzaB.scadenza ? ': te lo ricordo prima che scada' : ''));
}

// Buoni che scadono nella prossima settimana, in cima alla lista
function disegnaScadenze() {
  const box = $('#in-scadenza');
  const tra = [];
  carte.forEach(c => buoniAttivi(c).forEach(b => {
    const d = giorniA(b.scadenza);
    if (d !== null && d <= 7) tra.push([d, c, b]);
  }));
  if (!tra.length) { box.hidden = true; return; }
  tra.sort((a, b) => a[0] - b[0]);
  box.hidden = false;
  box.innerHTML = `<h3>🎟 ${tra.length === 1 ? 'Un buono sta per scadere' : tra.length + ' buoni stanno per scadere'}</h3>` +
    tra.slice(0, 5).map(([, c, b]) => htmlBuono(c, b, true)).join('');
}

// ————————————————————————— Promemoria della copia —————————————————————————

function copiaDaFare() {
  if (carte.length < 2) return false;
  const ultima = +localStorage.getItem('carte.ultimaCopia') || 0;
  const rinvio = +localStorage.getItem('carte.rinvioCopia') || 0;
  const prima = Math.min(...carte.map(c => c.creata || Date.now()));
  const da = ultima ? ultima + 30 * 864e5 : prima + 7 * 864e5;
  return Date.now() >= Math.max(da, rinvio);
}
function disegnaPromemoria() {
  const box = $('#promemoria');
  if (!copiaDaFare()) { box.hidden = true; return; }
  const ultima = +localStorage.getItem('carte.ultimaCopia') || 0;
  box.innerHTML = `<div><p>💾 <b>${ultima ? 'È passato un mese dall\'ultima copia.' : 'Salva una copia delle carte.'}</b>
    Le carte stanno solo in questo telefono: se lo cambi o lo perdi, con la copia le ritrovi tutte.</p>
    <div class="azioni"><button class="primario" id="p-salva">Salva una copia</button><button class="secondario" id="p-dopo">Più tardi</button></div></div>`;
  box.hidden = false;
  $('#p-salva').onclick = salvaCopia;
  $('#p-dopo').onclick = () => { localStorage.setItem('carte.rinvioCopia', Date.now() + 7 * 864e5); box.hidden = true; sincronizzaApp(); };
}

// ————————————————————————— Foto della tessera: negozio e codice in un colpo —————————————————————————

async function leggiTesto(file) {
  if (IN_APP && window.AndroidApp.leggiTesto && window.__chiediAndroid) {
    const url = await comprimi(file, 1600);
    return window.__chiediAndroid(id => window.AndroidApp.leggiTesto(url, id));
  }
  if (!window.Tesseract) await caricaScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
  const r = await window.Tesseract.recognize(file, 'ita+eng');
  return r.data.text || '';
}
const PAROLE_VUOTE = ['carta', 'card', 'app', 'club', 'fedelta', 'fedeltà', 'socio', 'member', 'friends', 'rewards', 'vantaggi'];
function riconosciCatena(testo) {
  const t = normalizza(testo);
  if (!t) return null;
  let migliore = null;
  CATENE.forEach(k => {
    const chiavi = [...k.nome.split('/'), ...k.carta.split(/\s+/).filter(p => !PAROLE_VUOTE.includes(p.toLowerCase())),
      ...k.m.map(m => m.replace(/[\^$]/g, ''))].map(normalizza).filter(x => x.length >= 4);
    const lung = Math.max(0, ...chiavi.filter(x => t.includes(x)).map(x => x.length));
    if (!lung) return;
    const punti = lung + (imp.paese && k.paesi.includes(imp.paese) ? 0.5 : 0);
    if (!migliore || punti > migliore.punti) migliore = { k, punti };
  });
  return migliore && migliore.k;
}
collegaFoto('#foto-tessera', async f => {
  avviso(IN_APP ? 'Leggo la tessera…' : 'Leggo la tessera… la prima volta può volerci qualche secondo', 8000);
  let foto = null, codice = null, k = null;
  try { foto = await comprimi(f); } catch (err) { avviso('Foto non valida'); return; }
  try { const img = await createImageBitmap(f); codice = await leggiDa(img, img.width, img.height, false); } catch (err) {}
  try { k = riconosciCatena(await leggiTesto(f)); } catch (err) { console.warn(err); }
  chiudiFoglio();
  const base = k ? { nome: k.nome, carta: k.carta, catena: k.id, categoria: k.cat, colore: k.colore, testo: k.testo }
    : { nome: '', carta: '', catena: '', categoria: 'super', colore: COLORI[6] };
  apriModulo(null, { ...base, fronte: foto, codice: codice ? codice.codice : '', formato: codice && (codice.formato in JSB || D2.includes(codice.formato)) ? codice.formato : 'auto' });
  avviso(k && codice ? `Trovati ${k.nome} e il codice ✓ Controlla e salva` : k ? `Negozio: ${k.nome}. Il codice non l'ho letto: inquadralo o scrivilo`
    : codice ? 'Codice letto ✓ Scrivi il nome del negozio' : 'Non ho riconosciuto la tessera: completa tu', 4500);
});

// ————————————————————————— Link per Comandi (iPhone) —————————————————————————

$('#f-comandi').addEventListener('click', async () => {
  leggiModulo();
  if (!bozza.codice) { avviso('Prima inserisci il codice della carta'); return; }
  const url = linkComandi(bozza);
  try { await navigator.clipboard.writeText(url); avviso('Link copiato: ora incollalo in Comandi'); }
  catch (e) { prompt('Copia questo link', url); }
});

// ————————————————————————— App Android: avvisi, scorciatoie, promemoria —————————————————————————

let syncTimer;
function sincronizzaApp() {
  if (!IN_APP || !window.AndroidApp.salvaDati) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const dati = {
      arrivo: imp.arrivo,
      ultimaCopia: +localStorage.getItem('carte.ultimaCopia') || 0,
      rinvioCopia: +localStorage.getItem('carte.rinvioCopia') || 0,
      copiaDaFare: copiaDaFare(),
      carte: carte.map(c => ({
        id: c.id, nome: c.nome, carta: c.carta || '', titolare: c.titolare || '', colore: c.colore || '#555555',
        testo: c.testo || testoSu(c.colore || '#555555'), punti: punteggio(c),
        luoghi: (c.luoghi || []).map(l => ({ lat: l.lat, lon: l.lon })), ingresso: !!c.ingresso,
        buoni: buoniAttivi(c).filter(b => b.scadenza).map(b => ({ id: b.id, nome: b.nome || 'Buono', scadenza: b.scadenza }))
      }))
    };
    try { window.AndroidApp.salvaDati(JSON.stringify(dati)); } catch (e) {}
  }, 400);
}
function aggiornaStatoAvvisi() {
  const stato = window.AndroidApp.statoAvvisi();   // "attivi:N" | "manca-sempre" | "spenti"
  $('#i-arrivo').checked = imp.arrivo && stato !== 'spenti';
  const luoghi = carte.reduce((n, c) => n + (c.luoghi || []).length, 0);
  $('#i-arrivo-stato').textContent = !imp.arrivo ? '' :
    stato === 'manca-sempre' ? '⚠️ Manca il permesso «Consenti sempre» per la posizione: tocca di nuovo l\'interruttore.' :
    !luoghi ? 'Attivo. Per ora nessun negozio ricordato: usa una carta in negozio o tocca «📍 Sono qui».' :
    `Attivo su ${luoghi === 1 ? '1 negozio' : luoghi + ' negozi'}.`;
}
$('#i-arrivo').addEventListener('change', async e => {
  if (!e.target.checked) {
    imp.arrivo = false; salvaImp(); sincronizzaApp(); aggiornaStatoAvvisi();
    return;
  }
  try {
    const r = await window.__chiediAndroid(id => window.AndroidApp.attivaAvvisi(id));
    imp.arrivo = r !== 'no';
    if (r === 'no') avviso('Senza il permesso della posizione non posso avvisarti', 4000);
  } catch (err) { imp.arrivo = false; }
  salvaImp(); sincronizzaApp(); aggiornaStatoAvvisi();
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
  try { Object.keys(localStorage).filter(k => k.startsWith('osm:')).forEach(k => localStorage.removeItem(k)); } catch (e) {}  // vecchia cache senza paese dei negozi
  try { carte = await archivio.tutte(); }
  catch (e) { avviso('Archivio non disponibile in questo browser', 5000); carte = []; }
  disegnaLista();
  suggerisciInstallazione();
  sincronizzaApp();
  await riceviLink();
  window.addEventListener('hashchange', riceviLink);
  if (imp.avvio && carte.length && !pila.length) doveSono(false);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && !IN_APP && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
