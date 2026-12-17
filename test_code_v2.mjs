// Test di Code_v2.gs (campioni da 3 emozioni, 57 confronti) con il Google Sheet finto di test_code.mjs.  Avvio: node test_code_v2.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { crea, sessione } from "./test_code.mjs";

const { post, fogli } = crea("Code_v2.gs");
const dev = Array.from({ length: 37 }, () => post({ azione: "arrivo" }));

// ordine di arrivo: device n -> giro n // 18, campione n % 18; un giro nuovo ogni 18 device
dev.forEach((d, n) => assert.deepEqual([d.giro, d.campione], [Math.floor(n / 18), n % 18]));
assert.equal(fogli.campioni.righe.length - 1, 54);
for (const g of [0, 1]) {
  const giro = dev.slice(g * 18, g * 18 + 18).map(d => d.confronti);
  // 18 campioni da 57 confronti, 3 emozioni ciascuno; un giro copre tutte le 171 coppie x 6 emozioni, senza ripetizioni
  assert.deepEqual(giro.map(c => c.length), Array(18).fill(57));
  assert.equal(new Set(giro.flat().map(([e, a, b]) => `${e}-${Math.min(a, b)}-${Math.max(a, b)}`)).size, 1026);
  const emo = giro.map(c => [...new Set(c.map(([e]) => e))].sort());
  assert.ok(emo.every(x => x.length === 3));
  // campioni 2k e 2k+1: emozioni complementari (insieme tutte e 6)
  for (let k = 0; k < 9; k++) assert.deepEqual([...emo[2 * k], ...emo[2 * k + 1]].sort(), [0, 1, 2, 3, 4, 5]);
  // ogni modello compare esattamente 2 volte per ogni emozione presente
  for (const c of giro) {
    const conta = {};
    for (const [e, a, b] of c) for (const m of [a, b]) conta[`${e}-${m}`] = (conta[`${e}-${m}`] ?? 0) + 1;
    assert.equal(Object.keys(conta).length, 3 * 19);
    assert.ok(Object.values(conta).every(n => n === 2));
  }
}

// invio: 57 confronti + 3 associazioni (solo le emozioni del campione)
const ok = sessione(dev[3]);
assert.equal(ok.associazioni.length, 3);
const assente = [0, 1, 2, 3, 4, 5].find(e => !ok.associazioni.some(a => a.e === e));
assert.equal(post({ ...ok, associazioni: [...ok.associazioni.slice(1), { ...ok.associazioni[0], e: assente }] }).errore, "dati non validi");
assert.equal(post({ ...ok, associazioni: [...ok.associazioni, { ...ok.associazioni[0], e: assente }] }).errore, "dati non validi");
assert.equal(post({ ...ok, associazioni: ok.associazioni.slice(1) }).errore, "dati non validi");
assert.deepEqual(post(ok), { ok: true });
assert.deepEqual(post(ok), { ok: true });  // doppio invio ignorato
assert.equal(fogli.risultati.righe.length - 1, 57);
assert.equal(fogli.risultati_associazione.righe.length - 1, 3);
const D = fogli.dispositivi.righe, rigaDi = k => D.find(r => r[0] === k);
assert.equal(rigaDi(dev[3].key)[6], "5 min, 42 sec");  // 57 risposte ogni 6 s dall'inizio
assert.equal(D[0][6], "durata");

// scadenza: coppia liberata e riassegnata al prossimo arrivo, con gli stessi confronti
const vecchio = new Date(Date.now() - 40 * 60 * 1000);
rigaDi(dev[5].key)[3] = rigaDi(dev[5].key)[5] = vecchio;
const n1 = post({ azione: "arrivo", key: `ck-${randomUUID()}` });
assert.deepEqual([n1.giro, n1.campione], [0, 5]);
assert.deepEqual(n1.confronti, dev[5].confronti);
assert.equal(post(sessione(dev[5])).errore, "device sconosciuto");
const n2 = post({ azione: "arrivo", key: `ck-${randomUUID()}` });
assert.deepEqual([n2.giro, n2.campione], [2, 1]);  // 37 device + quello sopra: prossima coppia libera
console.log("ok");
