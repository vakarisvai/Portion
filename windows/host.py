"""Run the Windows desktop UI over loopback and optionally share over private Wi-Fi."""
import base64
import datetime
import hmac
import io
import ipaddress
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import sys
import threading
import urllib.request
import webbrowser
from http.cookies import CookieError, SimpleCookie
from http.server import ThreadingHTTPServer

from journal import Journal, atomic_write

RESOURCES = Path(__file__).resolve().parents[1] / "Portion.app/Contents/Resources"
sys.path.insert(0, str(RESOURCES))
import phone_server as phone


def private_address():
    override = os.getenv("PORTION_LAN_IP")
    if override:
        candidates = [override]
    else:
        candidates = []
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
            try:
                route.connect(("192.0.2.1",9))  # Inspect the route without sending a datagram.
                candidates.append(route.getsockname()[0])
            except OSError:
                pass
        candidates.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    for host in candidates:
        ip = ipaddress.IPv4Address(host)
        if any(ip in net for net in phone.PRIVATE_NETS):
            return str(ip)
    raise ValueError("Connect to your private Wi-Fi or set PORTION_LAN_IP to the computer’s private IPv4 address.")


def identity(directory, host):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
    path = directory / (host+".pem")
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = x509.load_pem_x509_certificate(path.read_bytes()) if path.exists() else None
    if cert is None or cert.not_valid_after_utc <= now+datetime.timedelta(days=1):
        key = rsa.generate_private_key(public_exponent=65537,key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,"Portion")])
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now-datetime.timedelta(minutes=5))
                .not_valid_after(now+datetime.timedelta(days=180))
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.IPv4Address(host))]),False)
                .add_extension(x509.BasicConstraints(ca=False,path_length=None),True)
                .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False)
                .sign(key,hashes.SHA256()))
        atomic_write(path,cert.public_bytes(serialization.Encoding.PEM)+key.private_bytes(
            serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    return path, cert.fingerprint(hashes.SHA256()).hex(":").upper()


def qr(text):
    import qrcode
    from qrcode.image.svg import SvgPathFillImage
    out = io.BytesIO()
    qrcode.make(text,image_factory=SvgPathFillImage).save(out)
    return "data:image/svg+xml;base64,"+base64.b64encode(out.getvalue()).decode()


class Host:
    def __init__(self, directory):
        self.directory = directory
        self.devices = directory / "Phone Identity"
        self.journal = Journal(directory/"journal.json")
        self.lock = threading.Lock()
        self.server = None
        self.info = {}

    def sharing(self, op, profile="default"):
        with self.lock:
            if op == "forgetPhone":
                for name in ("iphone","android"):
                    (self.devices/(name+".sha256")).unlink(missing_ok=True)
                browsers = self.devices / "browsers"
                if browsers.exists():
                    shutil.rmtree(browsers)
                return True
            if op == "phoneStop":
                (self.directory/"sharing-enabled").unlink(missing_ok=True)
                self.close()
                return True
            if op == "phoneStart" and not self.server:
                self.journal.handle({"op":"load","profileId":profile})
                host = private_address()
                path, pin = identity(self.devices,host)
                server = phone.start_server(host,self.devices,path,self,profile)
                try:
                    url = "https://"+server.authority
                    link = "portionjournal://pair?address="+url+"&pin="+pin.replace(":","")+"&code="+server.code
                    info = dict(url=url,profileId=profile,code=server.code,fingerprint=pin,qr=qr(url+"/pair"),iphoneQR=qr(link))
                    atomic_write(self.directory/"sharing-enabled", b"1")
                    threading.Thread(target=server.serve_forever,daemon=True).start()
                    self.server, self.info = server, info
                except BaseException:
                    server.server_close()
                    raise
            return self.info

    def close(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server, self.info = None, {}

    def dispatch(self, msg):
        op = msg.get("op")
        if op in ("phoneStart","phoneStatus","phoneStop","forgetPhone"):
            return self.sharing(op,msg.get("profileId","default"))
        if op in ("downloadCatalog","catalog"):
            path = self.directory/"reference.json"
            if op == "catalog":
                return json.loads(path.read_bytes()) if path.exists() else None
            with urllib.request.urlopen("https://www.matvaretabellen.no/api/en/foods.json",timeout=60) as response:
                data = response.read()
            value = json.loads(data)
            if not isinstance(value,dict) or not isinstance(value.get("foods"),list) or not value["foods"]:
                raise ValueError("The food table is incomplete.")
            atomic_write(path,data)
            return value
        if op == "ai":
            body = json.dumps({"model":"qwen3:8b","stream":False,"think":False,
                               "system":msg["system"],"prompt":msg["question"]}).encode()
            request = urllib.request.Request("http://127.0.0.1:11434/api/generate",body,{"Content-Type":"application/json"})
            try:
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                with opener.open(request,timeout=600) as response:
                    return json.load(response)["response"]
            except OSError as error:
                raise ValueError("Start Ollama locally and install qwen3:8b to use the assistant.") from error
        return self.journal.handle(msg)

    def request(self, msg):
        try:
            return {"value":self.dispatch(msg)}
        except ImportError:
            return {"error":"Run Start Portion.cmd to install the phone-sharing dependencies."}
        except (ValueError, KeyError, TypeError, OSError, OverflowError) as error:
            return {"error":str(error)}


class DesktopHTTP(ThreadingHTTPServer):
    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
            self.allow_reuse_address = False
        super().server_bind()


class DesktopPage(phone.Handler):
    def authenticated(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie",""))
            return hmac.compare_digest(cookies["portionDesktop"].value,self.server.token)
        except (CookieError, KeyError, TypeError):
            return False

    def do_GET(self):
        if self.headers.get("Host") != self.server.authority:
            return self.send(403)
        if self.path.startswith("/open/") and hmac.compare_digest(self.path[6:],self.server.launch_key):
            self.send_response(303)
            self.send_header("Location","/")
            self.send_header("Set-Cookie","portionDesktop="+self.server.token+"; HttpOnly; SameSite=Strict; Path=/")
            self.send_header("Cache-Control","no-store")
            self.send_header("Referrer-Policy","no-referrer")
            self.end_headers()
            return
        if not self.authenticated():
            return self.send(403,b"Open the desktop link printed by Portion.","text/plain")
        if self.path == "/":
            page = (RESOURCES/"index.html").read_text(encoding="utf-8").replace("connect-src 'none'","connect-src 'self'")
            page = page.replace("Stored on this Mac","Stored on this computer").replace('<script src="updates.js"></script>', '')
            page = page.replace('<button id="appUpdate"', '<button hidden id="appUpdate"')
            page = page.replace('<script src="foods.js">','<script src="desktop.js"></script><script src="foods.js">')
            return self.send(200,page.encode(),"text/html; charset=utf-8")
        name = self.path[1:]
        if name == "desktop.js":
            return self.send(200,Path(__file__).with_name(name).read_bytes(),"text/javascript")
        if name in phone.ASSETS | {"phone-sharing.js"}:
            return self.send(200,(RESOURCES/name).read_bytes(),"text/css" if name.endswith(".css") else "text/javascript")
        self.send(404)

    def do_POST(self):
        if self.headers.get("Host") != self.server.authority or self.headers.get("Origin") != "http://"+self.server.authority or not self.authenticated():
            return self.send(403)
        if self.path != "/rpc":
            return self.send(404)
        try:
            size = int(self.headers.get("Content-Length",0))
            if not 0<size<=32*1024*1024 or self.headers.get_content_type()!="application/json":
                return self.send(400)
            msg = json.loads(self.rfile.read(size))
            if not isinstance(msg,dict):
                return self.send(400)
        except (ValueError,UnicodeError):
            return self.send(400)
        reply = self.server.host.request(msg)
        self.answer(400 if "error" in reply else 200,reply)


def main():
    directory = Path(os.environ["LOCALAPPDATA"])/"Portion"
    # Acquire the exclusive loopback listener before reading any journal state.
    with DesktopHTTP(("127.0.0.1",8741),DesktopPage) as desktop:
        host = Host(directory)
        desktop.host = host
        desktop.authority = "127.0.0.1:8741"
        desktop.token = secrets.token_urlsafe(32)
        desktop.launch_key = secrets.token_urlsafe(32)
        url = "http://"+desktop.authority+"/open/"+desktop.launch_key
        if (directory/"sharing-enabled").exists() and (any(host.devices.glob("*.sha256")) or (host.devices / "browsers").is_dir()):
            reply = host.request({"op":"phoneStart"})
            if "error" in reply:
                print("Phone sharing:",reply["error"])
        print("Open this link on this computer:",url,"\nKeep this window open while using Portion.",flush=True)
        webbrowser.open(url)
        try:
            desktop.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            host.close()


if __name__=="__main__":
    main()
