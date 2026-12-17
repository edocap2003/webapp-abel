# Test di analisi_bt.py con dati simulati (stesso schema dei campioni, migliore noto).  Avvio: python3 test_analisi.py
import numpy as np
import pandas as pd
from potenza import simula, N_EMOZIONI
from analisi_bt import analizza, stampa

MODELLI = ["dlib", "facexformer", "insightface", "livelink", "maxine", "maxine_sl", "mediapipe_arkit",
           "mediapipe_arkit_sl", "mediapipe_mesh", "mediapipe_mesh_sl", "openface2_au", "openface2_kp", "openface3_au",
           "openface3_kp", "pipnet", "pyfeat_au", "pyfeat_kp", "spiga", "tddfa"]
EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"]

rng = np.random.default_rng(1)
forza = -np.linspace(0, 1.5, 19)
forza[[0, 12]] = forza[[12, 0]]          # openface3_au migliore
forza[12] += np.log(.65 / .35)           # batte il secondo il 65% delle volte
r = simula(54, forza, N_EMOZIONI, rng)
d = pd.DataFrame({"mac": [f"ck-{s}" for s in r[:, 3]], "modello_sx": [MODELLI[a] for a in r[:, 0]],
                  "modello_dx": [MODELLI[b] for b in r[:, 1]], "emozione": [EMOZIONI[e] for e in r[:, 4]]})
d["modello"] = np.where(r[:, 2] == 1, d.modello_sx, d.modello_dx)
o = analizza(d, bootstrap=200)
stampa(o)
assert (o["partecipanti"], o["confronti"]) == (54, 54 * 114)
assert o["migliore"] == "openface3_au" and o["batte_tutti"]
assert o["globale"][2] < 1e-10 and o["interazione"][2] > 0.01  # interazione vera assente
assert o["p_migliore"].idxmax() == "openface3_au"
assert abs(o["classifica"].forza.sum()) < 1e-9
assert 0.8 < o["effetto_disegno"] < 2 and 0.8 < o["interazione"][4] < 2
print("\nok")
