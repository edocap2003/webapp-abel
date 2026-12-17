/*
Lab Training V2 - backend su Google Apps Script (Web App) collegato al Google Sheet "webapp-abel-v2".
All'inizio il partecipante sceglie quante emozioni fare: 6/5/4/3 (= 120/100/80/60 scelte: per emozione 19 confronti + 1
associazione). Le coppie di ogni emozione sono divise in 9 cicli hamiltoniani da 19 confronti (ogni modello 2 volte):
un'unita' = (giro, ciclo, emozione). Ogni partecipante prende un'unita' per ciascuna delle sue emozioni: prima le
unita' arretrate (emozioni tenute fuori dai partecipanti precedenti o liberate da sessioni scadute), dalla piu' vecchia,
poi a caso tra le emozioni del ciclo successivo. Un giro (9 cicli x 6 emozioni = 54 unita') copre tutte le 1026 coppie.

Il sito statico (docs/v2/) chiama doPost con:
  {azione: "arrivo", key, emozioni} -> device nuovo: assegna le unita' e ritorna i confronti [[emozione, a, b], ...];
                             key gia' nota (ricaricamento, nuovo tentativo): stesse unita', nessuna riga nuova
  {azione: "segnale", key} -> il device e' attivo (aggiorna "ultimo"); "device sconosciuto" se le sue unita' sono state liberate
  {azione: "invia", key, inizio, scelte, associazioni} -> a fine sessione scrive le righe nei fogli dei risultati (una volta sola)
                             e la durata della sessione in dispositivi

Fogli (creati al primo uso):
  cicli                    una riga per (giro, ciclo): confronti delle 6 emozioni [[emozione, modello_a, modello_b], ...]
  dispositivi              una riga per device: key, unita [[giro, ciclo, emozione], ...], arrivo, completato, ultimo
                           (ultimo segnale), durata ("X min, Y sec"), emozioni_escluse (le emozioni non fatte);
                           a ogni arrivo si eliminano i device non completati senza segnali da piu' di 32 min: unita' libere
  scaduti                  le righe eliminate da dispositivi (key, unita, arrivo, ultimo, eliminato)
  da_riassegnare           unita' arretrate in attesa (giro, ciclo, emozione), riscritto a ogni arrivo
  risultati                come risultati.json della versione Flask (giro e ciclo dell'unita' del confronto)
  risultati_associazione   come risultati_associazione.json
Se cambiano emozioni o modelli serve un foglio nuovo: i cicli salvati usano gli indici di queste liste.
*/

const EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"];
// stesso ordine di docs/img/robot/<emozione>/<indice>.jpg (cartelle di replay_photos_abel/retargeted in ordine alfabetico)
const MODELLI = ["dlib", "facexformer", "insightface", "livelink", "maxine", "maxine_sl", "mediapipe_arkit",
  "mediapipe_arkit_sl", "mediapipe_mesh", "mediapipe_mesh_sl", "openface2_au", "openface2_kp", "openface3_au",
  "openface3_kp", "pipnet", "pyfeat_au", "pyfeat_kp", "spiga", "tddfa"];
const N_CICLI = (MODELLI.length - 1) / 2;  // 9 cicli hamiltoniani da 19 confronti per emozione
const SCELTE_EMOZIONI = [6, 5, 4, 3];  // emozioni che il partecipante puo' scegliere di fare
const SCADENZA_MS = 32 * 60 * 1000;  // 30 min di timeout nel browser + 1 min tra due segnali + 1 min di margine
const CK_RE = /^ck-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;  // chiave generata dal browser

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);  // un solo device alla volta: l'ordine di arrivo resta esatto
  try {
    const body = JSON.parse(e.postData.contents);
    const out = body.azione === "arrivo" ? arrivo(body.key, body.emozioni) : body.azione === "invia" ? invia(body) :
      body.azione === "segnale" ? segnale(body.key) : { errore: "azione sconosciuta" };
    return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
  } finally {
    SpreadsheetApp.flush();  // scritture applicate prima di rilasciare il lock: il prossimo device vede le coppie occupate
    lock.releaseLock();
  }
}

function foglio(nome, intestazione) {
  const ss = SpreadsheetApp.getActive();
  const sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
  if (sh.getLastRow() === 0) sh.appendRow(intestazione);  // foglio nuovo o svuotato a mano
  return sh;
}

function dispositivi() {
  return foglio("dispositivi", ["key", "unita", "arrivo", "completato", "ultimo", "durata", "emozioni_escluse"]);
}

// Elimina i device non completati senza segnali da piu' di SCADENZA_MS (senza "ultimo": dall'arrivo): unita' di nuovo libere.
function pulisci(disp) {
  const n = disp.getLastRow() - 1;
  if (n < 1) return;
  const righe = disp.getRange(2, 1, n, 5).getValues(), ora = Date.now();
  const eliminate = [];
  for (let i = n - 1; i >= 0; i--) {  // dal basso: eliminare una riga non sposta quelle sopra
    const [key, unita, arrivo, completato, ultimo] = righe[i];
    if (!completato && ora - new Date(ultimo || arrivo).getTime() > SCADENZA_MS) {
      disp.deleteRow(i + 2);
      eliminate.unshift([key, unita, arrivo, ultimo, new Date()]);
    }
  }
  if (!eliminate.length) return;
  const sc = foglio("scaduti", ["key", "unita", "arrivo", "ultimo", "eliminato"]);
  sc.getRange(sc.getLastRow() + 1, 1, eliminate.length, 5).setValues(eliminate);
}

function mescola(v) {
  for (let i = v.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}

// Per ogni emozione le 171 coppie sono divise in 9 cicli hamiltoniani (costruzione di Walecki) su una permutazione casuale
// dei modelli: il ciclo k di un'emozione ha ogni modello esattamente 2 volte. Ritorna 9 righe (una per ciclo, 6 emozioni).
// shortcut: solo decomposizioni di Walecki (a meno di permutazioni), basta per un sampling casuale bilanciato.
function generaGiro() {
  const m = N_CICLI;  // il modello 2m resta fuori dal cerchio dei vertici 0..2m-1
  const cicli = Array.from({ length: m }, () => []);
  EMOZIONI.forEach((_, e) => {
    const p = mescola(MODELLI.map((_, i) => i));
    for (let k = 0; k < m; k++) {
      const ciclo = [2 * m];  // k, k+1, k-1, k+2, k-2, ..., k+m (mod 2m), chiuso sul vertice esterno
      for (let j = 0; j < 2 * m; j++) ciclo.push((k + (j % 2 ? (j + 1) / 2 : 2 * m - j / 2)) % (2 * m));
      ciclo.forEach((v, j) => cicli[k].push([e, p[v], p[ciclo[(j + 1) % ciclo.length]]]));
    }
  });
  return cicli;
}

// Riga del device in "dispositivi" (0 se non c'e').
function riga(disp, key) {
  const keys = disp.getLastRow() > 1 ? disp.getRange(2, 1, disp.getLastRow() - 1, 1).getValues().map(r => r[0]) : [];
  const i = keys.indexOf(key);
  return i < 0 ? 0 : i + 2;
}

// Confronti delle unita' [[giro, ciclo, emozione], ...] di un device, mescolati.
function confronti(cic, unita) {
  return mescola(unita.flatMap(([g, k, e]) =>
    JSON.parse(cic.getRange(2 + g * N_CICLI + k, 3).getValue()).filter(([x]) => x === e)));
}

// Unita' gia' di un device (attivo o completato), come "giro-ciclo-emozione".
function occupate(disp) {
  const n = disp.getLastRow() - 1;
  return new Set(n > 0 ? disp.getRange(2, 2, n, 1).getValues().flatMap(([u]) => JSON.parse(u).map(x => x.join("-"))) : []);
}

// Riscrive da_riassegnare: unita' libere nei cicli fino all'ultimo gia' usato (quelle dopo sono semplicemente non iniziate).
function arretrati(cic, disp) {
  const occ = occupate(disp), slot = x => { const [g, k] = x.split("-").map(Number); return g * N_CICLI + k; };
  const ultimo = Math.max(-1, ...[...occ].map(slot)), righe = [];
  for (let s = 0; s <= ultimo && s < cic.getLastRow() - 1; s++)
    EMOZIONI.forEach((nome, e) => {
      if (!occ.has(`${Math.floor(s / N_CICLI)}-${s % N_CICLI}-${e}`)) righe.push([Math.floor(s / N_CICLI), s % N_CICLI, nome]);
    });
  const sh = foglio("da_riassegnare", ["giro", "ciclo", "emozione"]);
  sh.clearContents();
  sh.appendRow(["giro", "ciclo", "emozione"]);
  if (righe.length) sh.getRange(2, 1, righe.length, 3).setValues(righe);
}

// key assente: pagina caricata prima di questa versione, la chiave la genera il server come prima
function arrivo(key = "ck-" + Utilities.getUuid(), quante) {
  if (!CK_RE.test(key)) return { errore: "chiave non valida" };
  const disp = dispositivi();
  const cic = foglio("cicli", ["giro", "ciclo", "confronti"]);
  pulisci(disp);
  const rd = riga(disp, key);
  if (rd) return { key, confronti: confronti(cic, JSON.parse(disp.getRange(rd, 2).getValue())) };
  if (!SCELTE_EMOZIONI.includes(quante)) return { errore: "scelta non valida" };

  // prima le unita' libere piu' vecchie, un'emozione per unita'; nello stesso ciclo emozioni in ordine casuale
  const occ = occupate(disp), unita = [], prese = new Set();
  for (let s = 0; unita.length < quante; s++) {
    if (s >= cic.getLastRow() - 1) {  // cicli finiti: nuovo giro
      const g = (cic.getLastRow() - 1) / N_CICLI;
      const righe = generaGiro().map((c, k) => [g, k, JSON.stringify(mescola(c))]);
      cic.getRange(cic.getLastRow() + 1, 1, righe.length, 3).setValues(righe);
    }
    const g = Math.floor(s / N_CICLI), k = s % N_CICLI;
    for (const e of mescola(EMOZIONI.map((_, i) => i)))
      if (unita.length < quante && !prese.has(e) && !occ.has(`${g}-${k}-${e}`)) { unita.push([g, k, e]); prese.add(e); }
  }
  const escluse = EMOZIONI.filter((_, e) => !prese.has(e)).join(", ");
  disp.appendRow([key, JSON.stringify(unita), new Date(), "", new Date(), "", escluse]);
  arretrati(cic, disp);
  return { key, confronti: confronti(cic, unita) };
}

function segnale(key) {
  const disp = dispositivi();
  const rd = riga(disp, key);
  if (!rd) return { errore: "device sconosciuto" };  // unita' gia' liberate: la pagina riparte con un device nuovo
  disp.getRange(rd, 5).setValue(new Date());
  return { ok: true };
}

function invia(body) {
  const disp = dispositivi();
  const rd = riga(disp, body.key);
  if (!rd) return { errore: "device sconosciuto" };
  const [, u, , completato] = disp.getRange(rd, 1, 1, 4).getValues()[0];
  if (completato) return { ok: true };  // doppio invio: nessuna riga duplicata

  // validazione: i confronti devono essere esattamente quelli delle unita' del device, piu' un'associazione per emozione
  const unita = JSON.parse(u);
  const cic = foglio("cicli", ["giro", "ciclo", "confronti"]);
  const attesi = confronti(cic, unita).map(([e, a, b]) => `${e}-${Math.min(a, b)}-${Math.max(a, b)}`).sort().join();
  const scelte = Array.isArray(body.scelte) ? body.scelte : [];
  const associazioni = Array.isArray(body.associazioni) ? body.associazioni : [];
  const ricevuti = scelte.map(s => `${s.e}-${Math.min(s.sx, s.dx)}-${Math.max(s.sx, s.dx)}`).sort().join();
  if (ricevuti !== attesi || scelte.some(s => s.lato !== "sx" && s.lato !== "dx") ||
      associazioni.map(a => a.e).sort().join() !== unita.map(([, , e]) => e).sort().join() ||
      associazioni.some(a => !EMOZIONI.includes(a.risposta))) {
    return { errore: "dati non validi" };
  }

  const tempo = t => typeof t === "number" ? Math.round(t * 10) / 10 : "";
  const comune = s => { const [g, k] = unita.find(([, , e]) => e === s.e); return [body.key, g, k, s.step]; };
  const r = foglio("risultati", ["mac", "giro", "ciclo", "step", "modello", "tempo_ms", "emozione",
    "modello_sx", "modello_dx", "timestamp"]);
  const righe = scelte.map(s => [...comune(s), MODELLI[s[s.lato]], tempo(s.tempo_ms), EMOZIONI[s.e],
    MODELLI[s.sx], MODELLI[s.dx], String(s.timestamp)]);
  r.getRange(r.getLastRow() + 1, 1, righe.length, righe[0].length).setValues(righe);
  const ra = foglio("risultati_associazione", ["mac", "giro", "ciclo", "step", "emozione_mostrata",
    "emozione_scelta", "tempo_ms", "timestamp"]);
  const righeA = associazioni.map(a => [...comune(a), EMOZIONI[a.e], a.risposta, tempo(a.tempo_ms), String(a.timestamp)]);
  ra.getRange(ra.getLastRow() + 1, 1, righeA.length, righeA[0].length).setValues(righeA);
  disp.getRange(rd, 4).setValue(new Date());
  // durata: inizio e risposte con lo stesso orologio (browser); dato non valido -> vuoto
  const sec = Math.round((Math.max(...[...scelte, ...associazioni].map(s => Date.parse(s.timestamp))) - Date.parse(body.inizio)) / 1000);
  disp.getRange(rd, 6).setValue(sec >= 0 && sec < 24 * 3600 ? `${Math.floor(sec / 60)} min, ${sec % 60} sec` : "");
  return { ok: true };
}
