# Versioni della webapp (webapp-abel)

Tutte le versioni: 19 modelli, 6 emozioni (ANGER, DISGUST, FEAR, JOY, SADNESS, SURPRISE). Per ogni confronto il partecipante vede l'originale e due modelli e sceglie il più fedele; per ogni emozione una domanda di associazione ("a quale emozione associ l'immagine?"). Stessa infrastruttura: sito statico su GitHub Pages, un Google Sheet con il suo Apps Script, campioni assegnati in ordine di arrivo (giro, campione), coppia liberata dopo 32 min senza segnali, durata della sessione in `dispositivi` come "X min, Y sec". Dettagli in `PROGETTO.md`.

| versione | ultima modifica | step | durata tipica | link | foglio / backend |
|---|---|---|---|---|---|
| v1 | 17/12/2026 16:39 | 120 (114 confronti + 6 associazioni) | ~12 min | https://edocap2003.github.io/webapp-abel/ | "webapp-abel" / `Code.gs` |
| v2 | 17/12/2026 17:51 | 120 / 100 / 80 / 60 a scelta | ~15 / 12,5 / 10 / 7,5 min | https://edocap2003.github.io/webapp-abel/v2/ | "webapp-abel-v2" / `Code_v2.gs` |
| v3 | 17/12/2026 17:31 | 114 (108 confronti + 6 associazioni) | ~11 min | https://edocap2003.github.io/webapp-abel/v3/ | "webapp-abel-v3" / `Code_v3.gs` |

## v1 – confronti bilanciati, tutte le emozioni

- Le 171 coppie di modelli di ogni emozione sono divise in 9 cicli hamiltoniani da 19 confronti (costruzione di Walecki su una permutazione casuale dei modelli).
- Un giro = 9 campioni: il campione k prende il ciclo k di ogni emozione → 6 × 19 = 114 confronti, ogni modello esattamente 2 volte per emozione; il giro copre tutte le 1026 coppie (171 × 6) senza ripetizioni.
- Confronti in ordine casuale, con l'emozione che cambia a ogni step; associazione prima del primo confronto di ogni emozione; 6 blocchi da 19, 5 pause da 10 s.
- Partecipanti (simulazione, potenza 80% di riconoscere il migliore): ~36 se il migliore batte il secondo il 65% delle volte, ~57 se il 60%.

## v2 – confronti bilanciati, numero di emozioni a scelta

- All'inizio il partecipante sceglie 120 (~15 min), 100 (~12,5 min), 80 (~10 min) o 60 (~7,5 min) scelte = 6/5/4/3 emozioni (19 confronti + 1 associazione per emozione).
- Stessi cicli della v1: unità = (giro, ciclo, emozione), 19 confronti con ogni modello 2 volte; un giro = 54 unità = tutte le 1026 coppie.
- Ogni partecipante prende un'unità per emozione: prima quelle arretrate (emozioni tenute fuori dai precedenti, annotate in `dispositivi.emozioni_escluse` e in `da_riassegnare`, o liberate da sessioni scadute), poi emozioni a caso del ciclo successivo.
- Un blocco da 19 per emozione, pause da 10 s tra i blocchi. Numero di partecipanti da ristimare.

## v3 – "chi vince regna"

- Per ogni emozione un torneo: i primi due della coda si sfidano, il perdente esce, il vincitore resta e affronta il prossimo della coda → 18 confronti per emozione.
- Un'emozione alla volta, in ordine casuale: associazione + 18 confronti, poi pausa da 10 s (5 pause).
- Code bilanciate: giro = 19 campioni; per ogni emozione un quadrato latino 19 × 19, quindi nel giro ogni modello occupa ogni posizione della coda una volta sola (chi entra presto deve vincere più confronti).
- I confronti dipendono dalle scelte: il server fissa solo le code e all'invio rigioca i tornei per controllare i dati. Il vincolo "ogni modello lo stesso numero di volte" non vale (il vincitore compare più volte).
- Numero di partecipanti non stimato (`potenza.py` non simula questo disegno).
