"""Desktop journal, browser pairing and both native phone protocols."""
import hashlib
import http.client
import io
import json
from pathlib import Path
import socket
import ssl
import sys
import tempfile
import threading
import time
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"windows"))
import host
import phone_server as phone

FOOD = {"id":"p","name":"Oats","price":2,"pack":500,"kcal":370,"carbs":62,"protein":13,"fat":7}
INITIAL = {"version":1,"products":[FOOD],"meals":[]}


class Wire:
    def __init__(self, data):
        self.input, self.output = io.BytesIO(data), io.BytesIO()
    def makefile(self,*args): return self.input
    def sendall(self,data): self.output.write(data)


def exchange(handler,server,path,body=None,cookie=None,token=None,origin=None):
    raw = json.dumps(body).encode() if body is not None else b""
    method = "POST" if body is not None else "GET"
    lines = [f"{method} {path} HTTP/1.0",f"Host: {server.authority}"]
    if body is not None:
        scheme = "http" if handler==host.DesktopPage else "https"
        lines += ["Content-Type: application/json",f"Content-Length: {len(raw)}","Origin: "+(origin or scheme+"://"+server.authority)]
    if cookie: lines.append("Cookie: "+cookie)
    if token: lines.append("Authorization: Bearer "+token)
    wire = Wire(("\r\n".join(lines)+"\r\n\r\n").encode()+raw)
    handler(wire,("127.0.0.1",1234),server)
    response = http.client.HTTPResponse(Wire(wire.output.getvalue()))
    response.begin()
    return response,response.read()


class PlatformTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.host = host.Host(self.directory)
        self.desktop = SimpleNamespace(host=self.host,authority="127.0.0.1:8741",token="desktop",launch_key="launch")
        self.host.devices.mkdir()
        self.lan = SimpleNamespace(authority="192.168.1.15:8742",guard=threading.Lock(),
            device_file=self.host.devices/"iphone.sha256",journal_id="test",
            pairing_profile="default",attempts=0,code="12345678",deadline=time.monotonic()+300,bridge=self.host)
        response,_=exchange(host.DesktopPage,self.desktop,"/open/launch")
        self.assertEqual(response.status,303)
        self.cookie=response.getheader("Set-Cookie").split(";")[0]
        self.desktop_op("save",state=INITIAL)

    def desktop_op(self,op,**args):
        response,data=exchange(host.DesktopPage,self.desktop,"/rpc",dict(op=op,**args),cookie=self.cookie)
        self.assertEqual(response.status,200,data)
        return json.loads(data)["value"]

    def test_browser_pages_and_concurrent_save(self):
        response,_=exchange(host.DesktopPage,self.desktop,"/rpc",{"op":"load"})
        self.assertEqual(response.status,403)
        response,html=exchange(host.DesktopPage,self.desktop,"/",cookie=self.cookie)
        self.assertIn(b'desktop.js',html)
        self.assertIn(b'phone-sharing.js',html)
        for script in ("app.js","fitness.js","desktop.js","phone-sharing.js"):
            self.assertEqual(exchange(host.DesktopPage,self.desktop,"/"+script,cookie=self.cookie)[0].status,200)
        response,_=exchange(phone.Handler,self.lan,"/pair",{"code":"12345678"})
        cookie=response.getheader("Set-Cookie").split(";")[0]
        response,html=exchange(phone.Handler,self.lan,"/",cookie=cookie)
        self.assertIn(b'phone-client.js',html)
        self.assertIn(b'fitness.js',html)
        self.assertEqual(exchange(phone.Handler,self.lan,'/fitness.js',cookie=cookie)[0].status,200)
        self.assertNotIn(b'phone-sharing.js',html)
        before=self.desktop_op("load")
        result=self.desktop_op("save",state=dict(before,goals={"kcal":2300,"protein":120}),baseRevision=before["revision"])
        _,data=exchange(phone.Handler,self.lan,"/rpc",dict(op="save",state=before,baseRevision=before["revision"]),cookie=cookie)
        self.assertEqual(json.loads(data)["value"]["conflict"]["revision"],result["revision"])
        self.assertEqual(exchange(phone.Handler,self.lan,"/rpc",{"op":"forgetPhone"},cookie=cookie)[0].status,403)

    def test_browser_pairing_survives_restart_until_expired_or_forgotten(self):
        cookies = []
        for code in ("12345678", "87654321"):
            self.lan.code = code
            reply, _ = exchange(phone.Handler, self.lan, "/pair", {"code":code})
            header = reply.getheader("Set-Cookie")
            self.assertIn(f"Max-Age={phone.BROWSER_LIFETIME}", header)
            for flag in ("Secure", "HttpOnly", "SameSite=Lax", "Path=/"):
                self.assertIn(flag, header)
            cookies.append(header.split(";")[0])
            self.assertEqual(exchange(phone.Handler, self.lan, "/pair", {"code":code})[0].status, 403)

        restarted = SimpleNamespace(authority=self.lan.authority, device_file=self.lan.device_file,
                                    bridge=host.Host(self.directory))
        def load(cookie):
            return exchange(phone.Handler, restarted, "/rpc", {"op":"load"}, cookie=cookie)[0].status

        self.assertNotEqual(*cookies)
        for cookie in cookies:
            self.assertEqual(load(cookie), 200)
        with patch.object(phone.time, "time", return_value=time.time()+phone.BROWSER_LIFETIME+1):
            self.assertEqual(load(cookies[0]), 401)
        self.desktop_op("forgetPhone")
        for cookie in cookies:
            self.assertEqual(load(cookie), 401)

    def test_both_phones_restart_retry_and_revocation(self):
        credentials={}
        for platform in ("iphone","android"):
            self.lan.code="12345678"
            response,data=exchange(phone.Handler,self.lan,"/"+platform+"/pair",{"code":"12345678"})
            self.assertEqual(response.status,200)
            credentials[platform]=json.loads(data)["token"]
            self.assertIsNone(self.lan.code)
        meals={}
        for platform in ("iphone","android"):
            meal=dict(id=str(uuid.uuid4()),date="2026-12-01",name=platform,items=[dict(product=FOOD,grams=32)])
            meals[platform]=meal
            for _ in range(2):
                response,data=exchange(phone.Handler,self.lan,"/"+platform+"/sync",{"meals":[meal]},token=credentials[platform])
                self.assertEqual(response.status,200,data)
                result=json.loads(data)["value"]
                self.assertEqual(result["accepted"],[meal["id"]])
                self.assertEqual(result["products"],[FOOD])
        current=self.desktop_op("load")
        self.assertEqual(len(current["meals"]),2)
        self.desktop_op("save",baseRevision=current["revision"],state=dict(current,meals=[],phoneReceipts=[]))
        self.lan.bridge=host.Host(self.directory)
        response,_=exchange(phone.Handler,self.lan,"/android/sync",{"meals":[meals["android"]]},token=credentials["android"])
        self.assertEqual(response.status,200)
        self.assertEqual(self.lan.bridge.journal.handle({"op":"load"})["meals"],[])
        self.assertEqual(exchange(phone.Handler,self.lan,"/iphone/sync",{"meals":[]},token=credentials["android"])[0].status,401)
        self.desktop_op("forgetPhone")
        for platform,token in credentials.items():
            self.assertEqual(exchange(phone.Handler,self.lan,"/"+platform+"/sync",{"meals":[]},token=token)[0].status,401)

    def test_household_migrates_all_legacy_data_and_survives_restart(self):
        old = dict(INITIAL, revision="v1", meals=[{"id":"breakfast","name":"Breakfast","date":"2026-12-01",
                   "items":[{"product":FOOD,"grams":40}]}], goals={"kcal":2200,"protein":100},
                   weights=[{"id":"2026-12-01","date":"2026-12-01","kg":68}],
                   templates=[{"id":"t","name":"Push"}], workouts=[{"id":"w","name":"Push"}], phoneReceipts=["prior"])
        path = self.directory/"journal.json"
        path.write_text(json.dumps(old))
        self.host.journal = host.Journal(path)
        first = self.desktop_op("load")
        self.assertEqual({key:first[key] for key in old},old)
        self.desktop_op("renameProfile", name="Sister")
        other = self.desktop_op("addProfile", name="Boyfriend")
        self.host.journal = host.Journal(path)
        self.assertEqual(len(self.desktop_op("profiles")),2)
        second = self.desktop_op("load",profileId=other)
        self.assertEqual(second["products"],old["products"])
        self.assertEqual(second["meals"],[])
        for key in ("goals","weights","templates","workouts","phoneReceipts"):
            self.assertNotIn(key,second)
        self.assertEqual(self.desktop_op("load")["profileName"],"Sister")

    def test_two_browser_profiles_concurrent_logs_and_shared_library(self):
        from concurrent.futures import ThreadPoolExecutor
        second = self.desktop_op("addProfile",name="Second")
        cookies = {}
        for profile in ("default",second):
            self.lan.pairing_profile = profile
            self.lan.code = "12345678"
            response,_ = exchange(phone.Handler,self.lan,"/pair",{"code":"12345678","profileId":"ignored"})
            self.assertEqual(response.status,200)
            cookies[profile] = response.getheader("Set-Cookie").split(";")[0]
        def call(profile,op,**args):
            response,data = exchange(phone.Handler,self.lan,"/rpc",dict(op=op,**args),cookie=cookies[profile])
            self.assertEqual(response.status,200,data)
            return json.loads(data)["value"]
        initial = {p:call(p,"load",profileId="override") for p in cookies}
        barrier = threading.Barrier(2)
        def record(profile):
            view = initial[profile]
            self.assertEqual(view["profileId"],profile)
            personal = dict(meals=[{"id":"lunch","date":"2026-12-06","name":profile,"items":[]}],
                weights=[{"id":"2026-12-06","kg":60 if profile=="default" else 86}],
                templates=[{"id":"push","name":profile}],workouts=[{"id":"session","name":profile}])
            barrier.wait(timeout=5)
            response = call(profile,"save",state=dict(view,**personal),baseRevision=view["revision"])
            if "conflict" in response:
                fresh = response["conflict"]
                self.assertEqual(fresh["meals"],[])
                self.assertEqual(fresh["profileId"],profile)
                self.assertIn("revision",call(profile,"save",state=dict(fresh,**personal),baseRevision=fresh["revision"]))
                return 1
            return 0
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(record,cookies)),1)
        first = call("default","load")
        products = [dict(FOOD,name="Shared oats")]
        call("default","save",state=dict(first,products=products),baseRevision=first["revision"])
        for p in cookies:
            view = call(p,"load")
            self.assertEqual(view["meals"][0]["name"],p)
            self.assertEqual(view["weights"][0]["kg"],60 if p=="default" else 86)
            self.assertEqual(view["templates"][0]["name"],p)
            self.assertEqual(view["workouts"][0]["name"],p)
            self.assertEqual(view["products"],products)
            self.assertNotIn("profiles",view)
        for op in ("profiles","renameProfile","addProfile","phoneStart"):
            self.assertEqual(exchange(phone.Handler,self.lan,"/rpc",{"op":op},cookie=cookies[second])[0].status,403)
        stale,_ = exchange(phone.Handler,self.lan,"/rpc",dict(op="revision",expectedProfile="default"),cookie=cookies[second])
        self.assertEqual(stale.status,409)
        forged = dict(call(second,"load"),profileId="default")
        self.assertEqual(exchange(phone.Handler,self.lan,"/rpc",dict(op="save",state=forged,
            baseRevision=forged["revision"]),cookie=cookies[second])[0].status,400)
        self.assertIn(b'Pair with Portion',exchange(phone.Handler,self.lan,"/pair",cookie=cookies[second])[1])

    def test_atomic_save_failure_leaves_previous_revision(self):
        before=self.desktop_op("load")
        with patch("journal.os.replace",side_effect=PermissionError("busy")):
            reply=self.host.request(dict(op="save",baseRevision=before["revision"],state=dict(before,products=[])))
        self.assertIn("error",reply)
        self.assertEqual(self.desktop_op("load"),before)
        self.assertEqual(host.Host(self.directory).journal.handle({"op":"load"}),before)

    def test_tls_identity_and_handshake_without_a_listener(self):
        address="192.168.1.15"
        path,pin=host.identity(self.host.devices,address)
        self.assertEqual(host.identity(self.host.devices,address),(path,pin))
        server=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        server.load_cert_chain(path)
        client=ssl.create_default_context(cafile=str(path))
        cin,cout,sin,sout=(ssl.MemoryBIO() for _ in range(4))
        caller=client.wrap_bio(cin,cout,server_hostname=address)
        receiver=server.wrap_bio(sin,sout,server_side=True)
        for _ in range(10):
            for peer in (caller,receiver):
                try:
                    peer.do_handshake()
                except ssl.SSLWantReadError:
                    pass
            if cout.pending: sin.write(cout.read())
            if sout.pending: cin.write(sout.read())
            if caller.version() and receiver.version(): break
        digest=hashlib.sha256(caller.getpeercert(binary_form=True)).hexdigest().upper()
        self.assertEqual(digest,pin.replace(":",""))
        caller.write(b'Portion')
        sin.write(cout.read())
        self.assertEqual(receiver.read(),b'Portion')

    def test_tls_and_qr_on_loopback(self):
        try:
            with socket.socket() as check: check.bind(("127.0.0.1",0))
        except PermissionError:
            self.skipTest("Local listening sockets are disabled in this environment")
        # Use a spare port to keep this test independent of a running installation.
        with patch.object(host,"private_address",return_value="127.0.0.1"), patch.object(phone,"PORT",0):
            info=self.host.sharing("phoneStart")
        self.addCleanup(self.host.close)
        self.assertTrue(info["iphoneQR"].startswith("data:image/svg+xml;base64,"))
        cert=self.host.devices/"127.0.0.1.pem"
        tls=ssl.create_default_context(cafile=str(cert))
        port=self.host.server.server_port
        connection=http.client.HTTPSConnection("127.0.0.1",port,context=tls,timeout=5)
        self.addCleanup(connection.close)
        connection.request("POST","/android/pair",json.dumps({"code":info["code"]}),
                           {"Host":self.host.server.authority,"Origin":info["url"],"Content-Type":"application/json"})
        response=connection.getresponse()
        self.assertEqual(response.status,200)
        self.assertIn("journalID",json.load(response))


if __name__=="__main__":
    unittest.main()
