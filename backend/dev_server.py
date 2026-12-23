"""Local LAN dev wrapper for server.py.

Startup:
  - generates random PROFILE_SECRET (>=32 chars)
  - generates random 8-digit pairing code
  - prints pairing code to flushed stdout

Never logs tokens or photos.
"""
from __future__ import annotations
import os, secrets, threading, time
from collections import defaultdict
from typing import Dict, List, Tuple

from fastapi import Header, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from server import app as server_app, analyze, lock, sessions, issue_token, User

# ---------------------------------------------------------------------------
# Startup secrets
# ---------------------------------------------------------------------------
_secret = secrets.token_hex(32)
_pairing_code = "".join(secrets.choice("0123456789") for _ in range(8))
os.environ["PROFILE_SECRET"] = _secret

print(f"PAIRING_CODE={_pairing_code}", flush=True)

# ---------------------------------------------------------------------------
# In-memory profile store (never touches disk)
# ---------------------------------------------------------------------------
MAX_PROFILES = 8
PROFILE_TTL = 15 * 60  # seconds


class _InMemoryProfileFile:
    """Mimics pathlib.Path for a single file (only read_bytes needed)."""
    __slots__ = ("_data",)

    def __init__(self, data: bytes):
        self._data = data

    def read_bytes(self) -> bytes:
        return self._data


class _InMemoryProfiles:
    """Drop-in replacement for server.PROFILES.

    Supports ``PROFILES / "filename"`` returning an object with read_bytes().
    Entries expire after PROFILE_TTL seconds.
    """
    def __init__(self):
        self._store: Dict[str, Tuple[bytes, float]] = {}

    def __truediv__(self, filename: str) -> _InMemoryProfileFile:
        entry = self._store.get(filename)
        if entry is None:
            raise FileNotFoundError(filename)
        data, created = entry
        if time.time() - created > PROFILE_TTL:
            del self._store[filename]
            raise FileNotFoundError(filename)
        return _InMemoryProfileFile(data)

    def put(self, filename: str, data: bytes):
        now = time.time()
        self._store[filename] = (data, now)
        while len(self._store) > MAX_PROFILES:
            oldest = min(self._store, key=lambda k: self._store[k][1])
            del self._store[oldest]

    def remove(self, filename: str):
        self._store.pop(filename, None)

    def cleanup_expired(self):
        now = time.time()
        expired = [k for k, (_, ts) in self._store.items() if now - ts > PROFILE_TTL]
        for k in expired:
            del self._store[k]


_mem_profiles = _InMemoryProfiles()
import server as _server_mod
_server_mod.PROFILES = _mem_profiles

# Background cleanup thread (expires profiles and sessions every 30s)
def _cleanup_loop():
    while True:
        time.sleep(30)
        _mem_profiles.cleanup_expired()
        now = time.time()
        with lock:
            expired_sessions = [sid for sid, s in sessions.items() if now >= s["expiry"]]
            for sid in expired_sessions:
                del sessions[sid]

threading.Thread(target=_cleanup_loop, daemon=True).start()

# ---------------------------------------------------------------------------
# Rate limiter: 5 bad pairing-code attempts per IP per minute
# ---------------------------------------------------------------------------
_rate_lock = threading.Lock()
_bad_attempts: Dict[str, List[float]] = defaultdict(list)
RATE_LIMIT = 5
RATE_WINDOW = 60


def _check_rate(ip: str) -> bool:
    now = time.time()
    with _rate_lock:
        _bad_attempts[ip] = [t for t in _bad_attempts[ip] if now - t < RATE_WINDOW]
        if len(_bad_attempts[ip]) >= RATE_LIMIT:
            return False
        return True


def _record_bad(ip: str):
    with _rate_lock:
        _bad_attempts[ip].append(time.time())


# ---------------------------------------------------------------------------
# Body streaming helper
# ---------------------------------------------------------------------------
MAX_BODY = 4 * 1024 * 1024  # 4 MiB


async def _read_body(request: Request, limit: int = MAX_BODY) -> bytes:
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise HTTPException(413, "Body too large")
        chunks.append(chunk)
    return b"".join(chunks)


# ---------------------------------------------------------------------------
# Dev endpoints (added to existing server app)
# ---------------------------------------------------------------------------
@server_app.get("/health")
async def health():
    return {"ok": True}


@server_app.post("/dev/hand")
async def dev_hand(request: Request,
                     x_pairing_code: str = Header(default="", alias="X-Pairing-Code")):
    client_ip = request.client.host if request.client else "unknown"
    if not _check_rate(client_ip):
        raise HTTPException(429, "Too many pairing attempts")

    import hmac as _hmac
    if not _hmac.compare_digest(x_pairing_code, _pairing_code):
        _record_bad(client_ip)
        raise HTTPException(403, "Invalid pairing code")


    return JSONResponse({"token": issue_token(secrets.token_urlsafe(12), 900)})


@server_app.post("/dev/enroll")
async def dev_enroll(request: Request,
                     x_pairing_code: str = Header(default="", alias="X-Pairing-Code")):
    client_ip = request.client.host if request.client else "unknown"
    if not _check_rate(client_ip):
        raise HTTPException(429, "Too many pairing attempts")

    import hmac as _hmac
    if not _hmac.compare_digest(x_pairing_code, _pairing_code):
        _record_bad(client_ip)
        raise HTTPException(403, "Invalid pairing code")

    data = await _read_body(request)

    def _analyze_sync():
        with lock:
            return analyze(data)

    try:
        embedding, roll, rgb = await run_in_threadpool(_analyze_sync)
    except Exception as exc:
        raise HTTPException(422, f"Face validation failed: {exc}")

    subject = secrets.token_urlsafe(12)
    _mem_profiles.put(subject + ".jpg", data)
    token = issue_token(subject, 900)
    return JSONResponse({"token": token})


@server_app.delete("/dev/profile")
async def dev_delete_profile(user: User):
    _mem_profiles.remove(user + ".jpg")
    with lock:
        to_del = [sid for sid, s in sessions.items() if s.get("user") == user]
        for sid in to_del:
            del sessions[sid]
    return Response(status_code=204)


# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(server_app, host="0.0.0.0", port=8000, log_level="warning")
