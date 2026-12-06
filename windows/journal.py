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
        if self.state is not None and not isinstance(self.state,dict):
            raise ValueError("Invalid journal.")
        if self.state is not None and self.state.get("version") == 1:
            self.validate(self.state)
            migrated = self.household(self.state)
            atomic_write(self.path, json.dumps(migrated, allow_nan=False).encode())
            self.state = migrated
        if self.state is not None and (self.state.get("version") != 2 or not isinstance(self.state.get("profiles"),dict)):
            raise ValueError("Unsupported household journal.")

    @staticmethod
    def personal(view):
        return {k:v for k,v in view.items() if k not in
                ("version","products","revision","profileId","profileName","profiles")}

    @classmethod
    def household(cls, view):
        return dict(version=2, products=view["products"], revision=view.get("revision"),
                    profiles={"default":{"name":"My profile","journal":cls.personal(view)}})

    def view(self, profile):
        if self.state is None:
            if profile != "default":
                raise ValueError("Unknown profile.")
            return None
        member = self.state["profiles"].get(profile)
        if member is None:
            raise ValueError("Unknown profile.")
        return dict(member["journal"], version=1, products=self.state["products"], revision=self.state["revision"],
                    profileId=profile, profileName=member["name"])

    @staticmethod
    def validate(state):
        if not (isinstance(state, dict) and state.get("version") == 1
                and isinstance(state.get("products"), list) and all(map(product_ok,state["products"]))
                and isinstance(state.get("meals"), list) and all(map(meal_ok,state["meals"]))):
            raise ValueError("Invalid journal or meal data.")
        if "goals" in state and not (isinstance(state["goals"],dict) and
                all(number(state["goals"].get(k)) for k in ("kcal","protein"))):
            raise ValueError("Invalid goals.")

    def persist(self, household):
        next_state = dict(household, revision=str(uuid.uuid4()))
        atomic_write(self.path, json.dumps(next_state, allow_nan=False).encode())
        self.state = next_state
        return next_state["revision"]

    def write(self, state, receipts, profile):
        household = self.state or self.household(state)
        profiles = dict(household["profiles"])
        profiles[profile] = dict(profiles[profile], journal=dict(self.personal(state), phoneReceipts=receipts))
        return self.persist(dict(household, products=state["products"], profiles=profiles))

    def handle(self, msg):
        with self.lock:
            profile = msg.get("profileId","default")
            state = self.view(profile)
            op = msg.get("op")
            if op in ("addProfile","renameProfile","profiles") and state is None:
                raise ValueError("Open your journal first.")
            if op == "profiles":
                return [{"id":k,"name":v["name"]} for k,v in self.state["profiles"].items()]
            if op in ("addProfile","renameProfile"):
                name = msg.get("name")
                if not isinstance(name,str) or not 1 <= len(name.strip()) <= 60:
                    raise ValueError("Enter a profile name of up to 60 characters.")
                name = name.strip()
                profiles = dict(self.state["profiles"])
                target = str(uuid.uuid4()) if op == "addProfile" else profile
                if any(k != target and v["name"].casefold()==name.casefold() for k,v in profiles.items()):
                    raise ValueError("Choose a different profile name.")
                profiles[target] = dict(profiles.get(target, {"journal":{"meals":[]}}), name=name)
                self.persist(dict(self.state, profiles=profiles))
                return target
            if op == "load":
                return state
            if op == "revision":
                return state and state.get("revision")
            receipts = (state or {}).get("phoneReceipts", [])
            if op == "save":
                self.validate(msg.get("state"))
                if msg["state"].get("profileId","default") != profile:
                    raise ValueError("Reopen the journal for this profile.")
                if state and msg.get("baseRevision") != state.get("revision"):
                    return {"conflict":state}
                return {"revision":self.write(msg["state"], receipts, profile)}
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
                self.write(dict(state, meals=list(reversed(fresh))+state["meals"]), receipts+[m["id"] for m in fresh], profile)
            return {"products":self.state["products"],"accepted":ids,"revision":self.state.get("revision")}
