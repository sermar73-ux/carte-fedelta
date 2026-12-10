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
- **Carte di famiglia:** più carte dello stesso negozio (con «Intestata a») stanno vicine; sulla carta aperta
  si passa dall'una all'altra con un tocco. Nel negozio si apre la più usata.
- **Buoni sconto:** sotto ogni carta, con codice, foto e scadenza. In cima alla lista quelli che scadono entro 7 giorni;
  sull'app Android anche una notifica (3 giorni prima, il giorno prima e il giorno stesso).
- **Fotografa la tessera:** in «Nuova carta» una foto basta a riconoscere negozio (dal testo stampato) e codice.
  Android legge il testo con ML Kit offline; il sito usa Tesseract.js (scaricato da jsDelivr la prima volta).
- **Promemoria della copia:** dopo una settimana dalla prima carta, poi ogni mese.
- **Lista della spesa di Scadenze alimenti:** sulle carte dei supermercati. Nell'app Android apre Scadenze sulla Spesa
  (`scadenze://lista`); sul sito, se Scadenze è usata nello stesso browser, la lista compare direttamente.

### Solo Android
- **Avviso all'arrivo, ad app chiusa** (⚙ → «Avvisami anche ad app chiusa»): un recinto di 120 m attorno a ogni negozio
  ricordato (max 95); dopo 45 secondi di sosta arriva la notifica, la stessa carta al massimo ogni 3 ore.
  Per le carte che servono già all'ingresso (es. lettore della spesa veloce Esselunga/Coop) c'è, nella carta,
  l'interruttore «Mi serve appena entro»: l'avviso parte subito all'arrivo (recinto di 150 m, senza attesa).
- **Loghi dei negozi** sulle carte (⚙ → «Mostra i loghi dei negozi»): logo sopra e fascia colorata sotto, come la tessera vera.
  I loghi sono in `web/loghi/` (immagini libere di Wikimedia Commons, rifilate); i negozi senza logo mostrano il nome.
- **Logo fatto da te** (✏️ Modifica → Logo): dalla foto dell'insegna o della tessera. L'app la raddrizza da sola
  (trova l'inclinazione dai bordi e dalle scritte), propone il riquadro attorno al logo e la schiarisce; il riquadro
  si sistema col dito. Su Android le foto passano dallo scanner del telefono (ML Kit), che trova i bordi della tessera.
- **Logo anche nella carta aperta**, in alto accanto al nome.
- **Punti / saldo**: sotto il codice, con «aggiornato N giorni fa»; si tocca per aggiornarlo al volo.
  Serve la posizione «Consenti sempre». Codice in `Avvisi.kt`.
- **Scorciatoie:** tenendo premuta l'icona compaiono le 3 carte più usate (`Scorciatoie.kt`).

### Solo iPhone
- **Apertura automatica con Comandi:** Modifica carta → «Copia il link per Comandi» (`#mostra=…`, contiene già il codice,
  quindi funziona anche in Safari). In Comandi: Automazione → Arrivo → Apri URL.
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

## Scelte

- Niente sincronizzazione tra telefoni né Apple Wallet: servirebbero server e account (e per Wallet un account
  sviluppatore Apple a pagamento). Per la famiglia c'è il link «Condividi».
