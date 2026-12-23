# Humanly example

| SDK mode | Use it for | What it checks |
|---|---|---|
| `hand` | Human verification | A person follows randomized finger-pinch prompts. This does not identify the person. |
| `face` | Profile photo identity matching | A live face matches the enrolled profile photo and passes movement challenges. This does not validate a legal identity. |

**Local mode is for testing only.** A modified app can forge a local result. Use backend verification for real decisions and enforce access on your server. Never unlock an account based solely on a client callback.

See [layout configuration](../sdk/README.md#configure-once-in-the-main-layout) and [webhook callbacks](../sdk/BACKEND.md#decision-webhooks).

Use the [root quick start](../README.md). This Expo SDK 58 project includes the SDK source under src/verification and one local module under modules/hand. Native projects are generated during prebuild. Supply your own app identifiers and development signing team for distribution. Rebuild after native changes. For JavaScript-only changes, run `npx expo start --dev-client`.

## Pair with a development server

1. Follow the Python environment setup in [backend](../backend/README.md). In the backend directory run `uvicorn dev_server:server_app --host 0.0.0.0 --port 8787 --workers 1 --no-access-log` on an isolated trusted network. Limit firewall access to your test phone. Keep the printed eight-digit code private.
2. In the example directory set `EXPO_PUBLIC_HUMANLY_URL` in .env.local to the reachable server origin with port. Prefer HTTPS. Development HTTP is restricted to a 192.168.x.x address with explicit port and may be blocked by OS transport policies. It sends credentials and media unencrypted. Never use sensitive data over HTTP. Do not put a secret in an EXPO_PUBLIC variable.
3. Restart Metro with `npx expo start --dev-client --clear`. Choose Backend. Under Hand pairing enter the code and tap Pair hand, then Hand check. For a profile check use the photo pairing field and choose a reference image. Restarting the development server invalidates pairing and temporary profiles.
4. Return to Local for device-only checks. Backend switching and enrollment are development conveniences. Never deploy dev_server.py publicly.

The app reads the endpoint in src/app/_layout.tsx. Without the variable it uses a deliberately invalid backend origin. For production issue short-lived tokens on your own authenticated server and use the SDK's configureVerification function. Preserve the [attribution](../docs/ATTRIBUTION.md) on every screen.
