"""Single-process transport example. No credentials, retention or biometric verdicts."""
import secrets
import time
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Request, Response

app = FastAPI()
sessions = {}
fingers = dict(pinch_index=8, pinch_middle=12, pinch_ring=16, pinch_little=20)


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()


def lookup(sid, active=True):
    s = sessions.get(sid)
    if not s or s["expires"] <= time.time():
        sessions.pop(sid, None)
        raise HTTPException(410)
    if active and s["status"] not in ("created", "active"):
        raise HTTPException(409)
    return s


@app.post("/sessions")
async def start(body: dict):
    kind = body.get("type")
    if kind not in ("hand", "face") or body.get("purpose") != ("profile" if kind == "face" else None):
        raise HTTPException(422)
    now = time.time()
    for old in list(sessions):
        if sessions[old]["expires"] <= now:
            del sessions[old]
    if len(sessions) >= 100:
        raise HTTPException(429)
    sid = secrets.token_hex(20)
    choices = list(fingers) if kind == "hand" else ["smile", "blink", "tilt_left", "tilt_right"]
    plan = secrets.SystemRandom().sample(choices, 2 if kind == "hand" else 4)
    sessions[sid] = dict(expires=now+180, plan=plan, step=None, marks=[], status="created")
    return dict(total=len(plan), session=dict(id=sid, provider="remote", verificationType=kind,
        createdAt=iso(now), expiresAt=iso(now+180), currentChallenge=None, completedChallenges=[],
        status="created", capabilities=dict(videoRequired=True, faceMatching=kind=="face")))


@app.post("/sessions/{sid}/next")
async def next_step(sid: str):
    s = lookup(sid)
    index = len(s["marks"])
    if index >= len(s["plan"]):
        raise HTTPException(409)
    if not s["step"]:
        now = time.time()
        action = s["plan"][index]
        s["status"] = "active"
        s["step"] = dict(id=secrets.token_hex(16), sessionId=sid, nonce=secrets.token_hex(24),
            type=action, sequenceIndex=index, issuedAt=iso(now), expiresAt=iso(min(now+35,s["expires"])),
            parameters={"targetFinger":fingers[action]} if action in fingers else {},
            requiredDuration=800, timeout=35000)
    return s["step"]


@app.post("/sessions/{sid}/evidence")
async def evidence(sid: str, body: dict):
    s = lookup(sid)
    step = s["step"]
    if not step or any(body.get(k) != step[v] for k,v in
        (("sessionId","sessionId"),("challengeId","id"),("nonce","nonce"),("sequenceIndex","sequenceIndex"))):
        raise HTTPException(409)
    mark = body.get("videoMs")
    if type(mark) is not int or mark <= (s["marks"] or [0])[-1] or iso(time.time()) >= step["expiresAt"]:
        raise HTTPException(409)
    s["marks"].append(mark)
    s["step"] = None
    return dict(status="AWAITING_SERVER_VERIFICATION", sessionId=sid,
                evidence={k:body.get(k) for k in ("sessionId","challengeId","nonce","sequenceIndex","durationMs","completedAt")})


@app.post("/sessions/{sid}/complete")
async def complete(sid: str, request: Request):
    s = lookup(sid)
    if len(s["marks"]) != len(s["plan"]):
        raise HTTPException(409)
    if request.headers.get("content-type") not in ("video/mp4","video/quicktime"):
        raise HTTPException(415)
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > 32 * 1024 * 1024:
            raise HTTPException(413)
    if not size:
        raise HTTPException(422)
    # Replace the discard loop with your trusted video evaluator. Never trust markers alone.
    lookup(sid)["status"] = "failed"
    return dict(status="REJECTED", sessionId=sid, reason="VERIFIER_NOT_CONFIGURED")


@app.get("/sessions/{sid}")
async def status(sid: str):
    return {"status":lookup(sid, False)["status"]}


@app.post("/sessions/{sid}/cancel", status_code=204)
async def cancel(sid: str):
    lookup(sid)["status"] = "cancelled"
    return Response(status_code=204)
