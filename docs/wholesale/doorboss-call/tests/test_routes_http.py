"""v95 (12/15): the real doorboss_ai.py HTTP server, /ask/propose and /ask/confirm, end to end on 127.0.0.1 (random port).
The portal sign-in check (who_is) and the data store are fakes; nothing leaves the box."""
import os, sys, json, tempfile, threading, unittest, urllib.request, urllib.error
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE)); sys.path.insert(0, HERE)
TMP = tempfile.mkdtemp()
os.environ.setdefault("DOORBOSS_STATE", os.path.join(TMP, "state.json")); os.environ["DOORBOSS_ASSIST_AUDIT"] = os.path.join(TMP, "audit.jsonl")
os.environ.pop("DOORBOSS_ASSIST_ACTIONS", None)
import doorboss_ai as SRV, rep_assistant as RA, rep_actions as RX
from test_rep_actions import FakeStore, ALICE, BOB, L_A, L_B

class Routes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._who = RA.who_is
        RA.who_is = lambda tok: {"tok-alice": ALICE, "tok-bob": BOB}.get((tok or "").strip()) or (_ for _ in ()).throw(RA.AskError(401, "sign in to DoorBoss again"))
        cls.srv = SRV.serve(port=0); threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = "http://127.0.0.1:%d" % cls.srv.server_address[1]
    @classmethod
    def tearDownClass(cls): cls.srv.shutdown(); RA.who_is = cls._who
    def setUp(self): RX.STORE[0] = FakeStore()
    def post(self, path, body, tok):
        req = urllib.request.Request(self.url + path, data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + tok} if tok else {})})
        try:
            with urllib.request.urlopen(req, timeout=10) as r: return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
    def test_propose_confirm_replay(self):
        c, p = self.post("/ask/propose", {"tool": "draft_and_send_text", "args": {"lead_id": L_A, "message": "Hi from Alice"}}, "tok-alice")
        self.assertEqual(c, 200); self.assertEqual(p["card"]["recipient"], "+17025550101")
        c, out = self.post("/ask/confirm", {"token": p["token"], "payload": p["payload"]}, "tok-alice")
        self.assertEqual((c, out["dry_run"]), (200, True))
        c, out = self.post("/ask/confirm", {"token": p["token"], "payload": p["payload"]}, "tok-alice")
        self.assertEqual(c, 409)
    def test_scoping_over_http(self):
        c, out = self.post("/ask/propose", {"tool": "add_note", "args": {"lead_id": L_B, "note": "sneaky"}}, "tok-alice")
        self.assertEqual((c, out), (404, {"error": "no such lead"}))
        c, p = self.post("/ask/propose", {"tool": "add_note", "args": {"lead_id": L_A, "note": "mine"}}, "tok-alice")
        c, out = self.post("/ask/confirm", {"token": p["token"], "payload": p["payload"]}, "tok-bob")   # Bob replays Alice's approval
        self.assertEqual(c, 403)
    def test_needs_sign_in(self):
        self.assertEqual(self.post("/ask/propose", {"tool": "add_note", "args": {}}, "")[0], 401)
        self.assertEqual(self.post("/ask/confirm", {"token": "x", "payload": {}}, "tok-nobody")[0], 401)

if __name__ == "__main__": unittest.main()
