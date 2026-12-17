"""Quanti partecipanti servono per dire quale dei 19 modelli e' il migliore (simulazione, modello di Bradley-Terry).

Ogni partecipante simulato riceve un campione come in Code.gs: per ogni emozione un ciclo hamiltoniano di 19 coppie
(ogni modello 2 volte), giri da 9 campioni. Risposte generate da Bradley-Terry con variabilita' tra partecipanti e
preferenza per un lato. Analisi: regressione logistica (BT) con errori standard raggruppati per partecipante;
"migliore riconosciuto" = il modello vero migliore e' primo nella stima e batte ciascuno degli altri 18 (Wald con t, Holm).
Avvio: python3 potenza.py
"""
import numpy as np
from multiprocessing import Pool
from scipy.stats import t as tdist
import statsmodels.api as sm

# ---------------------------------------------------------------- parametri
N_MODELLI = 19
N_EMOZIONI = 6
N_CAMPIONI = 9                       # campioni per giro (Code.gs)
ALPHA = 0.05
P_MIGLIORE = [0.55, 0.60, 0.65]      # probabilita' che il migliore batta il secondo
SCALA_ALTRI = 1.5                    # logit: dal secondo all'ultimo modello (il secondo batte l'ultimo con p ~0.82)
TAU = 0.3                            # dev. std. (logit) dei gusti personali di ogni partecipante sui punteggi
LATO = 0.1                           # logit: preferenza per il lato sinistro
N_SOGGETTI = {"globale": [9, 18, 27, 36, 54, 72, 108],             # tutte le emozioni insieme
              "per emozione": [27, 54, 108, 162, 216, 324, 432]}  # classifica di una sola emozione
RIPETIZIONI = 300
SEME = 0


def cicli(rng):
    """Le 171 coppie divise in 9 cicli hamiltoniani (Walecki) su una permutazione casuale dei modelli."""
    m, p = (N_MODELLI - 1) // 2, rng.permutation(N_MODELLI)
    out = []
    for k in range(N_CAMPIONI):
        c = [2 * m] + [(k + ((j + 1) // 2 if j % 2 else 2 * m - j // 2)) % (2 * m) for j in range(2 * m)]
        out.append([(p[c[j]], p[c[(j + 1) % len(c)]]) for j in range(len(c))])
    return out


def simula(n, forza, emozioni, rng):
    """Righe (a, b, vince_a, soggetto, emozione) per n partecipanti; a = modello a sinistra."""
    righe = []
    for g in range(-(-n // N_CAMPIONI)):
        giro = [cicli(rng) for _ in range(emozioni)]
        for k in range(min(N_CAMPIONI, n - g * N_CAMPIONI)):
            s = g * N_CAMPIONI + k
            f = forza + rng.normal(0, TAU, N_MODELLI)
            for e in range(emozioni):
                for a, b in giro[e][k]:
                    if rng.random() < .5:
                        a, b = b, a
                    righe.append((a, b, rng.random() < 1 / (1 + np.exp(-(f[a] - f[b] + LATO))), s, e))
    return np.array(righe)


def matrice(d):
    """Colonne: +1 modello a sinistra, -1 a destra; la colonna del modello 0 (forza 0) diventa l'intercetta = lato."""
    X = np.zeros((len(d), N_MODELLI))
    X[np.arange(len(d)), d[:, 0]] = 1
    X[np.arange(len(d)), d[:, 1]] = -1
    X[:, 0] = 1
    return X


def riconosce(d):
    """Bradley-Terry come regressione logistica; True se il migliore vero (modello 0) batte tutti (Holm)."""
    r = sm.Logit(d[:, 2], matrice(d)).fit(disp=0, cov_type="cluster", cov_kwds={"groups": d[:, 3]})
    b, C = r.params, r.cov_params()
    beta, V = np.r_[0, b[1:]], np.zeros((N_MODELLI, N_MODELLI))
    V[1:, 1:] = C[1:, 1:]
    if beta.argmax() != 0:
        return False
    altri = np.arange(1, N_MODELLI)
    z = (beta[0] - beta[altri]) / np.sqrt(V[0, 0] + V[altri, altri] - 2 * V[0, altri])
    p = np.sort(2 * tdist.sf(np.abs(z), len(np.unique(d[:, 3])) - 1))  # come analisi_bt.py
    return bool(np.all(p <= ALPHA / (len(p) - np.arange(len(p)))))  # Holm: tutti rifiutati


def potenza(args):
    n, pm, emozioni, seme = args
    rng = np.random.default_rng(seme)
    forza = np.r_[np.log(pm / (1 - pm)), -np.linspace(0, SCALA_ALTRI, N_MODELLI - 1)]
    return np.mean([riconosce(simula(n, forza, emozioni, rng)) for _ in range(RIPETIZIONI)])


if __name__ == "__main__":
    # verifica: con molti dati la stima ritrova i punteggi veri
    rng = np.random.default_rng(SEME)
    vera = np.r_[0.5, -np.linspace(0, SCALA_ALTRI, N_MODELLI - 1)]
    d = simula(900, vera, N_EMOZIONI, rng)
    b = sm.Logit(d[:, 2], matrice(d)).fit(disp=0).params
    assert np.abs(np.r_[0, b[1:]] - (vera - vera[0])).max() < 0.15, b
    assert abs(b[0] - LATO) < 0.05, b[0]

    for nome, ns in N_SOGGETTI.items():
        emozioni = N_EMOZIONI if nome == "globale" else 1
        lavori = [(n, pm, emozioni, SEME + i) for i, (pm, n) in enumerate((pm, n) for pm in P_MIGLIORE for n in ns)]
        with Pool() as pool:
            ris = pool.map(potenza, lavori)
        print(f"\n{nome}: potenza (quota di simulazioni in cui il migliore e' riconosciuto)")
        print("p(migliore > secondo) " + " ".join(f"{n:>6}" for n in ns))
        for i, pm in enumerate(P_MIGLIORE):
            print(f"{pm:>21.2f} " + " ".join(f"{x:>6.2f}" for x in ris[i * len(ns):(i + 1) * len(ns)]))
