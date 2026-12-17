"""
Lab Training V2 - web app di confronto tra modelli (foto jpg) con campioni di confronti.

Per ogni emozione le C(19,2) = 171 coppie di modelli sono divise a caso in 10 gruppi
mutuamente esclusivi (9 da 17, 1 da 18). Il campione k unisce i gruppi k delle 6 emozioni
(9 campioni da 102 confronti, 1 da 108) ed e' mescolato. Un "giro" = questi 10 campioni.

I device nuovi ricevono un campione in ordine di arrivo: il device n (da 0) ha giro n // 10 e
campione n % 10. Ogni 10 device si genera un giro nuovo (nuovo sampling e shuffling).
I giri sono salvati in data/campioni.json.
I confronti sono riordinati in modo che l'emozione cambi a ogni confronto. Prima del primo
confronto di ogni emozione: test di associazione (foto originale -> quale emozione?), 6 in tutto.
Il campione e' diviso in 6 blocchi (17 o 18 confronti); tra un blocco e l'altro una pausa di 10 s.

Confronto: in alto l'originale (replay_photos_abel/original/<emozione>.jpg), sotto due modelli
(replay_photos_abel/retargeted/<modello>/<emozione>.jpg).
Il device e' identificato dal MAC address (tabella ARP), con fallback "ck-<uuid>" in cookie.
A fine sessione le scelte vanno in risultati.json, le associazioni in risultati_associazione.json.

Avvio:  python app.py   ->  http://<ip-del-computer>:8001
"""

import io
import itertools
import json
import os
import random
import re
import subprocess
import threading
import time
from collections import Counter
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, request, send_file

# --------------------------------------------------------------------------- configurazione

DATA_DIR = Path(__file__).resolve().parent / "data"
STATE_FILE = DATA_DIR / "state.json"                          # device attivi (sopravvive al riavvio)
OUTPUT_FILE = DATA_DIR / "risultati.json"                      # scelte dei confronti
OUTPUT_ASSOCIAZIONE = DATA_DIR / "risultati_associazione.json"  # risposte del test di associazione
CAMPIONI_FILE = DATA_DIR / "campioni.json"                     # giri di campioni (uno nuovo ogni 10 device)

# foto condivise con la V1
IMG_DIR = Path(__file__).resolve().parent.parent / "webapp" / "replay_photos_abel"
ORIGINALI = IMG_DIR / "original"           # ground truth
RETARGETED = IMG_DIR / "retargeted"        # una cartella per modello
IMG_EXT = ".jpg"

EMOZIONI = ["ANGER", "DISGUST", "FEAR", "JOY", "SADNESS", "SURPRISE"]
MODELLI = sorted(p.name for p in RETARGETED.iterdir() if p.is_dir())
N_CAMPIONI = 10                            # 171 coppie per emozione -> 10 gruppi (~10% ciascuno)
N_BLOCCHI = len(EMOZIONI)                  # una pausa tra un blocco di confronti e l'altro

COOKIE = "device_key"                         # solo per il fallback "ck-<uuid>" quando il MAC non e' leggibile
CK_RE = re.compile(r"ck-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
MAC_RE = re.compile(r"\b([0-9a-fA-F]{1,2}(?::[0-9a-fA-F]{1,2}){5})\b")
TIMEOUT_S = 30 * 60                           # oltre 30 min dall'ultima decisione il counter viene eliminato

app = Flask(__name__)
lock = threading.Lock()

# --------------------------------------------------------------------------- persistenza


def _load_json(path, default):
    if path.exists():
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


def _save_json(path, data):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


# --------------------------------------------------------------------------- campioni


def genera_giro():
    """Divide le coppie di ogni emozione in N_CAMPIONI gruppi disgiunti; il campione k unisce i gruppi k."""
    coppie = list(itertools.combinations(MODELLI, 2))
    base = len(coppie) // N_CAMPIONI                     # 17; l'ultimo gruppo prende anche il resto (18)
    campioni = [[] for _ in range(N_CAMPIONI)]
    for e in EMOZIONI:
        random.shuffle(coppie)
        for k in range(N_CAMPIONI):
            fine = (k + 1) * base if k < N_CAMPIONI - 1 else len(coppie)
            campioni[k] += [[e, a, b] for a, b in coppie[k * base:fine]]
    for c in campioni:
        random.shuffle(c)
    return campioni


def indici(giro):
    """[emozione, modello_a, modello_b] -> (indice emozione, indice a, indice b)"""
    return [[(EMOZIONI.index(e), MODELLI.index(a), MODELLI.index(b)) for e, a, b in c] for c in giro]


CAMPIONI_DATI = _load_json(CAMPIONI_FILE, {"emozioni": EMOZIONI, "modelli": MODELLI, "giri": []})
if CAMPIONI_DATI["emozioni"] != EMOZIONI or CAMPIONI_DATI["modelli"] != MODELLI:
    raise SystemExit(f"'{CAMPIONI_FILE}' e' stato generato con altre emozioni/modelli: "
                     "spostalo o cancellalo per rigenerarlo.")
GIRI = [indici(g) for g in CAMPIONI_DATI["giri"]]


def nuovo_giro():
    g = genera_giro()
    CAMPIONI_DATI["giri"].append(g)
    _save_json(CAMPIONI_FILE, CAMPIONI_DATI)
    GIRI.append(indici(g))


def campione(dev):
    return GIRI[dev["giro"]][dev["campione"]]


def identita(dev):
    """Cio' che resta di un device quando la sessione scade o viene inviata."""
    return {k: dev[k] for k in ("sessione", "giro", "campione")}


# state = {"arrivi": n, "devices": {"<mac o ck-uuid>": dev}}
#   dev in corso:     {"sessione": n, "giro": g, "campione": k, "counter": int, "ultimo": epoch, "scelte": [...], "associazioni": [...]}
#   dev da inviare:   come "in corso", con counter == totale(dev)
#   dev scaduto:      {"sessione": n, "giro": g, "campione": k}      (counter eliminato, la chiave resta)
#   dev completato:   {"sessione": n, "giro": g, "campione": k, "completato": true}
# Giro e campione restano gli stessi anche quando il device riparte da zero (timeout o "No" al rientro).
state = _load_json(STATE_FILE, {"devices": {}})
state.setdefault("arrivi", 0)
risultati = _load_json(OUTPUT_FILE, [])
risultati_associazione = _load_json(OUTPUT_ASSOCIAZIONE, [])


def nuova_sessione(dev):
    """Crea un nuovo counter (da 0) per un device esistente."""
    dev.update({"sessione": dev.get("sessione", -1) + 1, "counter": 0, "ultimo": None,
                "scelte": [], "associazioni": []})


def scaduto(dev):
    if dev.get("completato") or "counter" not in dev:
        return False
    return dev["ultimo"] is not None and time.time() - dev["ultimo"] > TIMEOUT_S


def pulisci_scaduti():
    """Elimina il counter (e le scelte non ancora inviate) dei device inattivi da piu' di 30 minuti."""
    cambiato = False
    for dev in state["devices"].values():
        if scaduto(dev):
            tieni = identita(dev)
            dev.clear()
            dev.update(tieni)
            cambiato = True
    if cambiato:
        _save_json(STATE_FILE, state)


def pulizia_periodica():
    while True:
        time.sleep(30)
        with lock:
            pulisci_scaduti()


# --------------------------------------------------------------------------- identita' del device


def mac_da_richiesta():
    """MAC del client letto dalla tabella ARP del server (solo stessa LAN). None se non disponibile."""
    try:
        out = subprocess.run(["arp", "-n", request.remote_addr], capture_output=True, text=True, timeout=2).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    m = MAC_RE.search(out)
    # macOS omette gli zeri iniziali ("1c:3:..."): normalizzo a "1c:03:..."
    return ":".join(p.zfill(2) for p in m.group(1).lower().split(":")) if m else None


def device_da_richiesta(crea=False):
    """Chiave del device: MAC se leggibile, altrimenti "ck-<uuid>" da cookie/localStorage (o nuovo se crea=True)."""
    ck = request.cookies.get(COOKIE) or request.headers.get("X-Device-Key")
    ck = ck if ck and CK_RE.fullmatch(ck) else None
    dev_ck = state["devices"].get(ck)
    if dev_ck is not None and "counter" in dev_ck:
        return ck  # sessione in corso con il fallback: non cambia identita' a meta'
    key = mac_da_richiesta() or ck or (f"ck-{uuid.uuid4()}" if crea else None)
    if crea and key not in state["devices"]:
        # campione in ordine di arrivo dei device nuovi; ogni N_CAMPIONI device un giro nuovo
        giro, k = divmod(state["arrivi"], N_CAMPIONI)
        if giro == len(GIRI):
            nuovo_giro()
        state["devices"][key] = dev = {"giro": giro, "campione": k}
        state["arrivi"] += 1
        nuova_sessione(dev)
    return key if key in state["devices"] else None


def con_cookie(resp, key):
    if key.startswith("ck-"):
        resp.set_cookie(COOKIE, key, max_age=60 * 60 * 24 * 365, samesite="Lax")
    return resp


# --------------------------------------------------------------------------- logica degli step


def alterna(conf):
    """Riordina i confronti in modo che due consecutivi abbiano sempre emozione diversa, restando vicino all'ordine mescolato."""
    resto, out = list(conf), []
    cnt = Counter(e for e, _, _ in resto)
    while resto:
        prec = out[-1][0] if out else None
        n = len(resto) - 1  # confronti che restano dopo questo
        for i, (e, _, _) in enumerate(resto):
            if e == prec:
                continue
            cnt[e] -= 1
            # il resto e' ordinabile (primo != e) se nessuna emozione supera ceil(n/2), ed e non supera floor(n/2)
            if all(v <= (n // 2 if x == e else (n + 1) // 2) for x, v in cnt.items()):
                out.append(resto.pop(i))
                break
            cnt[e] += 1
        else:
            raise ValueError("campione non riordinabile")
    return out


def piano(dev):
    """Sequenza degli step: confronti a emozione alterna; associazione prima del primo confronto di ogni emozione;
    "pausa" sul primo step di ogni blocco dopo il primo."""
    conf = alterna(campione(dev))
    inizio_blocchi = {b * len(conf) // N_BLOCCHI for b in range(1, N_BLOCCHI)}  # blocchi da 17 o 18
    passi, viste = [], set()
    for i, (e, a, c) in enumerate(conf):
        primo = len(passi)
        if e not in viste:
            viste.add(e)
            passi.append({"tipo": "associa", "emozione": e})
        passi.append({"tipo": "confronto", "emozione": e, "a": a, "b": c})
        passi[primo]["pausa"] = i in inizio_blocchi
    return passi


def totale(dev):
    return len(campione(dev)) + len(EMOZIONI)  # confronti + una associazione per emozione


def step_corrente(key, dev, counter=None):
    """Descrive lo step che il device deve eseguire ora, o lo step `counter` (senza modificarlo)."""
    passi = piano(dev)
    counter = dev["counter"] if counter is None else counter
    p = dict(passi[counter])
    if p["tipo"] == "associa":
        # stessa schermata del confronto che segue (sempre stessa emozione): le sue opzioni sono mostrate in grigio
        succ = step_corrente(key, dev, counter + 1)
        p.update(sx=succ["sx"], dx=succ["dx"])
    else:
        # lato sinistro/destro casuale ma stabile, cosi' un ricaricamento mostra lo stesso step
        a, b = p.pop("a"), p.pop("b")
        if random.Random(f"{key}-{dev['sessione']}-{counter}-lato").random() < 0.5:
            a, b = b, a
        p.update(sx=a, dx=b)
    return p


def payload(key, ripartita=False):
    dev = state["devices"].get(key)
    if dev is None or dev.get("completato"):
        n = totale(dev) if dev else 0
        return {"mac": key, "completato": True, "step": n, "totale": n}
    n = totale(dev)
    if dev["counter"] >= n:
        return {"mac": key, "completato": False, "da_inviare": True, "ripartita": ripartita,
                "step": n, "totale": n}
    # nell'emozione e nei modelli solo indici: i nomi non devono mai arrivare al partecipante
    return {"mac": key, "completato": False, "da_inviare": False, "ripartita": ripartita,
            "step": dev["counter"], "totale": n, **step_corrente(key, dev)}


def riattiva(dev):
    """Se il counter del device e' stato eliminato, ne crea uno nuovo. True se la sessione e' ripartita."""
    if dev.get("completato") or "counter" in dev:
        return False
    nuova_sessione(dev)
    return True


# --------------------------------------------------------------------------- route


@app.route("/")
def index():
    return render_template("index.html")


@app.get("/api/stato")
def api_stato():
    with lock:
        pulisci_scaduti()
        key = device_da_richiesta(crea=True)
        ripartita = riattiva(state["devices"][key])
        data = payload(key, ripartita)
        _save_json(STATE_FILE, state)
    return con_cookie(jsonify(data), key)


@app.post("/api/scelta")
def api_scelta():
    body = request.get_json(silent=True) or {}
    with lock:
        pulisci_scaduti()
        key = device_da_richiesta()
        if key is None:
            abort(400)
        dev = state["devices"][key]
        if dev.get("completato"):
            return jsonify(payload(key))
        if riattiva(dev):
            # piu' di 30 minuti dall'ultima decisione: la scelta non vale, si riparte da capo
            _save_json(STATE_FILE, state)
            return con_cookie(jsonify(payload(key, ripartita=True)), key), 409

        # la scelta e' univoca: viene accettata solo se si riferisce allo step corrente
        if dev["counter"] >= totale(dev) or body.get("step") != dev["counter"]:
            return jsonify(payload(key)), 409
        s = step_corrente(key, dev)
        if (s["tipo"] == "confronto" and body.get("lato") not in ("sx", "dx")) or \
                (s["tipo"] == "associa" and body.get("risposta") not in EMOZIONI):
            return jsonify(payload(key)), 409

        tempo_ms = body.get("tempo_ms")
        tempo_ms = round(float(tempo_ms), 1) if isinstance(tempo_ms, (int, float)) else None
        dev["counter"] += 1
        dev["ultimo"] = time.time()
        comune = {"mac": key, "giro": dev["giro"], "campione": dev["campione"], "step": dev["counter"]}
        ora = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if s["tipo"] == "confronto":
            dev["scelte"].append({
                **comune,
                "modello": MODELLI[s[body["lato"]]],
                "tempo_ms": tempo_ms,
                "emozione": EMOZIONI[s["emozione"]],
                "modello_sx": MODELLI[s["sx"]],
                "modello_dx": MODELLI[s["dx"]],
                "timestamp": ora,
            })
        else:
            dev["associazioni"].append({
                **comune,
                "emozione_mostrata": EMOZIONI[s["emozione"]],
                "emozione_scelta": body["risposta"],
                "tempo_ms": tempo_ms,
                "timestamp": ora,
            })

        _save_json(STATE_FILE, state)
        data = payload(key)
    return con_cookie(jsonify(data), key)


@app.post("/api/ricomincia")
def api_ricomincia():
    """Il partecipante rientra e sceglie "No" (non riprendere): scelte non inviate perse, nuova sessione da 0."""
    with lock:
        pulisci_scaduti()
        key = device_da_richiesta()
        if key is None:
            abort(400)
        dev = state["devices"][key]
        if not dev.get("completato") and dev.get("counter", 0) < totale(dev):
            nuova_sessione(dev)  # sessione +1 -> nuovo ordine delle associazioni e dei lati; stesso giro e campione
            _save_json(STATE_FILE, state)
        data = payload(key)
    return con_cookie(jsonify(data), key)


@app.post("/api/invia")
def api_invia():
    """Invio automatico a fine sessione: confronti in risultati.json, associazioni in risultati_associazione.json."""
    with lock:
        pulisci_scaduti()
        key = device_da_richiesta()
        if key is None:
            abort(400)
        dev = state["devices"][key]
        if dev.get("completato"):
            return jsonify(payload(key))  # doppio invio: nessuna riga duplicata
        if riattiva(dev):
            _save_json(STATE_FILE, state)
            return con_cookie(jsonify(payload(key, ripartita=True)), key), 409
        if dev["counter"] < totale(dev):
            return jsonify(payload(key)), 409

        risultati.extend(dev["scelte"])
        risultati_associazione.extend(dev["associazioni"])
        _save_json(OUTPUT_FILE, risultati)
        _save_json(OUTPUT_ASSOCIAZIONE, risultati_associazione)
        state["devices"][key] = {**identita(dev), "completato": True}
        _save_json(STATE_FILE, state)
        data = payload(key)
    return con_cookie(jsonify(data), key)


@app.get("/risultati.json")
def scarica_risultati():
    with lock:
        return send_file(io.BytesIO(json.dumps(risultati, ensure_ascii=False, indent=2).encode()),
                         mimetype="application/json", as_attachment=True, download_name="risultati.json")


@app.get("/risultati_associazione.json")
def scarica_risultati_associazione():
    with lock:
        return send_file(io.BytesIO(json.dumps(risultati_associazione, ensure_ascii=False, indent=2).encode()),
                         mimetype="application/json", as_attachment=True,
                         download_name="risultati_associazione.json")


# --------------------------------------------------------------------------- foto


def foto(cartella, e):
    return cartella / f"{EMOZIONI[e]}{IMG_EXT}"


# negli URL solo indici: emozione e modello non devono arrivare al partecipante
@app.get("/img/originale/<int:e>")
def img_originale(e):
    if not 0 <= e < len(EMOZIONI):
        abort(404)
    return send_file(foto(ORIGINALI, e), max_age=3600)


@app.get("/img/robot/<int:e>/<int:idx>")
def img_robot(e, idx):
    if not 0 <= e < len(EMOZIONI) or not 0 <= idx < len(MODELLI):
        abort(404)
    return send_file(foto(RETARGETED / MODELLI[idx], e), max_age=3600)


if __name__ == "__main__":
    cartelle = [ORIGINALI] + [RETARGETED / m for m in MODELLI]
    mancanti = [str(foto(c, e).relative_to(IMG_DIR)) for c in cartelle for e in range(len(EMOZIONI))
                if not foto(c, e).exists()]
    if len(MODELLI) < 2 or mancanti:
        raise SystemExit(f"Foto mancanti in '{IMG_DIR}': modelli={MODELLI}, mancanti={mancanti}")
    print(f"Emozioni ({len(EMOZIONI)}): {EMOZIONI}")
    print(f"Modelli ({len(MODELLI)}): {MODELLI}")
    print(f"Giri generati: {len(GIRI)}; {N_CAMPIONI} campioni per giro, + {len(EMOZIONI)} associazioni ciascuno")
    print("Prossimo device -> giro %d, campione %d" % divmod(state["arrivi"], N_CAMPIONI))
    threading.Thread(target=pulizia_periodica, daemon=True).start()
    # porta 8001: la V1 usa la 8000 (la 5000 su macOS e' occupata da AirPlay Receiver)
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8001)), threaded=True)
