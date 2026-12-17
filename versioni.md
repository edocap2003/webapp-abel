# Versioni della webapp (webapp-abel)

Tutte le versioni: 19 modelli, 6 emozioni (ANGER, DISGUST, FEAR, JOY, SADNESS, SURPRISE). Per ogni confronto il partecipante vede l'originale e due modelli e sceglie il più fedele; per ogni emozione una domanda di associazione ("a quale emozione associ l'immagine?"). Stessa infrastruttura: sito statico su GitHub Pages, un Google Sheet con il suo Apps Script, campioni assegnati in ordine di arrivo (giro, campione), coppia liberata dopo 32 min senza segnali, durata della sessione in `dispositivi` come "X min, Y sec". Dettagli in `PROGETTO.md`.

| versione | ultima modifica | step | durata tipica | link | foglio / backend |
|---|---|---|---|---|---|
| v1 | 17/12/2026 16:39 | 120 (114 confronti + 6 associazioni) | ~12 min | https://edocap2003.github.io/webapp-abel/ | "webapp-abel" / `Code.gs` |
| v2 | 17/12/2026 16:39 | 60 (57 confronti + 3 associazioni) | ~6 min | https://edocap2003.github.io/webapp-abel/v2/ | "webapp-abel-v2" / `Code_v2.gs` |
| v3 | 17/12/2026 17:31 | 114 (108 confronti + 6 associazioni) | ~11 min | https://edocap2003.github.io/webapp-abel/v3/ | "webapp-abel-v3" / `Code_v3.gs` |

## v1 – confronti bilanciati, tutte le emozioni

- Le 171 coppie di modelli di ogni emozione sono divise in 9 cicli hamiltoniani da 19 confronti (costruzione di Walecki su una permutazione casuale dei modelli).
- Un giro = 9 campioni: il campione k prende il ciclo k di ogni emozione → 6 × 19 = 114 confronti, ogni modello esattamente 2 volte per emozione; il giro copre tutte le 1026 coppie (171 × 6) senza ripetizioni.
- Confronti in ordine casuale, con l'emozione che cambia a ogni step; associazione prima del primo confronto di ogni emozione; 6 blocchi da 19, 5 pause da 10 s.
- Partecipanti (simulazione, potenza 80% di riconoscere il migliore): ~36 se il migliore batte il secondo il 65% delle volte, ~57 se il 60%.

## v2 – confronti bilanciati, metà delle emozioni

- Stessi cicli della v1, ma ogni campione ha **3 emozioni intere** (un'emozione non si può dimezzare restando bilanciata: 19 modelli, il minimo è un ciclo da 19).
- Per ogni ciclo k le 6 emozioni sono divise a caso in due terne: due campioni complementari si dividono le 6 emozioni → giro = 18 campioni, copre ancora le 1026 coppie.
- 57 confronti, ogni modello 2 volte per emozione presente; associazione solo per le 3 emozioni viste; 3 blocchi da 19, 2 pause.
- Circa il doppio dei partecipanti della v1, ognuno con metà tempo: ~45 (65%) / ~105 (60%).

## v3 – "chi vince regna"

- Per ogni emozione un torneo: i primi due della coda si sfidano, il perdente esce, il vincitore resta e affronta il prossimo della coda → 18 confronti per emozione.
- Un'emozione alla volta, in ordine casuale: associazione + 18 confronti, poi pausa da 10 s (5 pause).
- Code bilanciate: giro = 19 campioni; per ogni emozione un quadrato latino 19 × 19, quindi nel giro ogni modello occupa ogni posizione della coda una volta sola (chi entra presto deve vincere più confronti).
- I confronti dipendono dalle scelte: il server fissa solo le code e all'invio rigioca i tornei per controllare i dati. Il vincolo "ogni modello lo stesso numero di volte" non vale (il vincitore compare più volte).
- Numero di partecipanti non stimato (`potenza.py` non simula questo disegno); l'analisi Bradley–Terry (`analisi_bt.py`) funziona anche con questi dati.
