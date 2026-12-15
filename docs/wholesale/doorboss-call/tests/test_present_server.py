#!/usr/bin/env python3
"""python3 -m unittest docs/wholesale/doorboss-call/tests/test_present_server.py  (no network; Daily is stubbed)
   Proves 1.24 is backward compatible: /room still returns every old field, and the new viewer_url / short_url / /join / /j/<code> work."""
import os, sys, json, threading, unittest, urllib.request, urllib.error, http.client
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fake_server as F
D = F.D

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None

class PresentServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = F.serve(0); cls.port = cls.srv.server_address[1]; cls.base = "http://127.0.0.1:%d" % cls.port
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
    @classmethod
    def tearDownClass(cls): cls.srv.shutdown()
    def post(self, path, body, code="test-call-code-123"):
        r = urllib.request.Request(self.base + path, data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json", "X-Call-Code": code})
        try:
            with urllib.request.urlopen(r) as x: return x.status, json.loads(x.read())
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
    def get(self, path):
        c = http.client.HTTPConnection("127.0.0.1", self.port); c.request("GET", path); r = c.getresponse(); b = r.read(); c.close(); return r, b

    def test_room_old_fields_unchanged_plus_new(self):
        st, j = self.post("/room", {"rep_name": "Chase Fowler"})
        self.assertEqual(st, 200)
        for k in ("room_name", "room_url", "rep_token", "guest_url", "exp", "record_allowed", "inperson"): self.assertIn(k, j)   # what DoorBoss + VideoCallButton read
        self.assertTrue(j["guest_url"].startswith(j["room_url"] + "?t="))                                                    # old homeowner link unchanged
        self.assertRegex(j["room_name"], r"^db-[0-9a-f]{10}$")
        self.assertTrue(j["viewer_url"].startswith(self.base + "/join#u="))
        self.assertRegex(j["short_url"], r"^" + self.base + r"/j/[A-Za-z0-9_-]{12}$")

    def test_client_cannot_inject_base(self):
        st, j = self.post("/room", {"rep_name": "x", "_base": "https://evil.example"})
        self.assertEqual(st, 200); self.assertFalse(j["short_url"].startswith("https://evil"))

    def test_short_link_redirects_to_viewer_then_ends(self):
        st, j = self.post("/room", {"rep_name": "Rep"})
        r, _ = self.get(j["short_url"].replace(self.base, ""))
        self.assertEqual(r.status, 302); self.assertEqual(self.base + r.getheader("Location"), j["viewer_url"])
        self.assertEqual(self.post("/room/end", {"room_name": j["room_name"]})[0], 200)
        r, b = self.get(j["short_url"].replace(self.base, ""))
        self.assertEqual(r.status, 200); self.assertIn(b"This call link has ended", b)   # ended looks like the plain page, no pass inside
        self.assertNotIn(b"tok_", b)

    def test_unknown_and_bad_codes(self):
        for c in ("/j/AAAAAAAAAAAA", "/j/../../etc", "/j/"):
            r, b = self.get(c); self.assertEqual(r.status, 200); self.assertNotIn(b"tok_", b)

    def test_join_page_and_csp(self):
        r, b = self.get("/join"); self.assertEqual(r.status, 200); self.assertIn(b"Join the call", b)
        self.assertEqual(r.getheader("Content-Security-Policy"), "frame-ancestors 'self'")

    def test_rejoin_returns_viewer_too(self):
        st, j = self.post("/room", {"rep_name": "Rep"})
        st2, k = self.post("/room/rejoin", {"room_name": j["room_name"], "rep_name": "Rep"})
        self.assertEqual(st2, 200); self.assertEqual(k["guest_url"], j["guest_url"]); self.assertEqual(k["short_url"], j["short_url"]); self.assertEqual(k["viewer_url"], j["viewer_url"])

    def test_auth_still_required(self):
        self.assertEqual(self.post("/room", {"rep_name": "x"}, code="wrong")[0], 401)

if __name__ == "__main__": unittest.main()
