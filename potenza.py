"""Quanti partecipanti servono per dire quale dei 19 modelli e' il migliore (simulazione, modello di Bradley-Terry).

Ogni partecipante simulato riceve un campione come in Code.gs (6 emozioni, 114 confronti, giri da 9) o Code_v2.gs
(3 emozioni, 57 confronti, giri da 18): per ogni emozione del campione un ciclo hamiltoniano di 19 coppie (ogni modello
2 volte); i campioni dello stesso ciclo si dividono le 6 emozioni. Risposte generate da Bradley-Terry con variabilita' tra partecipanti e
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
N_CICLI = (N_MODELLI - 1) // 2       # 9 cicli hamiltoniani per emozione
VERSIONI = {"v1, 114 confronti": 6, "v2, 57 confronti": 3}  # emozioni per campione (Code.gs, Code_v2.gs)
ALPHA = 0.05
P_MIGLIORE = [0.55, 0.60, 0.65]      # probabilita' che il migliore batta il secondo
SCALA_ALTRI = 1.5                    # logit: dal secondo all'ultimo modello (il secondo batte l'ultimo con p ~0.82)
TAU = 0.3                            # dev. std. (logit) dei gusti personali di ogni partecipante sui punteggi
LATO = 0.1                           # logit: preferenza per il lato sinistro
N_SOGGETTI = {6: {"globale": [9, 18, 27, 36, 54, 72, 108],                 # tutte le emozioni insieme
                  "per emozione": [27, 54, 108, 162, 216, 324, 432]},     # classifica di una sola emozione
              3: {"globale": [18, 36, 54, 72, 90, 108, 144],
                  "per emozione": [54, 108, 216, 324, 432, 540, 648]}}
RIPETIZIONI = 300
SEME = 0


def cicli(rng):
    """Le 171 coppie divise in 9 cicli hamiltoniani (Walecki) su una permutazione casuale dei modelli."""
    m, p = (N_MODELLI - 1) // 2, rng.permutation(N_MODELLI)
    out = []
    for k in range(N_CICLI):
        c = [2 * m] + [(k + ((j + 1) // 2 if j % 2 else 2 * m - j // 2)) % (2 * m) for j in range(2 * m)]
        out.append([(p[c[j]], p[c[(j + 1) % len(c)]]) for j in range(len(c))])
    return out


def simula(n, forza, per_campione, rng):
    """Righe (a, b, vince_a, soggetto, emozione) per n partecipanti con `per_campione` emozioni ciascuno (6 = Code.gs,
    3 = Code_v2.gs); a = modello a sinistra."""
    gruppi = N_EMOZIONI // per_campione
    righe = []
    for g in range(-(-n // (N_CICLI * gruppi))):
        giro = [cicli(rng) for _ in range(N_EMOZIONI)]
        campioni = [(k, emo) for k in range(N_CICLI)
                    for emo in np.split(rng.permutation(N_EMOZIONI), gruppi)]  # ciclo k, emozioni del campione
        for i, (k, emo) in enumerate(campioni[:n - g * len(campioni)]):
            s = g * len(campioni) + i
            f = forza + rng.normal(0, TAU, N_MODELLI)
            for e in emo:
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
    """Quota di simulazioni con il migliore riconosciuto; per_emozione: solo i confronti dell'emozione 0."""
    n, pm, per_campione, per_emozione, seme = args
    rng = np.random.default_rng(seme)
    forza = np.r_[np.log(pm / (1 - pm)), -np.linspace(0, SCALA_ALTRI, N_MODELLI - 1)]
    def dati():
        d = simula(n, forza, per_campione, rng)
        return d[d[:, 4] == 0] if per_emozione else d
    return np.mean([riconosce(dati()) for _ in range(RIPETIZIONI)])


if __name__ == "__main__":
    # verifica: con molti dati la stima ritrova i punteggi veri
    rng = np.random.default_rng(SEME)
    vera = np.r_[0.5, -np.linspace(0, SCALA_ALTRI, N_MODELLI - 1)]
    d = simula(900, vera, N_EMOZIONI, rng)
    b = sm.Logit(d[:, 2], matrice(d)).fit(disp=0).params
    assert np.abs(np.r_[0, b[1:]] - (vera - vera[0])).max() < 0.15, b
    assert abs(b[0] - LATO) < 0.05, b[0]

    # struttura: un giro v2 = 18 campioni da 57, ogni coppia di modelli una volta per emozione
    d = simula(18, vera, 3, rng)
    assert len(d) == 18 * 57 and len({(e, min(a, b), max(a, b)) for a, b, _, _, e in d}) == 1026

    for versione, per_campione in VERSIONI.items():
        for nome, ns in N_SOGGETTI[per_campione].items():
            lavori = [(n, pm, per_campione, nome != "globale", SEME + i)
                      for i, (pm, n) in enumerate((pm, n) for pm in P_MIGLIORE for n in ns)]
            with Pool() as pool:
                ris = pool.map(potenza, lavori)
            print(f"\n{versione}, {nome}: potenza (quota di simulazioni in cui il migliore e' riconosciuto)")
            print("p(migliore > secondo) " + " ".join(f"{n:>6}" for n in ns))
            for i, pm in enumerate(P_MIGLIORE):
                print(f"{pm:>21.2f} " + " ".join(f"{x:>6.2f}" for x in ris[i * len(ns):(i + 1) * len(ns)]))
