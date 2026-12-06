"""Private HTTPS companion shared by the macOS and Windows journal hosts."""
import hashlib
import hmac
import ipaddress
import json
import os
from pathlib import Path
import queue
import re
import secrets
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).parent
ASSETS = {"app.js", "foods.js", "nutrition.js", "estimate.js", "planner.js", "goals.js",
          "style.css", "phone-client.js", "sync.js", "fitness.js"}
OPERATIONS = {"load", "save", "catalog", "ai", "revision"}
PORT = 8742
BROWSER_LIFETIME = 365 * 24 * 60 * 60


def lan_address():
    interfaces = subprocess.check_output(["/sbin/ifconfig", "-l"], text=True).split()
    for interface in interfaces:
        if not re.fullmatch(r"en\d+", interface):
            continue
        result = subprocess.run(["/usr/sbin/ipconfig", "getifaddr", interface], capture_output=True, text=True)
        if result.returncode == 0:
            addr = ipaddress.IPv4Address(result.stdout.strip())
            if any(addr in network for network in PRIVATE_NETS):
                return str(addr)
    raise ValueError("Connect the Mac to a private Wi-Fi or Ethernet network, then try again.")


PRIVATE_NETS = [ipaddress.ip_network(cidr) for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]


def certificate(directory, host):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    identity = directory / (host + ".pem")
    if not identity.exists() or subprocess.run(
        ["/usr/bin/openssl", "x509", "-in", str(identity), "-checkend", "86400", "-noout"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    ).returncode:
        with tempfile.TemporaryDirectory(dir=directory) as tmp:
            key, cert = Path(tmp)/"key", Path(tmp)/"cert"
            subprocess.run(["/usr/bin/openssl", "req", "-new", "-x509", "-newkey", "rsa:2048", "-nodes",
                            "-sha256", "-days", "180", "-subj", "/CN=Portion on your Mac",
                            "-addext", "subjectAltName=IP:" + host, "-addext", "basicConstraints=CA:FALSE",
                            "-addext", "extendedKeyUsage=serverAuth", "-keyout", str(key), "-out", str(cert)],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            cert.write_bytes(cert.read_bytes() + key.read_bytes())
            cert.chmod(0o600)
            os.replace(cert, identity)
    pem = identity.read_text().split("-----END CERTIFICATE-----")[0] + "-----END CERTIFICATE-----"
    fingerprint = hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest().upper()
    return identity, ":".join(fingerprint[i:i+2] for i in range(0, 64, 2))


class Bridge:
    def __init__(self):
        self.lock = threading.Lock()
        self.pending = {}

    def request(self, msg):
        key = secrets.token_hex(12)
        response = queue.Queue(maxsize=1)
        with self.lock:
            self.pending[key] = response
            print(json.dumps({"id": key, "request": msg}), flush=True)
        try:
            return response.get(timeout=600 if msg["op"] == "ai" else 60)
        finally:
            with self.lock:
                self.pending.pop(key, None)

    def receive(self):
        for line in sys.stdin:
            reply = json.loads(line)
            with self.lock:
                waiter = self.pending.get(reply.get("id"))
                if waiter:
                    waiter.put_nowait(reply)
        os._exit(0)  # Closing the Mac app closes its pipe and stops the listener.


class PhoneServer(ThreadingHTTPServer):
    daemon_threads = True

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(15)
        return connection, address

    def finish_request(self, connection, address):
        with self.tls.wrap_socket(connection, server_side=True) as secure:
            super().finish_request(secure, address)

    def handle_error(self, request, address):
        pass  # A browser may cancel a handshake while displaying the certificate.


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, body=b"", mime="application/json", cookie=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def answer(self, code, payload):
        self.send(code, json.dumps(payload, allow_nan=False).encode())

    def browser_record(self, token):
        digest = hashlib.sha256(token.encode("ascii")).hexdigest()
        return self.server.device_file.parent / "browsers" / digest

    def pair_browser(self):
        token = secrets.token_urlsafe(32)
        record = self.browser_record(token)
        try:
            record.parent.mkdir(mode=0o700, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=record.parent, delete=False, mode="w") as out:
                out.write(self.server.pairing_profile)
            os.replace(out.name,record)
        except OSError:
            return self.answer(503, {"error":"Could not save this browser pairing on the computer. Try again."})
        self.server.code = None
        cookie = (f"__Host-portion={token}; Max-Age={BROWSER_LIFETIME}; "
                  "Secure; HttpOnly; SameSite=Lax; Path=/")
        self.send(200, b'{}', cookie=cookie)

    def browser_profile(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie", ""))
            supplied = cookies["__Host-portion"].value
            if not re.fullmatch(r"[A-Za-z0-9_-]{43}", supplied):
                return None
            with self.browser_record(supplied).open() as record:
                if os.fstat(record.fileno()).st_mtime + BROWSER_LIFETIME > time.time():
                    return record.read() or "default"  # Empty records are pre-profile pairings.
        except (CookieError, KeyError, ValueError, TypeError, OSError):
            return None

    def authenticated(self):
        return self.browser_profile() is not None

    def do_GET(self):
        if self.headers.get("Host") != self.server.authority:
            return self.send(403)
        if self.path in {"/", "/pair"}:
            if self.path == "/pair" or not self.authenticated():
                return self.send(200, (ROOT/"pair.html").read_bytes(), "text/html; charset=utf-8")
            page = (ROOT/"index.html").read_text(encoding="utf-8").replace("connect-src 'none'", "connect-src 'self'")
            page = page.replace('<script src="foods.js">', '<script src="phone-client.js"></script><script src="foods.js">')
            for script in ('updates.js', 'phone-sharing.js'):
                page = page.replace('<script src="'+script+'"></script>', '')
            return self.send(200, page.encode(), "text/html; charset=utf-8")
        name = self.path[1:]
        if name in ASSETS and (self.authenticated() or name in {"style.css", "phone-client.js"}):
            return self.send(200, (ROOT/name).read_bytes(), "text/javascript" if name.endswith(".js") else "text/css")
        self.send(404)

    def do_POST(self):
        if self.headers.get("Host") != self.server.authority or self.headers.get("Origin") != "https://" + self.server.authority:
            return self.send(403)
        if self.path not in {"/pair", "/rpc", "/iphone/pair", "/iphone/sync", "/android/pair", "/android/sync"}:
            return self.send(404)
        profile = self.browser_profile() if self.path == "/rpc" else None
        if self.path == "/rpc" and profile is None:
            return self.answer(401, {"error":"Pair this browser with your computer again."})
        device_file = self.server.device_file
        if self.path.startswith("/android/"):
            device_file = device_file.with_name("android.sha256")
        if self.path in {"/iphone/sync", "/android/sync"}:
            bearer = self.headers.get("Authorization", "")
            digest = hashlib.sha256(bearer.encode()).hexdigest()
            try:
                allowed = device_file.read_text()
            except FileNotFoundError:
                allowed = ""
            if not hmac.compare_digest(digest, allowed):
                return self.answer(401, {"error":"Pair this phone again in Phone sharing."})
        pairing = self.path in {"/pair", "/iphone/pair", "/android/pair"}
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not (0 < size <= (256 if pairing else 32 * 1024 * 1024)):
                return self.send(413)
            if self.headers.get_content_type() != "application/json":
                return self.send(415)
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                return self.send(400)
        except (ValueError, UnicodeError):
            return self.send(400)
        if pairing:
            with self.server.guard:
                if self.server.attempts >= 8 or self.server.code is None or time.monotonic() > self.server.deadline:
                    return self.answer(403, {"error":"Start a new sharing session on the computer to pair."})
                if data.get("code") != self.server.code:
                    self.server.attempts += 1
                    return self.answer(403, {"error":"Check the pairing code shown on the computer."})
                if self.path == "/pair":
                    return self.pair_browser()
                if self.server.pairing_profile != "default":
                    return self.answer(403, {"error":"Use the browser for this profile."})
                self.server.code = None
                if self.path in {"/iphone/pair", "/android/pair"}:
                    token = secrets.token_urlsafe(32)
                    digest = hashlib.sha256(("Bearer "+token).encode()).hexdigest()
                    with tempfile.NamedTemporaryFile(dir=self.server.device_file.parent, delete=False, mode="w") as f:
                        f.write(digest)
                    os.replace(f.name, device_file)
                    return self.answer(200, {"token":token, "journalID":self.server.journal_id})
        if self.path in {"/iphone/sync", "/android/sync"}:
            data = {"op":"phoneMeals", "meals":data.get("meals")}
        elif not isinstance(data.get("op"), str) or data["op"] not in OPERATIONS:
            return self.send(403)
        else:
            if data.get("expectedProfile",profile) != profile:
                return self.answer(409, {"profileChanged":True})
            data["profileId"] = profile
        try:
            reply = self.server.bridge.request(data)
            self.answer(400 if "error" in reply else 200, reply)
        except queue.Empty:
            self.answer(503, {"error":"The computer did not respond. Refresh before retrying."})


def start_server(host, directory, identity, bridge, profile="default"):
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(identity)
    journal_id = directory / "journal-id"
    if not journal_id.exists():
        with tempfile.NamedTemporaryFile(dir=directory, mode="w", delete=False) as out:
            out.write(secrets.token_hex(16))
        os.replace(out.name, journal_id)
    value = journal_id.read_text()
    if not re.fullmatch(r"[a-f0-9]{32}", value):
        raise ValueError("The saved phone pairing identity is unreadable.")
    server = PhoneServer((host, PORT), Handler)
    server.authority = f"{host}:{server.server_port}"
    server.device_file = directory / "iphone.sha256"
    server.journal_id = value
    server.tls = tls
    server.code = f"{secrets.randbelow(100000000):08d}"
    server.deadline = time.monotonic() + 300
    server.attempts = 0
    server.guard = threading.Lock()
    server.pairing_profile = profile
    server.bridge = bridge
    return server


def main():
    directory = Path(sys.argv[1])
    host = lan_address()
    identity, digest = certificate(directory, host)
    with start_server(host, directory, identity, Bridge(), sys.argv[2]) as server:
        print(json.dumps({"url":"https://"+server.authority, "code":server.code, "fingerprint":digest,"profileId":server.pairing_profile}), flush=True)
        threading.Thread(target=server.bridge.receive, daemon=True).start()
        server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"error":str(error)}), flush=True)
        sys.exit(1)
