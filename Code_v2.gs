/*
Lab Training V2 (57 confronti) - backend su Google Apps Script (Web App) collegato al Google Sheet "webapp-abel-v2".
Come Code.gs, ma ogni campione ha 3 emozioni intere (3 x 19 = 57 confronti): due campioni complementari si dividono
le 6 emozioni dello stesso ciclo, quindi un giro ha 18 campioni e copre ancora tutte le 1026 coppie.

Il sito statico (docs/) chiama doPost con:
  {azione: "arrivo", key} -> device nuovo: la prima coppia (giro, campione) libera, in ordine (giro 0 campioni 0..17, giro 1, ...);
                             key gia' nota (ricaricamento, nuovo tentativo): stesso giro e campione, nessuna riga nuova
  {azione: "segnale", key} -> il device e' attivo (aggiorna "ultimo"); "device sconosciuto" se la sua coppia e' stata liberata
  {azione: "invia", key, inizio, scelte, associazioni} -> a fine sessione scrive le righe nei fogli dei risultati (una volta sola)
                             e la durata della sessione in dispositivi

Fogli (creati al primo uso):
  campioni                 una riga per campione: giro, campione, confronti [[emozione, modello_a, modello_b], ...] (indici)
  dispositivi              una riga per device: key, giro, campione, arrivo, completato, ultimo (ultimo segnale),
                           durata ("X min, Y sec" dall'apertura della sessione all'ultima risposta, orologio del browser)
                           a ogni arrivo si eliminano i device non completati senza segnali da piu' di 32 min: la coppia torna libera
  scaduti                  le righe eliminate da dispositivi (key, giro, campione, arrivo, ultimo, eliminato)
  risultati                come risultati.json della versione Flask
  risultati_associazione   come risultati_associazione.json
Se cambiano emozioni o modelli serve un foglio nuovo: i campioni salvati usano gli indici di queste liste.
*/

const EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"];
// stesso ordine di docs/img/robot/<emozione>/<indice>.jpg (cartelle di replay_photos/retargeted in ordine alfabetico)
const MODELLI = ["dlib", "facexformer", "insightface", "livelink", "maxine", "maxine_sl", "mediapipe_arkit",
  "mediapipe_arkit_sl", "mediapipe_mesh", "mediapipe_mesh_sl", "openface2_au", "openface2_kp", "openface3_au",
  "openface3_kp", "pipnet", "pyfeat_au", "pyfeat_kp", "spiga", "tddfa"];
const EMOZIONI_PER_CAMPIONE = 3;  // emozioni intere per campione (19 confronti ciascuna, ogni modello 2 volte)
const N_CAMPIONI = (MODELLI.length - 1) / 2 * EMOZIONI.length / EMOZIONI_PER_CAMPIONE;  // 9 cicli x 2 gruppi = 18 per giro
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

// Per ogni emozione le 171 coppie sono divise in 9 cicli hamiltoniani (costruzione di Walecki) su una permutazione casuale
// dei modelli. Per ogni ciclo k le 6 emozioni sono divise a caso in gruppi da EMOZIONI_PER_CAMPIONE: il campione
// k * gruppi + g prende il ciclo k delle emozioni del gruppo g, quindi ogni modello compare esattamente 2 volte per
// ogni emozione presente nel campione.
// shortcut: solo decomposizioni di Walecki (a meno di permutazioni), basta per un sampling casuale bilanciato.
function generaGiro() {
  const m = (MODELLI.length - 1) / 2;  // 9: il modello 2m resta fuori dal cerchio dei vertici 0..2m-1
  const gruppi = EMOZIONI.length / EMOZIONI_PER_CAMPIONE;
  const cicli = EMOZIONI.map(() => {  // cicli[e][k] = coppie del ciclo k per l'emozione e
    const p = mescola(MODELLI.map((_, i) => i));
    return Array.from({ length: m }, (_, k) => {
      const ciclo = [2 * m];  // k, k+1, k-1, k+2, k-2, ..., k+m (mod 2m), chiuso sul vertice esterno
      for (let j = 0; j < 2 * m; j++) ciclo.push((k + (j % 2 ? (j + 1) / 2 : 2 * m - j / 2)) % (2 * m));
      return ciclo.map((v, j) => [p[v], p[ciclo[(j + 1) % ciclo.length]]]);
    });
  });
  const campioni = [];
  for (let k = 0; k < m; k++) {
    const ordine = mescola(EMOZIONI.map((_, e) => e));
    for (let g = 0; g < gruppi; g++) {
      const emo = ordine.slice(g * EMOZIONI_PER_CAMPIONE, (g + 1) * EMOZIONI_PER_CAMPIONE);
      campioni.push(mescola(emo.flatMap(e => cicli[e][k].map(([a, b]) => [e, a, b]))));
    }
  }
  return campioni;
}

// Riga del device in "dispositivi" (0 se non c'e').
function riga(disp, key) {
  const keys = disp.getLastRow() > 1 ? disp.getRange(2, 1, disp.getLastRow() - 1, 1).getValues().map(r => r[0]) : [];
  const i = keys.indexOf(key);
  return i < 0 ? 0 : i + 2;
}

function confronti(camp, giro, k) {
  return JSON.parse(camp.getRange(2 + giro * N_CAMPIONI + k, 3).getValue());
}

// key assente: pagina caricata prima di questa versione, la chiave la genera il server come prima
function arrivo(key = "ck-" + Utilities.getUuid()) {
  if (!CK_RE.test(key)) return { errore: "chiave non valida" };
  const disp = dispositivi();
  const camp = foglio("campioni", ["giro", "campione", "confronti"]);
  pulisci(disp);
  const rd = riga(disp, key);
  if (rd) {
    const [giro, k] = disp.getRange(rd, 2, 1, 2).getValues()[0];
    return { key, giro, campione: k, confronti: confronti(camp, giro, k) };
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
  return { key, giro, campione: k, confronti: confronti(camp, giro, k) };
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

  // validazione: i confronti devono essere esattamente quelli del campione del device, piu' un'associazione per
  // ogni emozione presente nel campione
  const camp = foglio("campioni", ["giro", "campione", "confronti"]);
  const conf = confronti(camp, giro, k);
  const attesi = conf.map(([e, a, b]) => `${e}-${Math.min(a, b)}-${Math.max(a, b)}`).sort().join();
  const emozioniCampione = [...new Set(conf.map(([e]) => e))].sort().join();
  const scelte = Array.isArray(body.scelte) ? body.scelte : [];
  const associazioni = Array.isArray(body.associazioni) ? body.associazioni : [];
  const ricevuti = scelte.map(s => `${s.e}-${Math.min(s.sx, s.dx)}-${Math.max(s.sx, s.dx)}`).sort().join();
  if (ricevuti !== attesi || scelte.some(s => s.lato !== "sx" && s.lato !== "dx") ||
      associazioni.map(a => a.e).sort().join() !== emozioniCampione ||
      associazioni.some(a => !EMOZIONI.includes(a.risposta))) {
    return { errore: "dati non validi" };
  }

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
