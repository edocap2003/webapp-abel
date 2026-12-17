"""Analisi dei confronti con il modello di Bradley-Terry: quale dei 19 modelli e' il migliore.

Dati: foglio "risultati" del Google Sheet (File > Scarica > CSV); ci sono solo sessioni completate.
Modello: P(sx batte dx) = logistica(forza_sx - forza_dx + lato), stimato come regressione logistica con
errori standard raggruppati per partecipante (le risposte della stessa persona non sono indipendenti).

1. Test globale: forze tutte uguali? (Wald con errori standard raggruppati, versione F: con ~50 partecipanti
   il chi2 da' troppi falsi positivi, verificato in simulazione)
2. Classifica: forze (media 0), errori standard, vittorie osservate; controllo della dipendenza:
   rapporto tra errori standard raggruppati e "ingenui" (scelte indipendenti) ~1 -> scelte quasi indipendenti
3. Migliore: il primo contro ciascuno degli altri 18 (Wald con t a partecipanti-1 gdl, correzione di Holm)
4. Probabilita' di essere il migliore: bootstrap sui partecipanti
5. Interazione modello x emozione: la classifica cambia tra emozioni? (rapporto di verosimiglianza con
   correzione di Rao-Scott per la dipendenza: 90 parametri sono troppi per un Wald raggruppato con ~50 partecipanti)
6. Classifiche per emozione (solo descrittive)
Avvio: python3 analisi_bt.py [risultati.csv]
"""
import sys
import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy.stats import chi2, f as fdist, t as tdist
from statsmodels.stats.multitest import multipletests

# ---------------------------------------------------------------- parametri
FILE_RISULTATI = "risultati.csv"  # CSV del foglio "risultati"
ALPHA = 0.05
BOOTSTRAP = 2000                  # ricampionamenti dei partecipanti
SEME = 0


def matrice(d, modelli, emozioni=None):
    """Intercetta (= preferenza per il lato sinistro), poi una colonna per modello tranne il primo (forza 0, riferimento):
    +1 se a sinistra, -1 se a destra. Con `emozioni`: in piu' le stesse colonne per ogni emozione tranne la prima
    (interazione: scarto delle forze di quell'emozione dalle forze comuni)."""
    sx, dx = d.modello_sx.map(modelli.index).to_numpy(), d.modello_dx.map(modelli.index).to_numpy()

    def blocco(righe):
        X = np.zeros((len(d), len(modelli)))
        X[righe, sx[righe]] = 1
        X[righe, dx[righe]] = -1
        return X[:, 1:]

    parti = [np.ones((len(d), 1)), blocco(np.arange(len(d)))]
    if emozioni:
        parti += [blocco(np.flatnonzero(d.emozione.to_numpy() == e)) for e in emozioni[1:]]
    return np.column_stack(parti)


def stima(d, modelli, emozioni=None, raggruppa=True):
    y = (d.modello == d.modello_sx).to_numpy(float)
    kw = {"cov_type": "cluster", "cov_kwds": {"groups": pd.factorize(d.mac)[0]}} if raggruppa else {}
    return sm.Logit(y, matrice(d, modelli, emozioni)).fit(disp=0, **kw)


def forze(r, n):
    """Forze dei modelli (riferimento = 0) e loro covarianza."""
    V = np.zeros((n, n))
    V[1:, 1:] = r.cov_params()[1:n, 1:n]
    return np.r_[0, r.params[1:n]], V


def analizza(d, bootstrap=BOOTSTRAP, seme=SEME):
    modelli = sorted(set(d.modello_sx) | set(d.modello_dx))
    emozioni = sorted(d.emozione.unique())
    n = len(modelli)
    out = {"modelli": modelli, "partecipanti": d.mac.nunique(), "confronti": len(d)}

    r = stima(d, modelli)
    b, V = forze(r, n)
    out["lato"] = (r.params[0], r.bse[0])

    r0 = stima(d, modelli, raggruppa=False)  # stessa stima puntuale, errori standard "ingenui"
    V0 = forze(r0, n)[1]

    # 1. test globale: forze tutte uguali (Wald con la covarianza raggruppata, F con G-q gdl al denominatore)
    G, q = d.mac.nunique(), n - 1
    W = r.params[1:n] @ np.linalg.solve(V[1:, 1:], r.params[1:n])
    F = W / q * (G - q) / (G - 1)
    out["globale"] = (F, (q, G - q), fdist.sf(F, q, G - q))

    # 2. classifica (forze centrate: media 0)
    C = np.eye(n) - 1 / n
    fc, sec, sec0 = C @ b, np.sqrt(np.diag(C @ V @ C.T)), np.sqrt(np.diag(C @ V0 @ C.T))
    vinte = d.modello.value_counts().reindex(modelli, fill_value=0)
    giocate = (d.modello_sx.value_counts().add(d.modello_dx.value_counts(), fill_value=0)).reindex(modelli)
    out["classifica"] = pd.DataFrame({"modello": modelli, "forza": fc, "es": sec, "vittorie": vinte.to_numpy() / giocate.to_numpy(),
                                      "confronti": giocate.to_numpy().astype(int), "es_rapporto": sec / sec0}
                                     ).sort_values("forza", ascending=False)
    out["effetto_disegno"] = float(np.mean((sec / sec0) ** 2))  # confronti "equivalenti indipendenti" = confronti / questo

    # 3. il primo contro ciascuno degli altri (Wald con la covarianza completa, Holm)
    i = int(b.argmax())
    altri = [j for j in range(n) if j != i]
    z = np.array([(b[i] - b[j]) / np.sqrt(V[i, i] + V[j, j] - 2 * V[i, j]) for j in altri])
    p = 2 * tdist.sf(np.abs(z), G - 1)
    rif, p_holm = multipletests(p, ALPHA, "holm")[:2]
    out["migliore"] = modelli[i]
    out["contro"] = pd.DataFrame({"contro": [modelli[j] for j in altri], "differenza": b[i] - b[altri], "z": z,
                                  "p": p, "p_holm": p_holm, "batte": rif}).sort_values("differenza")
    out["batte_tutti"] = bool(rif.all())

    # 4. probabilita' di essere il migliore: ricampiono i partecipanti
    rng, macs = np.random.default_rng(seme), d.mac.unique()
    gruppi = {m: g for m, g in d.groupby("mac")}
    primi = np.zeros(n)
    for k in range(bootstrap):
        db = pd.concat([gruppi[m].assign(mac=f"{m}#{t}") for t, m in enumerate(rng.choice(macs, len(macs)))])
        primi[int(forze(stima(db, modelli, raggruppa=False), n)[0].argmax())] += 1
    out["p_migliore"] = pd.Series(primi / max(bootstrap, 1), index=modelli).sort_values(ascending=False)

    # 5. interazione modello x emozione: rapporto di verosimiglianza diviso per l'effetto del disegno medio dei
    # parametri di interazione (Rao-Scott al primo ordine: traccia(V_ingenua^-1 V_raggruppata) / gdl)
    re0, re1 = stima(d, modelli, emozioni, raggruppa=False), stima(d, modelli, emozioni)
    gdl, I = (len(emozioni) - 1) * (n - 1), slice(n, None)
    lr = 2 * (re0.llf - r0.llf)
    delta = np.trace(np.linalg.solve(re0.cov_params()[I, I], re1.cov_params()[I, I])) / gdl
    out["interazione"] = (lr / delta, gdl, chi2.sf(lr / delta, gdl), lr, delta)

    # 6. classifiche per emozione (descrittive: con pochi soggetti le differenze non sono significative)
    per_e = {}
    for e in emozioni:
        be, Ve = forze(stima(d[d.emozione == e], modelli), n)
        per_e[e] = C @ be
    out["per_emozione"] = pd.DataFrame(per_e, index=modelli)
    return out


def stampa(o):
    print(f"{o['partecipanti']} partecipanti, {o['confronti']} confronti, {len(o['modelli'])} modelli")
    print(f"lato sinistro: {o['lato'][0]:+.3f} (es {o['lato'][1]:.3f})")
    s, g, p = o["globale"]
    print(f"\n1. forze tutte uguali? F = {s:.1f}, gdl = {g}, p = {p:.2g}")
    print("\n2. classifica (forza in logit, media 0; vittorie = quota di confronti vinti;"
          " es_rapporto = es raggruppato / es ingenuo)")
    print(o["classifica"].to_string(index=False, float_format="%.3f"))
    de = o["effetto_disegno"]
    print(f"dipendenza tra le scelte della stessa persona: effetto del disegno {de:.2f} -> i {o['confronti']} confronti"
          f" valgono come ~{o['confronti'] / de:.0f} indipendenti"
          + (" (scelte quasi indipendenti)" if de < 1.2 else ""))
    print(f"\n3. {o['migliore']} contro gli altri (Holm, alpha {ALPHA}): "
          + ("batte tutti" if o["batte_tutti"] else "NON batte tutti in modo significativo"))
    print(o["contro"].to_string(index=False, float_format="%.3g"))
    print("\n4. probabilita' di essere il migliore (bootstrap sui partecipanti)")
    print(o["p_migliore"][o["p_migliore"] > 0].to_string(float_format="%.3f"))
    s, g, p, lr, delta = o["interazione"]
    print(f"\n5. la classifica cambia tra emozioni? chi2 corretto = {s:.1f} (rapporto di verosimiglianza {lr:.1f}"
          f" / effetto del disegno {delta:.2f}), gdl = {g}, p = {p:.2g}")
    print("\n6. forze per emozione (descrittive)")
    pe = o["per_emozione"]
    print(pe.loc[o["classifica"].modello].to_string(float_format="%.2f"))
    print("primo per emozione: " + ", ".join(f"{e}: {pe[e].idxmax()}" for e in pe))


if __name__ == "__main__":
    stampa(analizza(pd.read_csv(sys.argv[1] if len(sys.argv) > 1 else FILE_RISULTATI)))
