# Lab Training V2 – confronti a campioni + test di associazione

> V2 creata il 2026-12-10. La V1 ("chi vince regna") resta in `../webapp/`.
> 2026-12-17: 9 campioni bilanciati (§1) solo nella versione statica (`Code.gs`); `app.py` ha ancora 10 campioni da 17/18.

## 1. Campioni

- 6 emozioni (ANGER, DISGUST, FEAR, JOY, SADNESS, SURPRISE), 19 modelli → C(19,2) = 171 coppie per emozione.
- Per ogni emozione le 171 coppie sono divise in 9 gruppi disgiunti da 19: 9 cicli hamiltoniani (costruzione di Walecki) su una permutazione casuale dei modelli, nuova per ogni emozione. In ogni gruppo **ogni modello compare esattamente 2 volte**.
- Campione k = gruppi k delle 6 emozioni, mescolato: 9 campioni da 114 confronti. Per ogni emozione ogni modello compare lo stesso numero di volte (2) in tutti i campioni.
- **Giro** = i 9 campioni. Coprono tutti i 1026 confronti (171 × 6), senza ripetizioni.
- Assegnazione **in ordine di arrivo**: il device n (da 0) riceve giro n // 9, campione n % 9.
- Ogni 9 device nuovi si genera un **giro nuovo** (nuovo sampling e shuffling).
- Giri salvati in `data/campioni.json`; generati quando serve, mai rigenerati. All'avvio: errore se il file è stato fatto con altre emozioni/modelli.
- Un device che riparte (timeout o "No" al rientro) tiene giro e campione.

## 2. Sessione

- Confronti riordinati (deterministico, dal campione salvato) in modo che l'emozione **cambi a ogni confronto**.
- Test di associazione **prima del primo confronto di ogni emozione**: 6 associazioni, ordine = ordine di prima apparizione.
- Il campione è diviso in 6 blocchi da 19 confronti; tra un blocco e l'altro **una pausa di 10 s** (5 pause).
- Dopo l'ultimo confronto: invio automatico e fine.
- Step totali: 114 + 6 = 120.
- Lato sx/dx dei confronti casuale (seed su device, sessione e step); reload → stesso step.

## 3. Schermate

- **Istruzioni** (step 0): "Scegli la freccia a destra o a sinistra in base a quale espressione ti sembra replicare in maniera più fedele l'espressione al centro. Ogni tanto ci sarà una pausa e una breve domanda sulle emozioni."
- **Confronto**: in fila opzione sx, originale al centro, opzione dx; frecce ← → sotto le opzioni. Le tre foto compaiono insieme; le opzioni sono in bianco e nero e attenuate per 1 s, poi a colori e frecce sbloccate, `tempo_ms` da lì.
- **Pausa** (tra i blocchi): "Ora un attimo di pausa" + conto alla rovescia 10 s, poi "Si riprende con i confronti: scegli l'espressione più fedele a quella al centro. Premi un tasto qualsiasi." (se lo step dopo è un'associazione: "Ora vedrai un'immagine: scegli a quale emozione la associ.").
- **Associazione**: stessa schermata del confronto che segue (stesse foto, opzioni in grigio, frecce bloccate). Sotto l'originale: "A quale emozione associ l'immagine al centro?" e lista verticale di 6 radio button (Rabbia, Disgusto, Paura, Gioia, Tristezza, Sorpresa), ordine fisso. Selezionare un pallino invia subito la risposta. `tempo_ms` dal caricamento delle foto. Dopo la risposta i radio spariscono e dopo 1 s si sbloccano le frecce.
- **Telefono in orizzontale** (solo versione statica, §7; schermo orizzontale alto al massimo 500 px): la lista delle emozioni va a destra delle tre foto invece che sotto l'originale (colonna presente solo nell'associazione: nei confronti le tre foto usano tutta la larghezza); frecce sempre sotto le opzioni. Tutto dentro lo schermo senza scorrere (verificato a 844×390 e 667×375).
- **Telefono in verticale** (solo versione statica, §7; nelle istruzioni, nella pausa e nella domanda "al centro" diventa "in alto"): originale grande in alto, sotto le due opzioni affiancate con le frecce, poi la domanda e le 6 emozioni su 2 colonne (Rabbia, Disgusto, Paura | Gioia, Tristezza, Sorpresa). Foto ~170 px (opzioni) e ~200 px (originale) a 390×844; tutto dentro lo schermo anche a 360×640.
- Caricamento foto (versione statica): si aspettano gli eventi `load`/`error` delle immagini, non `img.decode()` (in Safari/WebKit a volte non si risolve mai: la pagina restava bloccata dopo l'associazione); il confronto dopo l'associazione ha le stesse foto e non aspetta niente.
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
  docs/                versione statica (GitHub Pages), vedi §7
  Code.gs              backend Google Apps Script della versione statica
  test_code.mjs        test di Code.gs (node test_code.mjs)
  potenza.py           simulazione: quanti partecipanti servono (§8)
  analisi_bt.py        analisi dei risultati con Bradley-Terry (§8)
  test_analisi.py      test di analisi_bt.py con dati simulati (python3 test_analisi.py)
```

- Foto lette da `../webapp/replay_photos_abel/` (condivise con la V1).
- Porta **8001** (`http://<ip-del-computer>:8001`); la V1 usa la 8000, possono girare insieme.
- Identità device (MAC / cookie `ck-<uuid>`), timeout 30 min, stato persistente: come V1.

## 6. Limiti

- Un device abbandonato a metà lascia il suo campione scoperto: l'ordine di arrivo non lo riassegna (nella versione statica sì, §7).
- Device già completato: non può rifare il test (reset manuale in `data/state.json`).
- Non provato su telefono.

## 7. Versione statica (GitHub Pages + Google Sheet)

> Aggiunta il 2026-12-15. Stessi campioni, sessione e schermate (§1–3); cambia dove gira la logica e dove vanno i dati.

- **Sito**: `docs/` pubblicato su https://edocap2003.github.io/webapp-abel/ (repo `webapp-abel` pubblico, Pages da `main` → `/docs`).
- **Backend**: `Code.gs` nel progetto Apps Script del Google Sheet "webapp-abel", distribuito come App web (esegui come: me; accesso: chiunque). URL in `docs/index.html` (`const API`).
- **Browser** (`docs/index.html`): calcola il piano degli step (stesso algoritmo di `app.py`, verificato identico), tiene lo stato del device in `localStorage` (chiave, giro, campione, step, lati, scelte), ripresa Sì/No. Un device nuovo chiede la coppia al server (`arrivo`) solo al primo tocco sulle istruzioni: le anteprime dei link (es. WhatsApp), che caricano la pagina senza toccarla, non occupano coppie.
  - chiave `ck-<uuid>` generata e salvata nel browser **prima** della richiesta `arrivo`: ricaricare o riprovare non crea un device nuovo.
  - `segnale` al server dopo le scelte (al più uno al minuto, in background).
  - sessione scaduta (30 min dall'ultima scelta o dall'inizio) o server che risponde "device sconosciuto": chiave buttata, nuovo `arrivo` (giro e campione possono cambiare), avviso "la sessione è ripartita".
- **Apps Script** (`doPost`, un device alla volta con lock):
  - `arrivo`: prima elimina da `dispositivi` i device non completati senza segnali da più di 32 min (30 del browser + 1 tra due segnali + 1 di margine); chiave già nota → stessa coppia; chiave nuova → **prima coppia (giro, campione) libera** in ordine (giro 0 campioni 0..8, giro 1, …), quindi prima le coppie dei device scaduti; genera un giro nuovo quando serve.
  - `segnale`: aggiorna `ultimo` del device; "device sconosciuto" se la riga è già stata eliminata.
  - `invia`: device sconosciuto (coppia già liberata) → rifiutato; altrimenti controlla che le scelte siano esattamente i confronti del campione + 6 associazioni, poi scrive le righe e in `dispositivi` la durata della sessione; doppio invio ignorato.
- **Fogli** (creati al primo uso): `campioni` (giri, confronti come indici), `dispositivi` (key, giro, campione, arrivo, completato, ultimo segnale, `durata` come "X min, Y sec"; solo device attivi o completati; `durata_minuti` = minuti dall'apertura della sessione, cioè la schermata delle istruzioni, all'ultima risposta, misurati con l'orologio del browser; include istruzioni e pause; vuota se il dato non è valido), `scaduti` (righe eliminate da `dispositivi`), `coppie_saltate` (creato a mano, solo formule: coppie di device scaduti non ancora riassegnate), `risultati` e `risultati_associazione` (stesse colonne dei JSON di §4; `mac` = `ck-<uuid>`). Download: File → Scarica → CSV.
- **Foto**: copiate in `docs/img/originale/<e>.jpg` e `docs/img/robot/<e>/<i>.jpg` (e = indice emozione, i = indice modello in ordine alfabetico, come `MODELLI` in `Code.gs`).
- **Differenze dalla versione Flask**:
  - niente MAC: l'identità è solo nel browser; cancellare i dati del sito o cambiare browser = device nuovo (campione nuovo).
  - a sessione finita il timeout non cancella le scelte: l'invio riprova finché non riesce.
  - un device scaduto perde la sua coppia, che va al prossimo arrivo; se poi finisce comunque (es. segnale perso), l'invio è rifiutato.
  - `timestamp` dal clock del browser.
- **Manutenzione**:
  - dopo modifiche a `Code.gs`: incollarlo nell'editor Apps Script, poi Gestisci deployment → Modifica → Nuova versione (stesso URL).
  - emozioni o modelli diversi: foglio nuovo, ricopiare le foto in `docs/img`, aggiornare `MODELLI` in `Code.gs`.
  - un'apertura di prova da un browser nuovo occupa un campione (dopo il tocco sulle istruzioni): se non completata si libera da sola dopo 32 min; se completata, cancellarne le righe in `dispositivi` e nei fogli dei risultati.
  - foglio in formato italiano: `tempo_ms` con la virgola (es. `500,1`).

## 8. Analisi statistica

> Aggiunta il 2026-12-17. Scopo: dire quale dei 19 modelli è il migliore.

- **Modello di Bradley–Terry**: P(sx batte dx) = logistica(forza_sx − forza_dx + lato). Stimato come regressione logistica (`statsmodels`), con errori standard raggruppati per partecipante: le scelte della stessa persona non sono indipendenti (gusti, abitudini, stanchezza). L'emozione che cambia a ogni step toglie solo la dipendenza tra step vicini.
- **`analisi_bt.py`**: legge il CSV del foglio `risultati` (File → Scarica → CSV, salvato come `risultati.csv`; i `*.csv` sono esclusi da Git). Passi:
  1. forze tutte uguali? Wald raggruppato in versione F (il chi2 con ~50 partecipanti dava il 43% di falsi positivi; la F il 4%, verificato in simulazione);
  2. classifica: forze (logit, media 0), errori standard, vittorie osservate; controllo della dipendenza: rapporto tra errori standard raggruppati e "ingenui" ed effetto del disegno (confronti equivalenti indipendenti);
  3. il primo contro ciascuno degli altri 18: Wald con t a (partecipanti − 1) gdl, correzione di Holm → "batte tutti" sì/no;
  4. probabilità di essere il migliore: bootstrap sui partecipanti (2000);
  5. interazione modello × emozione (la classifica cambia tra emozioni?): rapporto di verosimiglianza con correzione di Rao-Scott (90 parametri: troppi per un Wald raggruppato con ~50 partecipanti);
  6. classifiche per emozione, solo descrittive.
- **Quanti partecipanti** (`potenza.py`; potenza ≥ 80% di riconoscere il migliore con il passo 3):

  | il migliore batte il secondo… | classifica generale | per emozione |
  |---|---|---|
  | 65% delle volte | ~36 | ~135 |
  | 60% | ~57 (con 54: 78%) | ~270 |
  | 55% | > 108 | > 432 |

  Ipotesi: altri modelli distribuiti sotto il secondo (secondo vs ultimo ~82%), gusti personali con dev. std. 0,3 in logit, preferenza per il lato sinistro 0,1, stesso migliore per tutte le emozioni; 300 simulazioni per casella.
- **Piano**: almeno 54 partecipanti con sessione completata (6 giri). I primi 18–27 servono solo a stimare il distacco tra primo e secondo e a rifare `potenza.py`; il numero finale si fissa prima e il test si fa una volta sola alla fine (niente stop appena significativo).
- **Da decidere**: se escludere chi sbaglia molte risposte nel test di associazione (va deciso prima di guardare i risultati).
- Prima dell'analisi togliere dal CSV le sessioni di prova.

## 9. Versione v2 (numero di scelte a scelta del partecipante)

> Aggiunta il 2026-12-17 (57 confronti fissi); dal 2026-12-17 il partecipante sceglie quante scelte fare. La v1 resta online invariata.

- **Link**: https://edocap2003.github.io/webapp-abel/v2/ (pagina `docs/v2/index.html`, foto prese da `docs/img`).
- **Dati**: Google Sheet separato "webapp-abel-v2"; backend `Code_v2.gs` (deployment proprio, URL in `API` della pagina). Foglio id `1uZ6ThIwVAKaQfu34RfV5RlXuuNXo5ANqCGjwpovl1dw`, progetto Apps Script "webapp-abel-v2" (id `1MCnWuYMh3LIGbq9ZhdL5oYUlq4sjOCbUzVlVdAA7FSjbgw-F-sAQF-8s`), deployment versione 3 del 17/12/2026. Foglio ripulito al passaggio: schede `campioni` e `coppie_saltate` eliminate (backup in `data/`).
- **Scelta iniziale**: dopo le istruzioni il partecipante sceglie 120 (~15 min), 100 (~12,5 min), 80 (~10 min) o 60 (~7,5 min) scelte = 6/5/4/3 emozioni (per emozione 19 confronti + 1 associazione). Solo dopo la scelta il browser chiede i confronti al server (le anteprime dei link non occupano niente).
- **Unità**: le coppie di ogni emozione sono divise in 9 cicli hamiltoniani da 19 confronti (come v1, ogni modello 2 volte). Unità = (giro, ciclo, emozione); un giro = 9 cicli × 6 emozioni = 54 unità = tutte le 1026 coppie. Ogni partecipante prende un'unità per ciascuna delle sue emozioni: prima le unità libere più vecchie (emozioni tenute fuori dai precedenti o liberate da sessioni scadute), poi, nello stesso ciclo, emozioni in ordine casuale. Quindi le emozioni escluse vanno con priorità ai partecipanti successivi.
- **Fogli**: `cicli` (giro, ciclo, confronti delle 6 emozioni); `dispositivi` (key, unita, arrivo, completato, ultimo, durata, `emozioni_escluse`); `scaduti`; `da_riassegnare` (unità arretrate in attesa: giro, ciclo, emozione; riscritto a ogni arrivo); `risultati` e `risultati_associazione` con giro e ciclo dell'unità.
- **Sessione**: confronti a emozione alterna, associazione prima del primo confronto di ogni emozione, un blocco da 19 per emozione con pause da 10 s tra i blocchi. Validazione in `invia`: confronti esattamente quelli delle unità, un'associazione per emozione.
- **Browser**: chiave di localStorage `lab_training_v2_scelta`.
- **Test**: `node test_code_v2.mjs`.
- **Quanti partecipanti**: non ristimato per il numero variabile di emozioni (`potenza.py` simula solo 6 o 3 emozioni fisse: con 3 fisse servivano ~45 partecipanti al 65%, ~105 al 60%).

## 10. Versione v3 ("chi vince regna", 114 step)

> Aggiunta il 2026-12-17. Torneo della prima webapp (`../webapp/`), con l'infrastruttura di v1/v2. v1 e v2 restano invariate.

- **Link**: https://edocap2003.github.io/webapp-abel/v3/ (pagina `docs/v3/index.html`, foto da `docs/img`).
- **Dati**: Google Sheet separato "webapp-abel-v3", stessi fogli e colonne; backend `Code_v3.gs` (foglio id `1WDQzpIsYO5WxxwswM11xOG6_fmgNZlSMAplKmtIeg90`, progetto Apps Script "webapp-abel-v3", deployment versione 2 del 17/12/2026). In `campioni` la terza colonna è `tornei`: `[[emozione, [coda di 19 modelli]], ...]` in ordine di gioco.
- **Torneo** per ogni emozione: i primi due della coda si sfidano, il perdente esce, il vincitore resta e affronta il prossimo (18 confronti). Un'emozione alla volta, in ordine casuale: associazione + 18 confronti, pausa da 10 s tra un torneo e l'altro (5 pause). Totale 6 × 19 = 114 step (108 confronti + 6 associazioni).
- **Code bilanciate**: giro = 19 campioni (giro 0: campioni 0..18). Per ogni emozione un quadrato latino 19 × 19 (ciclico, con posizioni e modelli permutati a caso): nel giro ogni modello occupa ogni posizione della coda una volta sola.
- **Confronti decisi durante il test** (dipendono dalle scelte): il server fissa solo le code; il browser calcola la coppia dal vincitore in carica. In `invia` il server rigioca i tornei: ogni scelta deve essere tra il vincitore in carica e il prossimo della coda, altrimenti "dati non validi". Il vincolo "ogni modello lo stesso numero di volte" non vale: il vincitore compare più volte.
- "No" al rientro: i tornei ricominciano da capo (stesse code).
- **Browser**: chiave di localStorage `lab_training_v3`.
- **Test**: `node test_code_v3.mjs`.
- **Analisi**: `potenza.py` non simula questo disegno: il numero di partecipanti per la v3 non è stimato.
