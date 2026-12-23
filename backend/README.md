# Face and hand verification server

| SDK mode | Use it for | What it checks |
|---|---|---|
| `hand` | Human verification | A person follows randomized finger-pinch prompts. This does not identify the person. |
| `face` | Profile photo identity matching | A live face matches the enrolled profile photo and passes movement challenges. This does not validate a legal identity. |

**Local mode is for testing only.** A modified app can forge a local result. Use backend verification for real decisions and enforce access on your server. Never unlock an account based solely on a client callback.

See [layout configuration](../sdk/README.md#configure-once-in-the-main-layout) and [webhook callbacks](../sdk/BACKEND.md#decision-webhooks).

Single-process reference backend for react-native-humanly 0.4.0. This service accepts authenticated face profile and hand video sessions.

## Run locally

Use Python 3.12. Install the system libraries required by OpenCV and MediaPipe for your OS. Do not expose this development server directly to the internet.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
export PROFILE_SECRET="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
export PROFILE_DIR="$PWD/profiles"
mkdir -p "$PROFILE_DIR"
# Place a consented, trusted account portrait at profiles/alice.jpg before starting.
python -c 'from server import issue_token; print(issue_token("alice"))'
uvicorn server:app --host 127.0.0.1 --port 8080 --workers 1
```

Use an HTTPS reverse proxy at the URL you pass to the SDK. Set a request size cap of 32 MiB for /complete and a small JSON limit elsewhere, a rate limit and a concurrency limit. Disable body logging. Keep model files read-only and photos outside any public web root. Store a stable high-entropy secret in your secret manager in real deployments. The mobile client receives only a short-lived bearer token. Its subject selects the enrolled file, never a caller-supplied photo or path. Production integrations should issue tokens only after login and read the authoritative decision on the server, bound to the authenticated account.

The service holds challenges and reference features in process memory for up to three minutes of session validity. Expired records are evicted on the next creation or access. For production use persistent transactional session storage with explicit expiry and deletion, fraud monitoring and restricted administrative access. Server restarts invalidate all sessions.

## What is verified

The service issues four randomized movements. It checks a continuous silent H.264 or HEVC recording against the enrolled embedding with a provisional cosine threshold of 0.45. MediaPipe measures tilt, smile and a blink sequence in the corresponding intervals. Old JPEG submissions fail. See VIDEO.md for the transport contract. Temporary uploads close after the request. Disable request body logging and use encrypted temporary storage. Independently evaluate spoofing, false matches and false rejections before deployment.

## Tests

Set PROFILE_TEST_IMAGE to a clear, smiling, upright test portrait and PROFILE_OTHER_IMAGE to a different person's portrait, with permission to use both. Run `python test_server.py`. Protocol-only tests isolate the decision path from inference. The model tests run the actual networks. No user photos are included.

## Model sources

The models directory contains OpenCV Zoo SFace (Apache 2.0) and YuNet (MIT) with their license files. Google's MediaPipe face landmarker is supplied for expression analysis. Review its current model terms before redistribution.

- https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface
- https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet
- https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task

## Licensing and deployment boundary

Humanly contributions use the Humanly Attribution License. Every verification interface must show the icon and “Provided by Humanly”. See LICENSE and PRIOR-MIT-LICENSE. The model files and dependencies retain their own terms. No hosted account, metering, Stripe configuration or hosted service is required. The hosted console and webhook worker are separate. This replaces the earlier snapshot protocol. Never rely solely on these movement checks for high-assurance identity verification.


### Video test fixture

Set PROFILE_TEST_VIDEO to a four-second silent H.264 MP4 made from the enrolled test portrait. For example, run the following from a private test directory.

```sh
ffmpeg -loop 1 -framerate 15 -i "$PROFILE_TEST_IMAGE" -t 4 -pix_fmt yuv420p -c:v libx264 -an static.mp4
export PROFILE_TEST_VIDEO="$PWD/static.mp4"
```

The decoder must reject this clip. The positive protocol test mocks only the final video verdict. Before launch, test genuine recordings on iOS and Android and calibrate thresholds across camera models and lighting conditions.

## Hand checks on the self-hosted server

Pass mode `hand` and the backend returned by `configureVerification` to the screen or modal. No profile photo is required. For local tracking, omit the backend. The development app uses a separate Hand pairing field. In production, use HTTPS and issue a short-lived bearer token from a trusted account service.

Rebuild the native app after updating the SDK. Both hand modes use the rear camera and display the tracked hand. Backend mode records one silent video from that camera as soon as the hand appears. Start with an open hand, then pinch the highlighted fingertip and hold it until the guide changes. The progress ring measures the hold. Losing tracking clears the overlay and sustained loss restarts the attempt. The server checks the recorded gestures independently. Local hand checks do not record or upload video.

1. POST /sessions with type `hand` and capabilities. Require two steps and `session.capabilities.videoRequired === true`. Each /next response identifies a different random finger. The targetFinger values 8, 12, 16 and 20 correspond to index, middle, ring and little finger.
2. POST each /evidence with the bound sessionId, challengeId, nonce, sequenceIndex, durationMs, completedAt and cumulative videoMs in milliseconds. The server rejects handSamples. An accepted marker only advances the challenge.
3. POST /complete under the session URL with the video as the raw binary body. Use video/mp4 or video/quicktime, one H.264 or HEVC video stream, no audio, up to 1080p, 25 seconds and 32 MiB. Target 720p. The final timestamp must be within 650 ms of the last marker.
4. Require SERVER_VERIFIED with the last bound evidence and `evidence.handVerified === true`. A rejection, timeout or recording failure requires a fresh attempt. Never fall back to local success.

This is a breaking change for clients that submitted distance measurements. Upgrade the app and server together. Commercial hosting code is excluded. The hand check verifies gestures in a submitted video. It does not authenticate the camera source or prove identity. Test genuine captures and replay attacks before publishing accuracy claims.
