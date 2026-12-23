<p align="center"><img src="branding/images/icon.png" width="104" alt="Humanly fingerprint and checkmark"></p>

# Humanly

| SDK mode | Use it for | What it checks |
|---|---|---|
| `hand` | Human verification | A person follows randomized finger-pinch prompts. This does not identify the person. |
| `face` | Profile photo identity matching | A live face matches the trusted profile photo and passes movement challenges. This does not validate a legal identity. |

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

Start with **Local**. For a hand check, open your hand in the rear camera and pinch the highlighted finger. For a profile check, choose a consented reference photo and follow the animated prompts. For server testing, follow the [custom transport guide](example/README.md).

## Configure once in the main layout

In the Humanly dashboard, register a signed HTTPS webhook, create a **publishable app key** for each app and keep the separate **secret server key** on your application server. A public key identifies the app. Anyone can copy it, so it cannot authorize an account or choose a reference photo.

```tsx
// app/_layout.tsx
import { configureVerification } from "react-native-humanly";

export const config = configureVerification({
  backend: "hosted",
  apiKey: "pk_replace_with_your_app_key",
});
```

Pass `config.backend` through your app context. The SDK routes hosted requests to `https://humanly.addrite.uk`. Confirm the service is provisioned before use. For **both** checks, obtain a new signed request through an authenticated endpoint on your own server. Your server must derive the account from the login session.

```tsx
import { VerificationModal } from "react-native-humanly";

// appApi is your authenticated app client. The endpoint returns
// { verificationRequest: string } from your application server.
const mode = "face"; // or "hand"
<VerificationModal
  visible={open}
  mode={mode}
  backend={config.backend}
  verificationRequest={async () => {
    const data = await appApi.startVerification({ type: mode });
    return data.verificationRequest;
  }}
  canClose={false}
  onClose={() => setOpen(false)}
  onResult={() => refreshAccountFromServer()}
/>
```

Use the callback form so retries and tracking resets receive a fresh authorization. The SDK resolves it once per attempt. A single string works for one attempt only. Keep the same mode and account until the check closes. Show a pending state until your server confirms the webhook. An SDK result alone must never unlock an account.

### Custom backend

Choose `backend: "custom"` and implement `processVerification`. There is no default custom destination or fallback to Humanly. Your function receives the same request object used by the hosted sender on each protocol call, including the final video. It must return a Fetch `Response`.

```tsx
import { configureVerification, sendVerificationRequest } from "react-native-humanly";
import { fetch as expoFetch } from "expo/fetch";

const custom = configureVerification({
  backend: "custom",
  async processVerification(request) {
    const token = await getMyAppToken();
    return sendVerificationRequest("https://verify.example.org", {
      ...request,
      headers: { ...request.headers, Authorization: "Bearer " + token },
    }, expoFetch as unknown as typeof fetch);
  },
});
```

Implement getMyAppToken using your app's authentication. Pass `backend={custom.backend}` to the screen or modal. The [minimal example backend](https://github.com/globemediaofficial/react-native-humanly/tree/main/backend) demonstrates the wire format and always rejects completed uploads. It contains no biometric evaluator. Your server owns the decision, reference lookup and callbacks.

**Required flow** — set `canClose={false}` on VerificationModal or VerificationScreen. The close button stays hidden until success. A rejected attempt offers retry. Use Done after passing. Native modal back dismissal is blocked for required flows.

**User-initiated flow** — omit `canClose` or set it to true to let the user leave without passing. Closing is never proof of success. For custom content, use the second argument of `renderContent(controller, { canClose, close })` to render a guarded close control. Host navigation, unmounts and external links remain under your control. Guard route exits separately and provide recovery for users unable to finish.

See [signed success and failure webhooks](sdk/BACKEND.md#decision-webhooks).

## Choose an integration

- [React Native SDK](sdk/README.md) covers installation, permissions, local matching, the modal, theming and custom screens. The package name is `react-native-humanly`. Build it from this repository.
- [Expo example](example/) includes a standalone copy of the verification modules and native adapters. Do not install the SDK a second time in the example.
- [Minimal example backend](backend/README.md) demonstrates session requests and video transport. It performs no biometric verification. The managed backend is private.
- [API contract](sdk/BACKEND.md) covers typed configuration, authentication, custom headers, challenges, evidence and video upload.
- [Branding](docs/ATTRIBUTION.md) includes the mandatory component and [icon files](branding/). See [testing](docs/TESTING.md) for the release checklist.

## What each mode does

**Local** uses Apple Vision or CameraX and MediaPipe for hand tracking. Profile verification compares face embeddings on the device and requires the movement challenges. No verification media is uploaded by the local flow.

**Backend** issues two randomized pinches or four face movements. The SDK submits challenge markers and one silent recording. The server analyzes the recording and, for face checks, compares it with a trusted profile. A movement marker alone never grants approval. The public example demonstrates transport only and cannot approve a check.

## Required attribution

<img src="sdk/humanly.png" width="24" alt=""> **Provided by Humanly**

Keep this icon and exact phrase visible on every verification screen, including modified, custom and rebranded interfaces. The supplied modal and screen reserve a footer for it. Headless integrations must include it in their own UI.

Humanly is source-available under the [Humanly Attribution License](LICENSE). Commercial use and modification are allowed subject to its conditions. Third-party licenses are preserved in the [notices](sdk/NOTICE.md).
