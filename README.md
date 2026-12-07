# Carte fedeltà

Tutte le carte fedeltà nel telefono, divise per categoria (supermercati, drogherie, bricolage…),
con la **carta del negozio dove sei proposta subito** grazie alla posizione.
Catene italiane e svizzere già pronte (Esselunga, Conad, Coop, Migros, Coop Supercard, Manor…).

- **Android:** app vera (APK) → https://github.com/sermar73-ux/carte-fedelta/releases/latest/download/CarteFedelta.apk
- **iPhone e browser:** https://sermar73-ux.github.io/carte-fedelta/ → in Safari *Condividi* → *Aggiungi alla schermata Home*

## Come funziona

- **Aggiungere una carta:** `+ Aggiungi` → scegli il negozio → inquadra il codice a barre (o scrivi il numero, o scegli una foto).
  Si possono aggiungere anche foto di fronte e retro e delle note.
- **Alla cassa:** tocca la carta: codice grande su fondo bianco, schermo sempre acceso
  (nell'app Android anche luminosità al massimo).
- **Carta del negozio dove sei:** all'apertura l'app legge la posizione e
  1. guarda i negozi dove hai già mostrato una carta (funziona anche senza internet);
  2. chiede a OpenStreetMap i negozi entro ~200 m e li confronta con le tue carte
     (riconosce anche i marchi collegati: Cumulus vale da SportXX e migrolino, Supercard da Interdiscount…).
  Se il negozio è uno solo la carta si apre da sola (si può disattivare in ⚙).
  L'app riconosce il paese, quindi la Coop italiana non esce in Svizzera e viceversa.
- **Imparare un negozio:** quando mostri una carta vicino a un negozio di quella catena, l'app se lo ricorda.
  Il pulsante **📍 Sono qui** sulla carta lo fa a mano, anche per negozi che non sono sulla mappa.
- **Condividere una carta** (per esempio in famiglia): 📤 sulla carta manda un link che la aggiunge a chi lo apre.
- **Copia delle carte:** ⚙ → *Salva una copia* / *Ripristina da una copia* (file JSON, foto comprese).

I dati restano solo nel telefono (IndexedDB). Verso internet va solo la posizione approssimata
a OpenStreetMap (Overpass API) per sapere quali negozi ci sono intorno; il risultato resta in memoria per due settimane.

## Struttura

- `web/` — l'app: `index.html`, `app.js` (logica), `app.css`, `catene.js` (elenco delle catene e dei nomi sulla mappa),
  `android.js` (ponte verso l'app Android, sul sito non fa niente), `sw.js` (funziona offline), `lib/` (JsBarcode, ZXing).
- `app/` — l'app Android: una WebView che carica la cartella `web/` e aggiunge lettore ML Kit,
  posizione, luminosità, condivisione. `debug.keystore` è una chiave di prova fissa,
  così ogni APK nuovo si installa sopra il precedente senza perdere le carte.

## Pubblicazione

- Ogni push su `main` compila l'APK e lo pubblica in una Release (`.github/workflows/build.yml`).
- Ogni push che cambia `web/` aggiorna il sito su GitHub Pages (`.github/workflows/pages.yml`).
- Dopo una modifica al sito cambia `CACHE` in `web/sw.js` (es. `carte-v2`): così i telefoni scaricano la versione nuova.

## Aggiungere una catena

In `web/catene.js` aggiungi una riga con nome, carta, paesi (`IT`, `CH`), categoria, colore
e in `m` l'inizio del nome del negozio come appare su OpenStreetMap, in minuscolo senza spazi né accenti.

## Da fare, forse

- Android: avviso automatico quando entri in un negozio, anche ad app chiusa (geofencing).
- Sincronizzazione tra più telefoni.
