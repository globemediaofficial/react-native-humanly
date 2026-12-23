import unittest
from fastapi.testclient import TestClient
from server import app


class Example(unittest.TestCase):
    def test_both_modes_fail_closed(self):
        c = TestClient(app)
        for kind in ("hand","face"):
            data = {"type":kind, "capabilities":{}}
            if kind == "face":
                data["purpose"] = "profile"
            start = c.post("/sessions",json=data).json()
            sid = start["session"]["id"]
            route = "/sessions/"+sid
            assert c.post(route+"/complete").status_code == 409
            for i in range(start["total"]):
                step = c.post(route+"/next").json()
                marker = dict(challengeId=step["id"], nonce=step["nonce"], sessionId=sid,
                              sequenceIndex=i, videoMs=(i+1)*2000, durationMs=900, completedAt=step["issuedAt"])
                assert c.post(route+"/evidence",json=marker).status_code == 200
                assert c.post(route+"/evidence",json=marker).status_code == 409
            r = c.post(route+"/complete",headers={"content-type":"video/mp4"},content=b"invalid")
            self.assertEqual(r.json()["status"],"REJECTED")
            self.assertEqual(c.get(route).json()["status"],"failed")
