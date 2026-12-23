<p align="center"><img src="branding/images/icon.png" width="104" alt="Humanly fingerprint and checkmark"></p>

# Humanly

| SDK mode | Use it for | What it checks |
|---|---|---|
| `hand` | Human verification | A person follows randomized finger-pinch prompts. This does not identify the person. |
| `face` | Profile photo identity matching | A live face matches the enrolled profile photo and passes movement challenges. This does not validate a legal identity. |

**Local mode is for testing only.** A modified app can forge a local result. Use backend verification for real decisions and enforce access on your server. Never unlock an account based solely on a client callback.

**Beta.** Humanly does not establish legal identity or certify camera provenance. No real-world false acceptance, false rejection or spoof-resistance rate has been established. See [security and testing](SECURITY.md).

## Try it on a phone

Use Node 22.22 or later in the Node 22 line, npm, a physical phone, and the native build tools for your platform. Expo Go lacks the custom camera modules.

```sh
git clone https://github.com/globemediaofficial/react-native-humanly.git
cd react-native-humanly/example
npm ci
npx expo run:ios --device
# Or, with an Android device connected
npx expo run:android --device
```

Start with **Local**. For a hand check, open your hand in the rear camera and pinch the highlighted finger. For a profile check, choose a consented reference photo and follow the animated prompts. For server testing, follow the [pairing guide](example/README.md).

## Configure once in the main layout

In Expo Router, create the configuration in `app/_layout.tsx` after sign-in. Get a short-lived, user-scoped client API key from your authenticated application server. Keep the permanent tenant key, signing secret and webhook secret on the server. Never bundle them in the app or an Expo public variable.

```tsx
import { configureVerification } from "react-native-humanly";

// Hosted profile matching
const config = configureVerification({ baseUrl: "default", apiKey });

// Or use your own server for hand or face verification
const selfHosted = configureVerification({
  baseUrl: "https://verify.example.org",
  apiKey,
  headers: { "X-App": "mobile" }, // optional
});
```

`default` selects `https://humanly.addrite.uk`. Check service availability before rollout. The hosted integration currently targets profile matching. Use the self-hosted server for hand verification. The client sends the key as a Bearer credential. For self-hosting, issue it with `issue_token(subject)` after authenticating the account. For hosted profiles, your server exchanges its tenant key at `POST /profiles/{subject}/token` and returns only the short-lived token as `apiKey`. Use the same subject and key throughout the attempt.

Pass the returned configuration through your app context. It does not mutate global state. Wait for a client key before rendering a backend check. Never fall back to local on authentication or network errors.

```tsx
<VerificationModal
  visible={open}
  mode="face"
  backend={config.backend}
  canClose={false}
  onClose={() => setOpen(false)}
  onResult={result => refreshAccountFromServer()}
/>
```

**Required flow** — set `canClose={false}` on VerificationModal or VerificationScreen. The close button stays hidden until success. A rejected attempt offers retry. Use Done after passing. Native modal back dismissal is blocked for required flows.

**User-initiated flow** — omit `canClose` or set it to true to let the user leave without passing. Closing is never proof of success. For custom content, use the second argument of `renderContent(controller, { canClose, close })` to render a guarded close control. Host navigation, unmounts and external links remain under your control. Guard route exits separately and provide recovery for users unable to finish.

See [signed success and failure webhooks](sdk/BACKEND.md#decision-webhooks).

## Choose an integration

- [React Native SDK](sdk/README.md) covers installation, permissions, local matching, the modal, theming and custom screens. The package name is `react-native-humanly`. Build it from this repository.
- [Expo example](example/) includes a standalone copy of the verification modules and native adapters. Do not install the SDK a second time in the example.
- [Self-hosted backend](backend/README.md) runs on Python 3.12 with FastAPI, OpenCV, PyAV and MediaPipe. It requires no paid account. The commercial hosting platform is separate.
- [API contract](sdk/BACKEND.md) covers typed configuration, authentication, custom headers, challenges, evidence and video upload.
- [Branding](docs/ATTRIBUTION.md) includes the mandatory component and [icon files](branding/). See [testing](docs/TESTING.md) for the release checklist.

## What each mode does

**Local** uses Apple Vision or CameraX and MediaPipe for hand tracking. Profile verification compares face embeddings on the device and requires the movement challenges. No verification media is uploaded by the local flow.

**Backend** issues two randomized pinches or four face movements. The SDK submits challenge markers and one silent recording. The server analyzes the recording and, for face checks, compares it with a trusted profile. A movement marker alone never grants approval. The example's development enrollment accepts a photo from the tester, so it cannot prove account ownership.

## Required attribution

<img src="sdk/humanly.png" width="24" alt=""> **Provided by Humanly**

Keep this icon and exact phrase visible on every verification screen, including modified, custom and rebranded interfaces. The supplied modal and screen reserve a footer for it. Headless integrations must include it in their own UI.

Humanly is source-available under the [Humanly Attribution License](LICENSE). Commercial use and modification are allowed subject to its conditions. Third-party licenses are preserved in the [notices](sdk/NOTICE.md).
