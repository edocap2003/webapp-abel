# Lab Training V2 – confronti a campioni + test di associazione

> V2 creata il 2026-12-10. La V1 ("chi vince regna") resta in `../webapp/`.

## 1. Campioni

- 6 emozioni (ANGER, DISGUST, FEAR, JOY, SADNESS, SURPRISE), 19 modelli → C(19,2) = 171 coppie per emozione.
- Per ogni emozione le 171 coppie sono mescolate e divise in 10 gruppi disgiunti: 9 da 17, 1 da 18 (~10%).
- Campione k = gruppi k delle 6 emozioni, mescolato: 9 campioni da 102 confronti, 1 da 108.
- **Giro** = i 10 campioni. Coprono tutti i 1026 confronti (171 × 6), senza ripetizioni.
- Assegnazione **in ordine di arrivo**: il device n (da 0) riceve giro n // 10, campione n % 10.
- Ogni 10 device nuovi si genera un **giro nuovo** (nuovo sampling e shuffling).
- Giri salvati in `data/campioni.json`; generati quando serve, mai rigenerati. All'avvio: errore se il file è stato fatto con altre emozioni/modelli.
- Un device che riparte (timeout o "No" al rientro) tiene giro e campione.

## 2. Sessione

- Confronti riordinati (deterministico, dal campione salvato) in modo che l'emozione **cambi a ogni confronto**.
- Test di associazione **prima del primo confronto di ogni emozione**: 6 associazioni, ordine = ordine di prima apparizione.
- Il campione è diviso in 6 blocchi (17 o 18 confronti); tra un blocco e l'altro **una pausa di 15 s** (5 pause).
- Dopo l'ultimo confronto: invio automatico e fine.
- Step totali: 102 + 6 = 108 (o 108 + 6 = 114).
- Lato sx/dx dei confronti casuale (seed su device, sessione e step); reload → stesso step.

## 3. Schermate

- **Istruzioni** (step 0): "Scegli la freccia a destra o a sinistra in base a quale espressione ti sembra replicare in maniera più fedele l'espressione in alto. Ogni tanto ci sarà una pausa e una breve domanda sulle emozioni."
- **Confronto**: in fila opzione sx, originale al centro, opzione dx; frecce ← → sotto le opzioni. Le tre foto compaiono insieme; le opzioni sono in bianco e nero e attenuate per 1 s, poi a colori e frecce sbloccate, `tempo_ms` da lì.
- **Pausa** (tra i blocchi): "Ora un attimo di pausa" + conto alla rovescia 15 s, poi "Si riprende con i confronti: scegli l'espressione più fedele a quella in alto. Premi un tasto qualsiasi." (se lo step dopo è un'associazione: "Ora vedrai un'immagine: scegli a quale emozione la associ.").
- **Associazione**: stessa schermata del confronto che segue (stesse foto, opzioni in grigio, frecce bloccate). Sotto l'originale: "A quale emozione associ l'immagine al centro?" e lista verticale di 6 radio button (Rabbia, Disgusto, Paura, Gioia, Tristezza, Sorpresa), ordine fisso. Selezionare un pallino invia subito la risposta. `tempo_ms` dal caricamento delle foto. Dopo la risposta i radio spariscono e dopo 1 s si sbloccano le frecce.
- Si prosegue con un tasto o un click/tocco. Rientro a sessione iniziata: "Riprendiamo da dove eravamo rimasti?" Sì/No (come V1).
- Fine: "Test finito. Aspetta qualche secondo…" → invio automatico → "Ora puoi chiudere la pagina."
- Negli URL solo indici (`/img/originale/<i>`, `/img/robot/<i>/<idx>`): nomi di emozioni e modelli mai visibili.

## 4. Output (scritti a fine sessione)

- `data/risultati.json` (confronti): `mac`, `giro`, `campione`, `step`, `modello` (vincitore), `tempo_ms`, `emozione`, `modello_sx`, `modello_dx`, `timestamp`.
- `data/risultati_associazione.json`: `mac`, `giro`, `campione`, `step`, `emozione_mostrata`, `emozione_scelta`, `tempo_ms`, `timestamp`.
- Download: `GET /risultati.json`, `GET /risultati_associazione.json`.

## 5. File e avvio

```
webapp_v2/
  app.py               server Flask
  templates/index.html UI (JS inline)
  avvia.command        doppio click per avviare
  data/                state.json, campioni.json, risultati*.json (creata a runtime, esclusa da Git)
```

- Foto lette da `../webapp/replay_photos/` (condivise con la V1).
- Porta **8001** (`http://<ip-del-computer>:8001`); la V1 usa la 8000, possono girare insieme.
- Identità device (MAC / cookie `ck-<uuid>`), timeout 30 min, stato persistente: come V1.

## 6. Limiti

- Un device abbandonato a metà lascia il suo campione scoperto: l'ordine di arrivo non lo riassegna.
- Device già completato: non può rifare il test (reset manuale in `data/state.json`).
- Non provato su telefono.
