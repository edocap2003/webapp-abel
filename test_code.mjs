// Test di Code.gs con un Google Sheet finto in memoria.  Avvio: node test_code.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import vm from "node:vm";

// Carica Code.gs con servizi Apps Script finti; ritorna {post(body), fogli}.
export function crea(file = "Code.gs") {
  const fogli = {};
  const foglio = righe => ({
    righe,
    appendRow: r => righe.push([...r]),
    deleteRow: r => righe.splice(r - 1, 1),
    clearContents: () => { righe.length = 0; },
    getLastRow: () => righe.length,
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => righe[r - 1][c - 1],
      getValues: () => righe.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)),
      setValue: v => { righe[r - 1][c - 1] = v; },
      setValues: vs => vs.forEach((v, i) => { righe[r - 1 + i] ??= []; righe[r - 1 + i].splice(c - 1, nc, ...v); }),
    }),
  });
  const ctx = {
    SpreadsheetApp: { flush() {}, getActive: () => ({
      getSheetByName: n => fogli[n] ?? null,
      insertSheet: n => (fogli[n] = foglio([])),
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: randomUUID },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: t => ({ setMimeType: () => t }) },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), ctx);
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }));
  return { post, fogli };
}

// sessione completa e valida per un device (risposte a caso; un'associazione per ogni emozione dei suoi confronti)
export function sessione(d) {
  const t = i => new Date(Date.UTC(2026, 0, 1, 10, 0, 6 * i)).toISOString();  // una risposta ogni 6 s dalle 10:00
  const scelte = d.confronti.map(([e, a, b], i) => ({ step: i + 1, e, sx: a, dx: b, lato: i % 2 ? "sx" : "dx", tempo_ms: 500, timestamp: t(i + 1) }));
  const associazioni = [...new Set(d.confronti.map(([e]) => e))].map(e => ({ step: e, e, risposta: "JOY", tempo_ms: 300, timestamp: t(e) }));
  return { azione: "invia", key: d.key, inizio: t(0), scelte, associazioni };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { post, fogli } = crea();
  const dev = Array.from({ length: 21 }, () => post({ azione: "arrivo" }));

  // ordine di arrivo: device n -> giro n // 9, campione n % 9; un giro nuovo ogni 9 device
  dev.forEach((d, n) => assert.deepEqual([d.giro, d.campione], [Math.floor(n / 9), n % 9]));
  assert.equal(fogli.campioni.righe.length - 1, 27);
  // un giro copre tutte le 171 coppie x 6 emozioni, senza ripetizioni; 9 campioni da 114
  // e in ogni campione ogni modello compare esattamente 2 volte per emozione
  for (const g of [0, 1]) {
    const giro = dev.slice(g * 9, g * 9 + 9).map(d => d.confronti);
    assert.deepEqual(giro.map(c => c.length), Array(9).fill(114));
    assert.equal(new Set(giro.flat().map(([e, a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}-${e}`)).size, 1026);
    for (const c of giro) {
      const conta = {};
      for (const [e, a, b] of c) for (const m of [a, b]) conta[`${e}-${m}`] = (conta[`${e}-${m}`] ?? 0) + 1;
      assert.equal(Object.keys(conta).length, 6 * 19);
      assert.ok(Object.values(conta).every(n => n === 2));
    }
  }

  // invio valido -> righe con i nomi; doppio invio -> nessuna riga duplicata
  const ok = sessione(dev[3]);
  assert.deepEqual(post(ok), { ok: true });
  assert.deepEqual(post(ok), { ok: true });
  assert.equal(fogli.risultati.righe.length - 1, 114);
  assert.equal(fogli.risultati_associazione.righe.length - 1, 6);
  // riga 2 = secondo confronto, lato "sx": modello vincitore = modello_sx = MODELLI[a]
  const [e, a, b2] = dev[3].confronti[1];
  const MODELLI = vm.runInNewContext(readFileSync(new URL("Code.gs", import.meta.url), "utf8") + ";MODELLI");
  assert.deepEqual(fogli.risultati.righe[2].slice(0, 9),
    [dev[3].key, 0, 3, 2, MODELLI[a], 500, ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"][e], MODELLI[a], MODELLI[b2]]);
  assert.ok(fogli.dispositivi.righe[4][4]);  // completato
  assert.deepEqual(fogli.dispositivi.righe[0].slice(5), ["ultimo", "durata"]);
  assert.equal(fogli.dispositivi.righe[4][6], "11 min, 24 sec");  // 114 risposte ogni 6 s dall'inizio
  assert.deepEqual(post({ ...sessione(dev[7]), inizio: undefined }), { ok: true });  // pagina vecchia senza inizio
  assert.equal(fogli.dispositivi.righe[8][6], "");

  // dati non validi: confronto mancante, lato sbagliato, associazione mancante, device sconosciuto
  const b = sessione(dev[4]);
  assert.equal(post({ ...b, scelte: b.scelte.slice(1) }).errore, "dati non validi");
  assert.equal(post({ ...b, scelte: [{ ...b.scelte[0], lato: "x" }, ...b.scelte.slice(1)] }).errore, "dati non validi");
  assert.equal(post({ ...b, associazioni: b.associazioni.slice(1) }).errore, "dati non validi");
  assert.equal(post({ ...b, key: "ck-falso" }).errore, "device sconosciuto");
  assert.equal(fogli.risultati.righe.length - 1, 228);  // dev[3] e dev[7]: nessuna riga in piu' dagli invii non validi

  // chiave dal browser: un secondo arrivo con la stessa chiave (ricaricamento, nuovo tentativo) non crea un device nuovo
  const key = `ck-${randomUUID()}`, righe = fogli.dispositivi.righe.length;
  const a1 = post({ azione: "arrivo", key }), a2 = post({ azione: "arrivo", key });
  assert.equal(a1.key, key);
  assert.deepEqual(a2, a1);
  assert.equal(fogli.dispositivi.righe.length, righe + 1);
  assert.deepEqual([a1.giro, a1.campione], [2, 3]);  // 22esimo device
  assert.equal(post({ azione: "arrivo", key: "ck-falso" }).errore, "chiave non valida");
  assert.equal(fogli.dispositivi.righe.length, righe + 1);
  assert.deepEqual(post(sessione(a1)), { ok: true });  // la chiave del browser vale anche per l'invio

  // scadenza: device non completati senza segnali da piu' di 32 min -> riga eliminata, coppia riassegnata al prossimo arrivo
  const D = fogli.dispositivi.righe, vecchio = new Date(Date.now() - 40 * 60 * 1000);
  const rigaDi = k => D.find(r => r[0] === k);
  assert.equal(D[0][5], "ultimo");
  rigaDi(dev[5].key)[3] = rigaDi(dev[5].key)[5] = vecchio;  // scaduto (giro 0, campione 5)
  rigaDi(dev[8].key)[3] = vecchio; rigaDi(dev[8].key)[5] = "";  // riga senza "ultimo": conta l'arrivo
  rigaDi(dev[3].key)[3] = rigaDi(dev[3].key)[5] = vecchio;  // completato: non scade mai
  assert.deepEqual(post({ azione: "segnale", key: dev[6].key }), { ok: true });
  assert.ok(rigaDi(dev[6].key)[5] > vecchio);  // segnale aggiorna "ultimo"
  const n1 = post({ azione: "arrivo", key: `ck-${randomUUID()}` }), n2 = post({ azione: "arrivo", key: `ck-${randomUUID()}` });
  assert.deepEqual([n1.giro, n1.campione, n2.giro, n2.campione], [0, 5, 0, 8]);  // prima le coppie liberate, in ordine
  assert.ok(!rigaDi(dev[5].key) && !rigaDi(dev[8].key) && rigaDi(dev[3].key));
  assert.deepEqual(fogli.scaduti.righe.slice(1).map(r => [r[0], r[1], r[2]]), [[dev[5].key, 0, 5], [dev[8].key, 0, 8]]);  // righe eliminate annotate
  assert.deepEqual(n1.confronti, dev[5].confronti);  // stessa coppia = stessi confronti
  const n3 = post({ azione: "arrivo", key: `ck-${randomUUID()}` });
  assert.deepEqual([n3.giro, n3.campione], [2, 4]);  // nessuna coppia libera: la prossima dopo quelle occupate
  assert.equal(post({ azione: "segnale", key: dev[5].key }).errore, "device sconosciuto");
  assert.equal(post(sessione(dev[5])).errore, "device sconosciuto");  // invio dopo la scadenza: rifiutato
  console.log("ok");
}
