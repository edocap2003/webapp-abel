// Test di Code_v3.gs ("chi vince regna") con il Google Sheet finto di test_code.mjs.  Avvio: node test_code_v3.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { crea } from "./test_code.mjs";

// sessione completa e valida: per ogni torneo, nell'ordine, associazione + 18 confronti (vincitore a caso)
function sessione(d) {
  const t = i => new Date(Date.UTC(2026, 0, 1, 10, 0, 6 * i)).toISOString();  // una risposta ogni 6 s dalle 10:00
  const scelte = [], associazioni = [];
  let step = 0;
  for (const [e, coda] of d.tornei) {
    associazioni.push({ step: ++step, e, risposta: "JOY", tempo_ms: 300, timestamp: t(step) });
    let re = coda[0];
    for (const sfidante of coda.slice(1)) {
      const [sx, dx] = Math.random() < .5 ? [re, sfidante] : [sfidante, re];
      const lato = Math.random() < .5 ? "sx" : "dx";
      scelte.push({ step: ++step, e, sx, dx, lato, tempo_ms: 500, timestamp: t(step) });
      re = lato === "sx" ? sx : dx;
    }
  }
  return { azione: "invia", key: d.key, inizio: t(0), scelte, associazioni };
}

const { post, fogli } = crea("Code_v3.gs");
const dev = Array.from({ length: 39 }, () => post({ azione: "arrivo" }));

// ordine di arrivo: device n -> giro n // 19, campione n % 19
dev.forEach((d, n) => assert.deepEqual([d.giro, d.campione], [Math.floor(n / 19), n % 19]));
assert.equal(fogli.campioni.righe.length - 1, 57);
for (const g of [0, 1]) {
  const giro = dev.slice(g * 19, g * 19 + 19).map(d => d.tornei);
  for (const tornei of giro) {
    assert.deepEqual(tornei.map(([e]) => e).sort(), [0, 1, 2, 3, 4, 5]);  // 6 tornei, uno per emozione
    for (const [, coda] of tornei) assert.deepEqual([...coda].sort((a, b) => a - b), [...Array(19).keys()]);  // tutti i modelli
  }
  // quadrato latino: per ogni emozione e posizione della coda, nel giro ogni modello compare una volta
  for (let e = 0; e < 6; e++)
    for (let j = 0; j < 19; j++)
      assert.equal(new Set(giro.map(t => t.find(([x]) => x === e)[1][j])).size, 19);
}
assert.notDeepEqual(dev[0].tornei, dev[19].tornei);  // giri diversi, code diverse

// invio valido -> 108 confronti + 6 associazioni; doppio invio ignorato; durata
const ok = sessione(dev[3]);
assert.equal(ok.scelte.length, 108);
assert.deepEqual(post(ok), { ok: true });
assert.deepEqual(post(ok), { ok: true });
assert.equal(fogli.risultati.righe.length - 1, 108);
assert.equal(fogli.risultati_associazione.righe.length - 1, 6);
const D = fogli.dispositivi.righe, rigaDi = k => D.find(r => r[0] === k);
assert.equal(rigaDi(dev[3].key)[6], "11 min, 24 sec");  // 114 risposte ogni 6 s

// dati non validi: sfidante sbagliato, vincitore che non e' quello in carica, scelta mancante, associazione mancante
const b = sessione(dev[4]);
const cambia = (i, f) => ({ ...b, scelte: b.scelte.map((s, j) => j === i ? f(s) : s) });
const altro = (s, ...no) => [...Array(19).keys()].find(m => !no.includes(m));
assert.equal(post(cambia(5, s => ({ ...s, sx: altro(s, s.sx, s.dx) }))).errore, "dati non validi");
assert.equal(post(cambia(5, s => ({ ...s, lato: s.lato === "sx" ? "dx" : "sx" }))).errore, "dati non validi");  // il seguito non torna
assert.equal(post({ ...b, scelte: b.scelte.slice(1) }).errore, "dati non validi");
assert.equal(post({ ...b, associazioni: b.associazioni.slice(1) }).errore, "dati non validi");
assert.equal(post(cambia(5, s => ({ ...s, lato: "x" }))).errore, "dati non validi");
assert.equal(fogli.risultati.righe.length - 1, 108);
assert.deepEqual(post(b), { ok: true });

// scadenza: coppia liberata e riassegnata con le stesse code
const vecchio = new Date(Date.now() - 40 * 60 * 1000);
rigaDi(dev[5].key)[3] = rigaDi(dev[5].key)[5] = vecchio;
const n1 = post({ azione: "arrivo", key: `ck-${randomUUID()}` });
assert.deepEqual([n1.giro, n1.campione, n1.tornei], [0, 5, dev[5].tornei]);
assert.equal(post(sessione(dev[5])).errore, "device sconosciuto");
console.log("ok");
