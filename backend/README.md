# Minimal example backend

Use this small FastAPI app to learn how `processVerification` exchanges challenges, timing markers and a silent recording. **It never verifies a person.** It discards uploaded bytes and returns `REJECTED` with reason `VERIFIER_NOT_CONFIGURED` for a completed upload. There are no models, profiles, credentials, billing services or outbound webhooks.

## Run locally

From this directory on Python 3.12, run

```sh
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m unittest discover
uvicorn server:app --host 127.0.0.1 --port 8787 --workers 1 --no-access-log
```

Use a private HTTPS proxy reachable from your test device. Keep it isolated. There is no authentication. The process keeps up to 100 short-lived challenge sessions in memory. Restarting it clears all sessions. Use synthetic or consented test inputs only.

## Build your own integration

Follow [the transport contract](../sdk/BACKEND.md#configure-a-custom-server). Your custom processor owns authentication, headers, routing and error handling. Your trusted server must bind attempts to users, validate timing and replay protection, evaluate actual video, verify identity against an authoritative reference where applicable, and deliver decisions securely. An accepted timing marker never proves success.

For managed hand verification and face matching, see [hosted requests](../sdk/BACKEND.md#authorize-a-hosted-verification). The hosted implementation is private.
