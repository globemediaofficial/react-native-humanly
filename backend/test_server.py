"""Run with PROFILE_TEST_IMAGE, PROFILE_OTHER_IMAGE, PROFILE_TEST_VIDEO."""
import base64, os, secrets, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from PIL import Image
import server as s

VIDEO_META = ['challengeId','nonce','sequenceIndex','completedAt','durationMs','type']

class ProfileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        s.PROFILES=Path(cls.tmp.name)
        os.environ["PROFILE_SECRET"]=secrets.token_urlsafe(48)
        cls.photo=Image.open(os.environ["PROFILE_TEST_IMAGE"]).convert("RGB")
        cls.photo.save(s.PROFILES/"alice.jpg",quality=96)
        cls.other=Image.open(os.environ["PROFILE_OTHER_IMAGE"]).convert("RGB")
        cls.video=Path(os.environ["PROFILE_TEST_VIDEO"]).read_bytes()
        cls.client=TestClient(s.app)
        cls.client.headers["Authorization"]="Bearer "+s.issue_token("alice")
    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.tmp.cleanup()

    def setUp(self):
        s.sessions.clear()
        r=self.client.post("/sessions",json={"type":"face","purpose":"profile","capabilities":{}})
        self.assertEqual(r.status_code,200,r.text)
        self.sid=r.json()["session"]["id"]
        self.url="/sessions/"+self.sid

    def steps(self):
        for i in range(4):
            c=self.client.post(self.url+"/next").json()
            s.sessions[self.sid]["issued"]-=1
            payload=dict(sessionId=self.sid,challengeId=c["id"],nonce=c["nonce"],
              sequenceIndex=i,durationMs=800,completedAt=s.iso(s.time.time()),videoMs=(i+1)*1000)
            r=self.client.post(self.url+"/evidence",json=payload)
            self.assertEqual(r.status_code,200,r.text)

    def test_livejpeg_rejected_422(self):
        c=self.client.post(self.url+"/next").json()
        s.sessions[self.sid]["issued"]-=1
        payload=dict(sessionId=self.sid,challengeId=c["id"],nonce=c["nonce"],
          sequenceIndex=0,durationMs=800,completedAt=s.iso(s.time.time()),videoMs=1000)
        payload["liveJPEG"]="fake"
        r=self.client.post(self.url+"/evidence",json=payload)
        self.assertEqual(r.status_code,422)

    def test_incomplete_409(self):
        r=self.client.post(self.url+"/complete",content=self.video,headers={"Content-Type":"video/mp4"})
        self.assertEqual(r.status_code,409)
        self.assertIn("detail",r.json())

    def test_invalid_auth_401(self):
        self.assertEqual(self.client.get(self.url,headers={"Authorization":"Bearer invalid"}).status_code,401)

    def test_real_static_video_rejected(self):
        self.steps()
        r=self.client.post(self.url+"/complete",content=self.video,headers={"Content-Type":"video/mp4"})
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json()["status"],"REJECTED")

    def test_protocol_success_patch(self):
        self.steps()
        with patch.object(s.video_check,"verify_video",return_value=True):
            r=self.client.post(self.url+"/complete",content=self.video,headers={"Content-Type":"video/mp4"})
            self.assertEqual(r.status_code,200)
            self.assertEqual(r.json()["status"],"SERVER_VERIFIED")
        r=self.client.post(self.url+"/complete",content=self.video,headers={"Content-Type":"video/mp4"})
        self.assertEqual(r.status_code,409)

    def test_json_415(self):
        r=self.client.post(self.url+"/complete",json=dict(),headers={"Content-Type":"application/json"})
        self.assertEqual(r.status_code,415)

    def test_model(self):
        reference=s.sessions[self.sid]["reference"]
        data=(s.PROFILES/"alice.jpg").read_bytes()
        self.assertTrue(s.verify_photo(data,reference,"smile"))
        self.assertFalse(s.verify_photo(data,reference,"tilt_left"))
        self.assertFalse(s.verify_photo(data,reference,"tilt_right"))
        b=s.io.BytesIO()
        self.other.save(b,"JPEG")
        other,_,_=s.analyze(b.getvalue())
        self.assertLess(float(other@reference),.45)
        with self.assertRaises(ValueError):
            b=s.io.BytesIO()
            Image.new("RGB",(400,400)).save(b,"JPEG")
            s.analyze(b.getvalue())

if __name__=="__main__": unittest.main()
