// Test di Code_v2.gs (scelta di 6/5/4/3 emozioni, unita' arretrate riassegnate) con il Google Sheet finto di test_code.mjs.
// Avvio: node test_code_v2.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { crea, sessione } from "./test_code.mjs";

const EMO = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"];
const { post, fogli } = crea("Code_v2.gs");
const arriva = emozioni => post({ azione: "arrivo", key: `ck-${randomUUID()}`, emozioni });
const emozioni = d => [...new Set(d.confronti.map(([e]) => e))].sort();
const D = () => fogli.dispositivi.righe, rigaDi = k => D().find(r => r[0] === k);
const unita = d => JSON.parse(rigaDi(d.key)[1]);

// ogni device: 19 confronti per emozione scelta, ogni modello 2 volte per emozione
function bilanciato(d, n) {
  assert.equal(d.confronti.length, 19 * n);
  assert.equal(emozioni(d).length, n);
  const conta = {};
  for (const [e, a, b] of d.confronti) for (const m of [a, b]) conta[`${e}-${m}`] = (conta[`${e}-${m}`] ?? 0) + 1;
  assert.equal(Object.keys(conta).length, 19 * n);
  assert.ok(Object.values(conta).every(x => x === 2));
}

assert.equal(arriva(7).errore, "scelta non valida");
assert.equal(post({ azione: "arrivo", key: `ck-${randomUUID()}` }).errore, "scelta non valida");

// 4 emozioni: tutte dal ciclo 0; le 2 escluse annotate e messe in da_riassegnare
const d1 = arriva(4);
bilanciato(d1, 4);
assert.ok(unita(d1).every(([g, k]) => g === 0 && k === 0));
const escluse1 = EMO.filter((_, e) => !emozioni(d1).includes(e));
assert.equal(rigaDi(d1.key)[6], escluse1.join(", "));
assert.deepEqual(fogli.da_riassegnare.righe.slice(1), escluse1.map(n => [0, 0, n]));
assert.equal(fogli.cicli.righe.length - 1, 9);

// il prossimo (6 emozioni) prende per prime le 2 arretrate del ciclo 0, le altre 4 dal ciclo 1
const d2 = arriva(6);
bilanciato(d2, 6);
const u2 = unita(d2);
assert.deepEqual(u2.filter(([, k]) => k === 0).map(([, , e]) => EMO[e]).sort(), escluse1);
assert.equal(u2.filter(([, k]) => k === 1).length, 4);
assert.equal(rigaDi(d2.key)[6], "");
assert.equal(fogli.da_riassegnare.righe.length - 1, 2);  // le 2 rimaste del ciclo 1

// ricaricamento con la stessa chiave: stesse unita', nessuna riga nuova
const righe = D().length;
const r2 = post({ azione: "arrivo", key: d2.key, emozioni: 3 });
assert.deepEqual(r2.confronti.map(String).sort(), d2.confronti.map(String).sort());
assert.equal(D().length, righe);

// tanti arrivi con scelte miste: nessuna unita' doppia; il giro 0 completo copre le 1026 coppie una volta sola
const dev = [d1, d2];
for (const n of [3, 5, 6, 4, 3, 6, 5, 4, 6, 3, 5, 6, 4, 6]) { const d = arriva(n); bilanciato(d, n); dev.push(d); }
const tutte = dev.flatMap(d => unita(d).map(String));
assert.equal(new Set(tutte).size, tutte.length);
assert.ok(tutte.length > 54 && fogli.cicli.righe.length - 1 === 18);  // gia' nel giro 1
const giro0 = dev.flatMap(d => d.confronti.filter(([e]) => unita(d).some(([g, , x]) => g === 0 && x === e)));
assert.equal(giro0.length, 1026);
assert.equal(new Set(giro0.map(([e, a, b]) => `${e}-${Math.min(a, b)}-${Math.max(a, b)}`)).size, 1026);
assert.ok(fogli.da_riassegnare.righe.slice(1).every(([g]) => g === 1));  // nessun arretrato nel giro 0

// invio: righe con giro e ciclo dell'unita'; doppio invio ignorato; durata
const ok = sessione(d1);
assert.equal(ok.associazioni.length, 4);
const assente = [0, 1, 2, 3, 4, 5].find(e => !emozioni(d1).includes(e));
assert.equal(post({ ...ok, associazioni: [...ok.associazioni.slice(1), { ...ok.associazioni[0], e: assente }] }).errore, "dati non validi");
assert.equal(post({ ...ok, associazioni: ok.associazioni.slice(1) }).errore, "dati non validi");
assert.equal(post({ ...ok, scelte: ok.scelte.slice(1) }).errore, "dati non validi");
assert.deepEqual(post(ok), { ok: true });
assert.deepEqual(post(ok), { ok: true });
assert.equal(fogli.risultati.righe.length - 1, 76);
assert.ok(fogli.risultati.righe.slice(1).every(r => r[1] === 0 && r[2] === 0));  // giro 0, ciclo 0
assert.equal(fogli.risultati_associazione.righe.length - 1, 4);
assert.ok(rigaDi(d1.key)[3]);  // completato
assert.equal(rigaDi(d1.key)[5], "7 min, 36 sec");  // 76 risposte ogni 6 s
assert.deepEqual(D()[0], ["key", "unita", "arrivo", "completato", "ultimo", "durata", "emozioni_escluse"]);

// scadenza: unita' del device liberate e riassegnate per prime al prossimo arrivo
assert.deepEqual(post({ azione: "segnale", key: d2.key }), { ok: true });
const vecchio = new Date(Date.now() - 40 * 60 * 1000);
rigaDi(d2.key)[2] = rigaDi(d2.key)[4] = vecchio;
const d3 = arriva(6);
assert.deepEqual(unita(d3).map(String).sort(), u2.map(String).sort());
assert.equal(fogli.scaduti.righe.length - 1, 1);
assert.equal(post({ azione: "segnale", key: d2.key }).errore, "device sconosciuto");
assert.equal(post(sessione(d2)).errore, "device sconosciuto");
console.log("ok");
