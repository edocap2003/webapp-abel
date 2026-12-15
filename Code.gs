/*
Lab Training V2 - backend su Google Apps Script (Web App) collegato a un Google Sheet.

Il sito statico (docs/) chiama doPost con:
  {azione: "arrivo"}  -> nuovo device: chiave, giro e campione in ordine di arrivo (device n: giro n // 10, campione n % 10)
  {azione: "invia", key, scelte, associazioni} -> a fine sessione scrive le righe nei fogli dei risultati (una volta sola)

Fogli (creati al primo uso):
  campioni                 una riga per campione: giro, campione, confronti [[emozione, modello_a, modello_b], ...] (indici)
  dispositivi              una riga per device in ordine di arrivo: key, giro, campione, arrivo, completato
  risultati                come risultati.json della versione Flask
  risultati_associazione   come risultati_associazione.json
Se cambiano emozioni o modelli serve un foglio nuovo: i campioni salvati usano gli indici di queste liste.
*/

const EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"];
// stesso ordine di docs/img/robot/<emozione>/<indice>.jpg (cartelle di replay_photos/retargeted in ordine alfabetico)
const MODELLI = ["dlib", "facexformer", "insightface", "livelink", "maxine", "maxine_sl", "mediapipe_arkit",
  "mediapipe_arkit_sl", "mediapipe_mesh", "mediapipe_mesh_sl", "openface2_au", "openface2_kp", "openface3_au",
  "openface3_kp", "pipnet", "pyfeat_au", "pyfeat_kp", "spiga", "tddfa"];
const N_CAMPIONI = 10;  // 171 coppie per emozione -> 10 gruppi (~10% ciascuno)

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);  // un solo device alla volta: l'ordine di arrivo resta esatto
  try {
    const body = JSON.parse(e.postData.contents);
    const out = body.azione === "arrivo" ? arrivo() : body.azione === "invia" ? invia(body) : { errore: "azione sconosciuta" };
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  } finally {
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

function mescola(v) {
  for (let i = v.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}

// Per ogni emozione le coppie di modelli sono mescolate e divise in N_CAMPIONI gruppi disgiunti; il campione k unisce i gruppi k.
function generaGiro() {
  const coppie = [];
  for (let a = 0; a < MODELLI.length; a++) for (let b = a + 1; b < MODELLI.length; b++) coppie.push([a, b]);
  const base = Math.floor(coppie.length / N_CAMPIONI);  // 17; l'ultimo gruppo prende anche il resto (18)
  const campioni = Array.from({ length: N_CAMPIONI }, () => []);
  EMOZIONI.forEach((_, e) => {
    mescola(coppie);
    for (let k = 0; k < N_CAMPIONI; k++) {
      const fine = k < N_CAMPIONI - 1 ? (k + 1) * base : coppie.length;
      coppie.slice(k * base, fine).forEach(([a, b]) => campioni[k].push([e, a, b]));
    }
  });
  return campioni.map(mescola);
}

function arrivo() {
  const disp = foglio("dispositivi", ["key", "giro", "campione", "arrivo", "completato"]);
  const camp = foglio("campioni", ["giro", "campione", "confronti"]);
  const n = disp.getLastRow() - 1;  // device arrivati finora
  const giro = Math.floor(n / N_CAMPIONI), k = n % N_CAMPIONI;
  if (camp.getLastRow() - 1 < (giro + 1) * N_CAMPIONI) {  // giro non ancora generato
    const righe = generaGiro().map((c, i) => [giro, i, JSON.stringify(c)]);
    camp.getRange(camp.getLastRow() + 1, 1, righe.length, 3).setValues(righe);
  }
  const confronti = JSON.parse(camp.getRange(2 + giro * N_CAMPIONI + k, 3).getValue());
  const key = "ck-" + Utilities.getUuid();
  disp.appendRow([key, giro, k, new Date(), ""]);
  return { key, giro, campione: k, confronti };
}

function invia(body) {
  const disp = foglio("dispositivi", ["key", "giro", "campione", "arrivo", "completato"]);
  const keys = disp.getLastRow() > 1 ? disp.getRange(2, 1, disp.getLastRow() - 1, 1).getValues().map(r => r[0]) : [];
  const riga = keys.indexOf(body.key) + 2;
  if (riga < 2) return { errore: "device sconosciuto" };
  const [, giro, k, , completato] = disp.getRange(riga, 1, 1, 5).getValues()[0];
  if (completato) return { ok: true };  // doppio invio: nessuna riga duplicata

  // validazione: i confronti devono essere esattamente quelli del campione del device, piu' un'associazione per emozione
  const camp = foglio("campioni", ["giro", "campione", "confronti"]);
  const attesi = JSON.parse(camp.getRange(2 + giro * N_CAMPIONI + k, 3).getValue())
    .map(([e, a, b]) => `${e}-${Math.min(a, b)}-${Math.max(a, b)}`).sort().join();
  const scelte = Array.isArray(body.scelte) ? body.scelte : [];
  const associazioni = Array.isArray(body.associazioni) ? body.associazioni : [];
  const ricevuti = scelte.map(s => `${s.e}-${Math.min(s.sx, s.dx)}-${Math.max(s.sx, s.dx)}`).sort().join();
  if (ricevuti !== attesi || scelte.some(s => s.lato !== "sx" && s.lato !== "dx") ||
      associazioni.map(a => a.e).sort().join() !== EMOZIONI.map((_, i) => i).join() ||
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
  disp.getRange(riga, 5).setValue(new Date());
  return { ok: true };
}
