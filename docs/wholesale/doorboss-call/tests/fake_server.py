#!/usr/bin/env python3
"""Local test server for the call window + homeowner viewer (12/15, Chief crew (present)). Runs the REAL doorboss_ai.py handler with Daily STUBBED (no network, no keys).
   python3 fake_server.py [port]   -> http://127.0.0.1:<port>/call , /join , /j/<code> ; team code: test-call-code-123
   Nothing leaves this machine: daily() is replaced by an in-memory fake; the LLM / portal paths are never called by the present flow."""
import os, sys, secrets, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.dirname(HERE)
PORT = int(sys.argv[1]) if __name__ == "__main__" and len(sys.argv) > 1 else 8102
os.environ.update({k: v for k, v in {"DOORBOSS_CALL_CODE": "test-call-code-123", "DOORBOSS_ORIGINS": "http://127.0.0.1:%d" % PORT, "DOORBOSS_STATIC": SRC,
                   "DOORBOSS_STATE": os.path.join(tempfile.mkdtemp(prefix="dbai-"), "state.json"), "DAILY_API_KEY": "", "DOORBOSS_RECORD": "0"}.items() if not (k == "DOORBOSS_STATIC" and os.environ.get(k))})   # DOORBOSS_STATIC may be overridden (before/after screenshots)
sys.path.insert(0, SRC)
import doorboss_ai as D

def fake_daily(method, path, body=None):
    if method == "POST" and path == "/rooms": return {"name": body["name"], "url": "https://fake-test.daily.co/" + body["name"]}
    if method == "POST" and path == "/meeting-tokens": return {"token": "tok_" + secrets.token_hex(16)}
    if method == "GET" and path.startswith("/rooms/"): return {"url": "https://fake-test.daily.co/" + path.rsplit("/", 1)[1], "config": {}}
    return {}
D.daily = fake_daily

def serve(port=PORT):
    return D.serve(port=port)

if __name__ == "__main__":
    s = serve(); print("fake doorboss-ai on http://127.0.0.1:%d" % s.server_address[1], flush=True); s.serve_forever()
