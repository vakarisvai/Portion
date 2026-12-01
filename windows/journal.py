"""Desktop storage for the existing Portion journal and queued-meal protocol."""
import json
import math
import os
import re
import tempfile
import threading
import uuid
from pathlib import Path


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        except BaseException:
            out.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def number(value):
    return type(value) in (float, int) and math.isfinite(value)


def identifier(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", value)


def product_ok(p):
    return (isinstance(p, dict) and identifier(p.get("id")) and isinstance(p.get("name"), str)
            and all(number(p.get(k)) for k in ("kcal","protein","carbs","fat","price","pack"))
            and all(p.get(k) is None or number(p[k]) for k in ("fiber","gramsPerPiece")))


def meal_ok(m):
    return (isinstance(m, dict) and identifier(m.get("id")) and isinstance(m.get("name"), str)
            and isinstance(m.get("date"), str) and isinstance(m.get("items"), list)
            and all(isinstance(i, dict) and product_ok(i.get("product")) and number(i.get("grams"))
                    and ("pieces" not in i or number(i["pieces"])) for i in m["items"]))


class Journal:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        try:
            self.state = json.loads(path.read_bytes())
        except FileNotFoundError:
            self.state = None
        if self.state is not None:
            self.validate(self.state)

    @staticmethod
    def validate(state):
        if not (isinstance(state, dict) and state.get("version") == 1
                and isinstance(state.get("products"), list) and all(map(product_ok,state["products"]))
                and isinstance(state.get("meals"), list) and all(map(meal_ok,state["meals"]))):
            raise ValueError("Invalid journal or meal data.")
        if "goals" in state and not (isinstance(state["goals"],dict) and
                all(number(state["goals"].get(k)) for k in ("kcal","protein"))):
            raise ValueError("Invalid goals.")

    def write(self, state, receipts):
        next_state = dict(state, phoneReceipts=receipts, revision=str(uuid.uuid4()))
        atomic_write(self.path, json.dumps(next_state, allow_nan=False).encode())
        self.state = next_state
        return next_state["revision"]

    def handle(self, msg):
        with self.lock:
            state = self.state
            op = msg.get("op")
            if op == "load":
                return state
            if op == "revision":
                return state and state.get("revision")
            receipts = (state or {}).get("phoneReceipts", [])
            if op == "save":
                self.validate(msg.get("state"))
                if state and msg.get("baseRevision") != state.get("revision"):
                    return {"conflict":state}
                return {"revision":self.write(msg["state"], receipts)}
            if op != "phoneMeals" or state is None:
                raise ValueError("Open the desktop journal before syncing a phone.")
            batch = msg.get("meals")
            if not isinstance(batch, list) or len(batch)>20 or not all(map(meal_ok,batch)):
                raise ValueError("Invalid queued meals.")
            ids = [m["id"] for m in batch]
            if len(set(ids))!=len(ids) or any(str(uuid.UUID(i))!=i.lower() for i in ids):
                raise ValueError("Invalid queued meal ID.")
            received = set(receipts)
            fresh = [m for m in batch if m["id"] not in received]
            if fresh:
                existing = {m["id"] for m in state["meals"]}
                if any(m["id"] in existing for m in fresh):
                    raise ValueError("Meal identifier already exists.")
                self.write(dict(state, meals=list(reversed(fresh))+state["meals"]), receipts+[m["id"] for m in fresh])
            return {"products":self.state["products"],"accepted":ids,"revision":self.state.get("revision")}
