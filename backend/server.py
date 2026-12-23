"""Single-worker profile verification service. Never accept a reference from the mobile client."""
from __future__ import annotations
import base64, hashlib, hmac, io, math, os, random, re, secrets, sys, threading, time
import video_check
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Optional
import cv2 as cv
import numpy as np
from PIL import Image, ImageOps
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

ROOT = Path(__file__).resolve().parent
MODELS = ROOT / "models"
PROFILES = Path(os.getenv("PROFILE_DIR", ROOT / "profiles"))
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
sessions = {}
lock = threading.RLock()
recognizer = cv.FaceRecognizerSF.create(str(MODELS/"sface.onnx"), "")
landmarker = None
rng = random.SystemRandom()

def issue_token(subject: str, lifetime: int = 600) -> str:
    """Call from a trusted account service after authentication."""
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", subject):
        raise ValueError("Invalid subject")
    key = os.environ.get("PROFILE_SECRET","")
    if len(key) < 32:
        raise RuntimeError("Configure PROFILE_SECRET")
    payload = f"{subject}.{int(time.time())+lifetime}"
    return payload+"."+hmac.new(key.encode(),payload.encode(),"sha256").hexdigest()

def authenticate(authorization: Annotated[str, Header()] = ""):
    try:
        scheme, token = authorization.split(" ",1)
        subject, exp, mac = token.split(".")
        if scheme != "Bearer" or not exp.isdigit() or int(exp) <= time.time():
            raise ValueError
        key = os.environ.get("PROFILE_SECRET","")
        if len(key)<32 or not re.fullmatch(r"[a-zA-Z0-9_-]{1,100}",subject):
            raise ValueError
        expected = hmac.new(key.encode(),f"{subject}.{exp}".encode(),"sha256").hexdigest()
        if not hmac.compare_digest(expected,mac):
            raise ValueError
        return subject
    except (ValueError,TypeError):
        raise HTTPException(401,"Invalid or expired session token")

User = Annotated[str, Depends(authenticate)]

def iso(t):
    return datetime.fromtimestamp(t,timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")

def analyze(data:bytes):
    with Image.open(io.BytesIO(data)) as im:
        if im.format not in ("JPEG","PNG") or im.width*im.height>16_000_000:
            raise ValueError("Image dimensions")
        image=ImageOps.exif_transpose(im).convert("RGB")
        image.thumbnail((1024,1024))
        rgb=np.asarray(image)
    bgr=cv.cvtColor(rgb,cv.COLOR_RGB2BGR)
    detection=cv.FaceDetectorYN.create(str(MODELS/"yunet.onnx"),"",bgr.shape[1::-1],0.78)
    faces=detection.detect(bgr)[1]
    if faces is None or len(faces)!=1 or min(faces[0][2:4])<64:
        raise ValueError("One clear face required")
    face=faces[0]
    embedding=recognizer.feature(recognizer.alignCrop(bgr,face)).reshape(-1).copy()
    length=np.linalg.norm(embedding)
    if embedding.size!=128 or not np.isfinite(length) or length<=0:
        raise ValueError("Bad embedding")
    # JPEG is upright and unmirrored. A participant's left ear is on image right.
    roll=math.degrees(math.atan2(float(face[7]-face[5]),float(face[6]-face[4])))
    return embedding/length,roll,rgb

def smiling(rgb):
    global landmarker
    import mediapipe as mp
    vision=mp.tasks.vision
    if landmarker is None:
        opts=vision.FaceLandmarkerOptions(
          base_options=mp.tasks.BaseOptions(model_asset_path=str(MODELS/"face_landmarker.task")),
          num_faces=2,output_face_blendshapes=True)
        landmarker=vision.FaceLandmarker.create_from_options(opts)
    result=landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(rgb)))
    if len(result.face_blendshapes)!=1:
        return False
    scores={b.category_name:b.score for b in result.face_blendshapes[0]}
    return min(scores.get("mouthSmileLeft",0),scores.get("mouthSmileRight",0))>=.30

def verify_photo(photo,reference,action):
    candidate,roll,rgb=analyze(photo)
    if not float(np.dot(reference,candidate)) >= .45:
        return False
    if action=="smile": return smiling(rgb)
    if action=="tilt_left": return 5<=roll<=45
    if action=="tilt_right": return -45<=roll<=-5
    return False

class Start(BaseModel):
    type:str
    purpose:str=""
    capabilities:dict

class Evidence(BaseModel):
    model_config=ConfigDict(extra="forbid",strict=True)
    sessionId:str
    challengeId:str
    nonce:str
    sequenceIndex:int
    durationMs:int
    completedAt:str
    videoMs:Optional[int]=Field(None,ge=1,le=60000)

@app.exception_handler(422)
async def invalid_data(request,exc):
    return Response(status_code=422)

from fastapi.exceptions import RequestValidationError
app.add_exception_handler(RequestValidationError,invalid_data)

def get(sid,user):
    s=sessions.get(sid)
    if not s or s["user"]!=user: raise HTTPException(404,"Session unavailable")
    if time.time()>=s["expiry"]:
        sessions.pop(sid,None)
        raise HTTPException(410,"Expired session")
    return s

def active(sid,user):
    s=get(sid,user)
    if s["status"] not in ("active","created"): raise HTTPException(409,"Terminal session")
    return s

@app.post("/sessions")
def create(body:Start,user:User):
    with lock:
        now=time.time()
        for k in list(sessions):
            if sessions[k]["expiry"]<=now: sessions.pop(k)
        if sum(s["user"]==user and s["status"] in ("created","active") for s in sessions.values())>=4:
            raise HTTPException(429,"Too many active sessions")
        sid=secrets.token_hex(20)
        is_hand = body.type == "hand"
        if is_hand:
            # Hand session: no profile read, random two different finger challenges
            all_fingers = ["pinch_index","pinch_middle","pinch_ring","pinch_little"]
            plan = rng.sample(all_fingers, 2)
            sessions[sid]=dict(user=user,hand=True,expiry=now+180,plan=plan,index=0,
                               current=None,status="created",used=[])
            return {"total":len(plan),"session":dict(id=sid,provider="remote",verificationType="hand",
                createdAt=iso(now),expiresAt=iso(now+180),currentChallenge=None,completedChallenges=[],
                status="created",capabilities={**body.capabilities,"faceMatching":False,"videoRequired":True})}
        else:
            # Face session (existing logic)
            if body.type!="face" or body.purpose!="profile":
                raise HTTPException(400,"Profile sessions only")
            try: ref=analyze((PROFILES/(user+".jpg")).read_bytes())[0]
            except Exception: raise HTTPException(422,"A valid enrolled profile is required")
            plan=["tilt_left","tilt_right","smile","blink"]
            rng.shuffle(plan)
            sessions[sid]=dict(user=user,hand=False,reference=ref,expiry=now+180,plan=plan,index=0,
                               current=None,status="created",used=[])
            return {"total":len(plan),"session":dict(id=sid,provider="remote",verificationType="face",
                createdAt=iso(now),expiresAt=iso(now+180),currentChallenge=None,completedChallenges=[],
                status="created",capabilities={**body.capabilities,"faceMatching":True,"videoRequired":True})}

@app.post("/sessions/{sid}/next")
def next_step(sid:str,user:User):
    with lock:
        s=active(sid,user)
        if s["current"]:return s["current"]
        if s["index"]>=len(s["plan"]):raise HTTPException(409,"No remaining challenges")
        now=time.time()
        s["status"]="active"
        s["issued"]=now
        challenge_type = s["plan"][s["index"]]
        parameters = {}
        if s.get("hand"):
            # Map hand challenge types to targetFinger values
            finger_map = {
                "pinch_index": 8,
                "pinch_middle": 12,
                "pinch_ring": 16,
                "pinch_little": 20
            }
            parameters["targetFinger"] = finger_map.get(challenge_type, 0)
        s["current"]=dict(id=secrets.token_hex(16),nonce=secrets.token_hex(24),sessionId=sid,
            type=challenge_type,parameters=parameters,sequenceIndex=s["index"],issuedAt=iso(now),
            expiresAt=iso(min(s["expiry"],now+35)),requiredDuration=800,timeout=35000)
        return s["current"]

@app.post("/sessions/{sid}/evidence")
def evidence(sid:str,body:Evidence,user:User):
    with lock:
        s=active(sid,user)
        c=s["current"]
        if not c or (body.sessionId,body.challengeId,body.nonce,body.sequenceIndex)!=(sid,c["id"],c["nonce"],s["index"]):
            raise HTTPException(409,"Challenge mismatch")
        elapsed=(time.time()-s["issued"])*1000
        if not c["requiredDuration"]<=body.durationMs<=min(elapsed,c["timeout"]) or elapsed>c["timeout"]:
            raise HTTPException(409,"Invalid capture timing")
        
        is_hand = s.get("hand")
        if body.videoMs is None:
            raise HTTPException(409,"Video required")
        previous_mark=s["used"][-1] if s["used"] else 0
        if body.videoMs < previous_mark + (1500 if is_hand else 500):
            raise HTTPException(409,"Video timing invalid")
        s["used"].append(body.videoMs)
        s["current"]=None
        s["index"]+=1
        s["last"]=body.model_dump(exclude={"videoMs"})
        return dict(status="AWAITING_SERVER_VERIFICATION",sessionId=sid,evidence=s["last"])

@app.post("/sessions/{sid}/complete")
async def complete(sid:str,request:Request,user:User):
    with await video_check.read_video(request) as file:
        def verify_sync():
            with lock:
                s=active(sid,user)
                if s["index"]!=len(s["plan"]) or s["current"]: raise HTTPException(409,"Incomplete")
                if s.get("hand"):
                    from hand_video import verify_hand_video
                    reason=verify_hand_video(file,s["plan"],s["used"])
                    if reason is not None:
                        s["status"]="failed"
                        return dict(status="REJECTED",sessionId=sid,reason=reason)
                    s["status"]="completed"
                    ev = dict(s["last"])
                    ev["handVerified"]=True
                    return dict(status="SERVER_VERIFIED",sessionId=sid,evidence=ev)
                verified=video_check.verify_video(file,s["reference"],s["plan"],s["used"],sys.modules[__name__])
                if not verified:
                    s["status"]="failed"
                    s.pop("reference",None)
                    reason = video_check.get_last_reason() or "VIDEO_DECODE"
                    return dict(status="REJECTED",sessionId=sid,reason=reason)
                s["status"]="completed"
                s.pop("reference",None)
                return dict(status="SERVER_VERIFIED",sessionId=sid,evidence=s["last"],profileMatched=True,livenessPassed=True)
        return await run_in_threadpool(verify_sync)

@app.post("/sessions/{sid}/cancel")
def cancel(sid:str,user:User):
    with lock:
        s=active(sid,user)
        s["status"]="cancelled"
        s.pop("reference",None)
        return Response(status_code=204)

@app.get("/sessions/{sid}")
def status(sid:str,user:User):
    with lock:
        return {"status":get(sid,user)["status"]}
