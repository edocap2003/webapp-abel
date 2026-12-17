/*
Lab Training V3 ("chi vince regna") - backend su Google Apps Script (Web App) collegato al Google Sheet "webapp-abel-v3".
Per ogni emozione un torneo sui 19 modelli: i primi due della coda si sfidano, il perdente esce, il vincitore resta e
affronta il prossimo della coda (18 confronti). Un'emozione alla volta, in ordine casuale, con l'associazione all'inizio:
6 x (1 + 18) = 114 step. I confronti dipendono dalle scelte: il server fissa solo le code iniziali.
Code bilanciate: in un giro da 19 campioni, per ogni emozione, ogni modello occupa ogni posizione della coda una volta.

Il sito statico (docs/) chiama doPost con:
  {azione: "arrivo", key} -> device nuovo: la prima coppia (giro, campione) libera, in ordine (giro 0 campioni 0..18, giro 1, ...);
                             key gia' nota (ricaricamento, nuovo tentativo): stesso giro e campione, nessuna riga nuova
  {azione: "segnale", key} -> il device e' attivo (aggiorna "ultimo"); "device sconosciuto" se la sua coppia e' stata liberata
  {azione: "invia", key, inizio, scelte, associazioni} -> a fine sessione scrive le righe nei fogli dei risultati (una volta sola)
                             e la durata della sessione in dispositivi

Fogli (creati al primo uso):
  campioni                 una riga per campione: giro, campione, tornei [[emozione, [coda di 19 modelli]], ...] (indici,
                           in ordine di gioco)
  dispositivi              una riga per device: key, giro, campione, arrivo, completato, ultimo (ultimo segnale),
                           durata ("X min, Y sec" dall'apertura della sessione all'ultima risposta, orologio del browser)
                           a ogni arrivo si eliminano i device non completati senza segnali da piu' di 32 min: la coppia torna libera
  scaduti                  le righe eliminate da dispositivi (key, giro, campione, arrivo, ultimo, eliminato)
  risultati                come risultati.json della versione Flask
  risultati_associazione   come risultati_associazione.json
Se cambiano emozioni o modelli serve un foglio nuovo: i campioni salvati usano gli indici di queste liste.
*/

const EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"];
// stesso ordine di docs/img/robot/<emozione>/<indice>.jpg (cartelle di replay_photos_abel/retargeted in ordine alfabetico)
const MODELLI = ["dlib", "facexformer", "insightface", "livelink", "maxine", "maxine_sl", "mediapipe_arkit",
  "mediapipe_arkit_sl", "mediapipe_mesh", "mediapipe_mesh_sl", "openface2_au", "openface2_kp", "openface3_au",
  "openface3_kp", "pipnet", "pyfeat_au", "pyfeat_kp", "spiga", "tddfa"];
const N_CAMPIONI = MODELLI.length;  // 19 campioni per giro: un quadrato latino 19 x 19 per emozione
const SCADENZA_MS = 32 * 60 * 1000;  // 30 min di timeout nel browser + 1 min tra due segnali + 1 min di margine
const CK_RE = /^ck-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;  // chiave generata dal browser

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);  // un solo device alla volta: l'ordine di arrivo resta esatto
  try {
    const body = JSON.parse(e.postData.contents);
    const out = body.azione === "arrivo" ? arrivo(body.key) : body.azione === "invia" ? invia(body) :
      body.azione === "segnale" ? segnale(body.key) : { errore: "azione sconosciuta" };
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  } finally {
    SpreadsheetApp.flush();  // scritture applicate prima di rilasciare il lock: il prossimo device vede le coppie occupate
    lock.releaseLock();
  }
}

function foglio(nome, intestazione) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.appendRow(intestazione);
  }
  return sh;
}

function dispositivi() {
  const disp = foglio("dispositivi", ["key", "giro", "campione", "arrivo", "completato", "ultimo"]);
  if (disp.getRange(1, 6).getValue() !== "ultimo") disp.getRange(1, 6).setValue("ultimo");  // foglio creato prima di "ultimo"
  if (disp.getRange(1, 7).getValue() !== "durata") disp.getRange(1, 7).setValue("durata");  // prima "durata_minuti"
  return disp;
}

// Elimina i device non completati senza segnali da piu' di SCADENZA_MS (senza "ultimo": dall'arrivo).
function pulisci(disp) {
  const n = disp.getLastRow() - 1;
  if (n < 1) return;
  const righe = disp.getRange(2, 1, n, 6).getValues(), ora = Date.now();
  const eliminate = [];
  for (let i = n - 1; i >= 0; i--) {  // dal basso: eliminare una riga non sposta quelle sopra
    const [key, giro, k, arrivo, completato, ultimo] = righe[i];
    if (!completato && ora - new Date(ultimo || arrivo).getTime() > SCADENZA_MS) {
      disp.deleteRow(i + 2);
      eliminate.unshift([key, giro, k, arrivo, ultimo, new Date()]);
    }
  }
  if (!eliminate.length) return;
  const sc = foglio("scaduti", ["key", "giro", "campione", "arrivo", "ultimo", "eliminato"]);
  sc.getRange(sc.getLastRow() + 1, 1, eliminate.length, 6).setValues(eliminate);
}

function mescola(v) {
  for (let i = v.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}

// Code iniziali: per ogni emozione il quadrato latino ciclico L[k][j] = (k + c[j]) mod 19, con colonne (posizioni) e simboli
// (modelli) permutati a caso: il campione k ha in posizione j il modello p[(k + c[j]) % 19], quindi nel giro ogni modello
// occupa ogni posizione esattamente una volta. Ordine delle emozioni casuale per ogni campione.
// shortcut: solo quadrati latini ciclici (a meno di permutazioni), basta a bilanciare le posizioni.
function generaGiro() {
  const n = MODELLI.length, idx = () => MODELLI.map((_, i) => i);
  const quadrati = EMOZIONI.map(() => ({ p: mescola(idx()), c: mescola(idx()) }));
  return Array.from({ length: N_CAMPIONI }, (_, k) =>
    mescola(EMOZIONI.map((_, e) => e)).map(e => [e, quadrati[e].c.map(c => quadrati[e].p[(k + c) % n])]));
}

// Riga del device in "dispositivi" (0 se non c'e').
function riga(disp, key) {
  const keys = disp.getLastRow() > 1 ? disp.getRange(2, 1, disp.getLastRow() - 1, 1).getValues().map(r => r[0]) : [];
  const i = keys.indexOf(key);
  return i < 0 ? 0 : i + 2;
}

function tornei(camp, giro, k) {
  return JSON.parse(camp.getRange(2 + giro * N_CAMPIONI + k, 3).getValue());
}

// key assente: pagina caricata prima di questa versione, la chiave la genera il server come prima
function arrivo(key = "ck-" + Utilities.getUuid()) {
  if (!CK_RE.test(key)) return { errore: "chiave non valida" };
  const disp = dispositivi();
  const camp = foglio("campioni", ["giro", "campione", "tornei"]);
  pulisci(disp);
  const rd = riga(disp, key);
  if (rd) {
    const [giro, k] = disp.getRange(rd, 2, 1, 2).getValues()[0];
    return { key, giro, campione: k, tornei: tornei(camp, giro, k) };
  }
  // prima coppia libera: quella di un device scaduto, altrimenti la prossima dopo quelle occupate
  const n = disp.getLastRow() - 1;
  const occupate = new Set(n > 0 ? disp.getRange(2, 2, n, 2).getValues().map(([g, k]) => g * N_CAMPIONI + k) : []);
  let libera = 0;
  while (occupate.has(libera)) libera++;
  const giro = Math.floor(libera / N_CAMPIONI), k = libera % N_CAMPIONI;
  if (camp.getLastRow() - 1 < (giro + 1) * N_CAMPIONI) {  // giro non ancora generato
    const righe = generaGiro().map((c, i) => [giro, i, JSON.stringify(c)]);
    camp.getRange(camp.getLastRow() + 1, 1, righe.length, 3).setValues(righe);
  }
  disp.appendRow([key, giro, k, new Date(), "", new Date()]);
  return { key, giro, campione: k, tornei: tornei(camp, giro, k) };
}

function segnale(key) {
  const disp = dispositivi();
  const rd = riga(disp, key);
  if (!rd) return { errore: "device sconosciuto" };  // coppia gia' liberata: la pagina riparte con un device nuovo
  disp.getRange(rd, 6).setValue(new Date());
  return { ok: true };
}

function invia(body) {
  const disp = dispositivi();
  const rd = riga(disp, body.key);
  if (!rd) return { errore: "device sconosciuto" };
  const [, giro, k, , completato] = disp.getRange(rd, 1, 1, 5).getValues()[0];
  if (completato) return { ok: true };  // doppio invio: nessuna riga duplicata

  // validazione: ripete i tornei del campione: per ogni emozione 18 scelte, ciascuna tra il vincitore in carica e il
  // prossimo della coda; un'associazione per emozione
  const camp = foglio("campioni", ["giro", "campione", "tornei"]);
  const scelte = Array.isArray(body.scelte) ? body.scelte : [];
  const associazioni = Array.isArray(body.associazioni) ? body.associazioni : [];
  const valido = scelte.length === EMOZIONI.length * (MODELLI.length - 1) &&
    tornei(camp, giro, k).every(([e, coda]) => {
      const se = scelte.filter(s => s.e === e);
      let re = coda[0];
      return se.length === coda.length - 1 && se.every((s, j) => {
        if ((s.lato !== "sx" && s.lato !== "dx") || [s.sx, s.dx].sort().join() !== [re, coda[j + 1]].sort().join()) return false;
        re = s[s.lato];
        return true;
      });
    }) &&
    associazioni.map(a => a.e).sort().join() === EMOZIONI.map((_, e) => e).join() &&
    associazioni.every(a => EMOZIONI.includes(a.risposta));
  if (!valido) return { errore: "dati non validi" };

  const tempo = t => typeof t === "number" ? Math.round(t * 10) / 10 : "";
  const comune = s => [body.key, giro, k, s.step];
  const r = foglio("risultati", ["mac", "giro", "campione", "step", "modello", "tempo_ms", "emozione",
    "modello_sx", "modello_dx", "timestamp"]);
  const righe = scelte.map(s => [...comune(s), MODELLI[s[s.lato]], tempo(s.tempo_ms), EMOZIONI[s.e],
    MODELLI[s.sx], MODELLI[s.dx], String(s.timestamp)]);
  r.getRange(r.getLastRow() + 1, 1, righe.length, righe[0].length).setValues(righe);
  const ra = foglio("risultati_associazione", ["mac", "giro", "campione", "step", "emozione_mostrata",
    "emozione_scelta", "tempo_ms", "timestamp"]);
  const righeA = associazioni.map(a => [...comune(a), EMOZIONI[a.e], a.risposta, tempo(a.tempo_ms), String(a.timestamp)]);
  ra.getRange(ra.getLastRow() + 1, 1, righeA.length, righeA[0].length).setValues(righeA);
  disp.getRange(rd, 5).setValue(new Date());
  // durata: inizio e risposte con lo stesso orologio (browser); dato non valido o pagina vecchia senza inizio -> vuoto
  const sec = Math.round((Math.max(...[...scelte, ...associazioni].map(s => Date.parse(s.timestamp))) - Date.parse(body.inizio)) / 1000);
  disp.getRange(rd, 7).setValue(sec >= 0 && sec < 24 * 3600 ? `${Math.floor(sec / 60)} min, ${sec % 60} sec` : "");
  return { ok: true };
}
