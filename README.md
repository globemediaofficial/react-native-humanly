<p align="center"><img src="branding/images/icon.png" width="104" alt="Humanly fingerprint and checkmark"></p>

# Humanly

Camera-based hand challenges and live face-to-photo comparison for Expo on iOS and Android. Run checks on the device or send a silent video to your own server for an independent decision.

**Beta.** Humanly does not establish legal identity or certify camera provenance. No real-world false acceptance, false rejection or spoof-resistance rate has been established. See [security and testing](SECURITY.md).

## Try it on a phone

Use Node 22.22 or later in the Node 22 line, npm, a physical phone, and the native build tools for your platform. Expo Go lacks the custom camera modules.

```sh
git clone https://github.com/globemediaofficial/Humanly.git
cd Humanly/example
npm ci
npx expo run:ios --device
# Or, with an Android device connected
npx expo run:android --device
```

Start with **Local**. For a hand check, open your hand in the rear camera and pinch the highlighted finger. For a profile check, choose a consented reference photo and follow the animated prompts. For server testing, follow the [pairing guide](example/README.md).

## Choose an integration

- [React Native SDK](sdk/README.md) covers installation, permissions, local matching, the modal, theming and custom screens. The package name is `finger-verify-ui`. Build it from this repository.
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
