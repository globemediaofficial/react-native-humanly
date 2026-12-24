# react-native-humanly

| SDK mode | Use it for | What it checks |
|---|---|---|
| `hand` | Human verification | A person follows randomized finger-pinch prompts. This does not identify the person. |
| `face` | Profile photo identity matching | A live face matches the trusted profile photo and passes movement challenges. This does not validate a legal identity. |

**Local mode is for testing only.** A modified app can forge a local result. Use backend verification for real decisions and enforce access on your server. Never unlock an account based solely on a client callback.

Every verification screen must show the Humanly icon with **Provided by Humanly**, including modified UI in local and backend mode. The built-in footer is fixed. Custom screens must render HumanlyAttribution or an equivalent badge. See LICENSE.

Drop-in profile photo comparison and hand movement checks for Expo on iOS and Android. Includes an animated guide, camera preview, tracking overlays, progress, retries, and separate local and backend results. No account or backend is needed for local mode.

## Install in an Expo app

From the repository root, run `cd sdk`, `npm install` and `npm pack`. Use the resulting archive path in the host app.

The reference app uses Expo SDK 58, React 19, React Native 0.88, VisionCamera 5.2 and face-detector 2.1. Install the archive and peer libraries from your app directory.

```sh
npx expo install expo-asset expo-file-system expo-image-picker expo-image-manipulator react-native-safe-area-context react-native-vision-camera@^5.2.5 react-native-vision-camera-face-detector@^2.1.0 react-native-nitro-modules@^0.37.2 react-native-nitro-image@^0.15.2
npm install ./react-native-humanly-0.6.1.tgz
```

Add the model extension to metro.config.js, merging with any existing settings. Restart Metro with a clean cache after installing. The model adds about 39 MB to the app.

```js
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push("onnx");
module.exports = config;
```

Merge camera permissions into the Expo configuration and rebuild a development client. Expo Go cannot load the native modules. For projects with existing native folders, also update the native permissions if your build does not generate them from app config.

```json
{
  "expo": {
    "plugins": ["react-native-humanly"],
    "ios": { "infoPlist": { "NSCameraUsageDescription": "Compare your live face to a profile photo or check hand gestures.", "NSPhotoLibraryUsageDescription": "Choose a profile photo for local comparison." } },
    "android": { "permissions": ["android.permission.CAMERA"] }
  }
}
```

Run `npx expo run:ios` or `npx expo run:android` with a physical device. The package includes FingerHand, Apple Vision, and the Android CameraX/MediaPipe adapter and model. Do not register a second local FingerHand module. The original example app uses the source directly and already has that module. Do not install the archive on top of it.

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

See [decision webhooks](BACKEND.md#decision-webhooks).

## Profile comparison

Face mode now requires both challenge completion and a genuine photo comparison. Supply profilePhotoUri as a local file URI from your trusted profile store. If omitted, the default local sheet lets the user pick a reference. A freely chosen photo only establishes similarity to the selected image. Bind the image to the account externally when account ownership matters. For a custom hook provide profilePhotoUri yourself.

Local mode uses a bundled SFace network and checks live captures on the first and last movement. The profile image must contain one clear face. Local comparison sends no photos to a server. App-created temporary camera files are removed after processing. Your host owns any reference photo it supplies. The picker may create its own cached files.

Backend mode ignores any local reference and uses the reference supplied by the app server. It uploads one silent video over HTTPS after all four challenges. Update the server alongside this SDK. The privacy notice appears before the user continues. Mode "liveness" retains movement-only checks and does not compare identity. Backend hand mode requires a silent video. Local hand mode uses on-device tracking.

## Local sheet for testing only

```tsx
import { useState } from "react";
import { Button } from "react-native";
import { VerificationModal } from "react-native-humanly";

export function CheckButton() {
  const [open, setOpen] = useState(false);
  return <>
    <Button title="Start check" onPress={() => setOpen(true)} />
    <VerificationModal
      visible={open}
      mode="face"
      onClose={() => setOpen(false)}
      onResult={result => {
        if (result.status === "LOCAL_CHALLENGE_PASSED") {
          // Record local completion in your app.
        }
      }}
    />
  </>;
}
```

Change mode to `hand` for finger pinches. The default is a native formSheet on iOS and a rounded bottom sheet on Android. Use `presentation="fullScreen"` or `"pageSheet"` to change it. The host owns visibility. The Done button, close control and Android Back request closure. Unmounting cancels unfinished work.

## Branding and backend

```tsx
<VerificationModal
  visible={open}
  mode="face"
  presentation="formSheet"
  animationType="slide"
  brand="Northwind"
  title="A quick movement check"
  startLabel="Use my camera"
  theme={{ background: "#10142A", surface: "#212A47", accent: "#95E5FF", radius: 22 }}
  backend={config.backend}
  verificationRequest={getFreshFaceRequest}
  canClose={false}
  onClose={() => setOpen(false)}
  onResult={result => {
    if (result.status === "SERVER_VERIFIED") refreshAccountFromServer();
  }}
  onError={message => showError(message)}
/>
```

Implement getFreshFaceRequest on top of your authenticated app client. Provide your own error and account helpers. Never embed a server secret. Profile checks send one video and timing metadata. Backend hand checks send one silent video and timing metadata. Movement-only face checks send timing metadata. See [backend contract](BACKEND.md) for endpoints. Hand and movement-only modes also accept a PlannedProvider through the provider prop. Configure exactly one source and keep it fixed until the check closes. Backend errors never grant a local pass.

A local face pass confirms a local similarity and movement check. It does not establish identity or provide spoof resistance. A backend must enforce authorization independently. Client timings alone cannot establish liveness. Treat REJECTED and EXPIRED as unsuccessful even though the attempt has finished. This package does not include a hosted verification service.

## Custom UI

- Place VerificationScreen directly in your navigator with mode, onClose and the same result and provider props. Mount it inside a SafeAreaProvider. No Expo Router dependency.
- Customize logo, brand, title, description, startLabel, showLandmarks, animationType or theme. Theme tokens are background, surface, text, secondary, accent, onAccent and radius. Check contrast when changing colors.
- Pass renderGuide to replace the animated figure or renderContent to replace the modal body while retaining the attribution footer. The latter receives the controller and owns the start, cancel, result and close controls.
- Use useVerification plus VerificationCamera to design a fully custom screen. The controller exposes phase, challenge, total, progress, hint, present, result, detection, points, active, start and cancel. For a custom camera use onObservation for face preview samples or onPose(event, width, height) for native hand events. The supplied adapter handles iOS preview pixels and Android normalized points. Use VerificationFlow and LiveTracker for lower-level access.
- MovementGuide accepts movement, size, accent, openHand and reduceMotion. It respects the system reduced-motion setting. The illustration is independent of the camera and never contributes verification evidence. The open_mouth and look_down illustrations are available for previews but are not requested by the current provider capabilities.

```tsx
import { Button, Text, View } from "react-native";
import { HumanlyAttribution, MovementGuide, VerificationCamera, useVerification } from "react-native-humanly";

export function MyCheck() {
  const check = useVerification({ mode: "face", profilePhotoUri: "file:///path/to/profile.jpg" });
  if (!check.active) {
    return <View>
      <Text>{check.result?.status ?? check.hint}</Text>
      {check.phase !== "starting" && <Button title="Start" onPress={check.start} />}
      <HumanlyAttribution />
    </View>;
  }
  return <View style={{ flex: 1 }}>
    <VerificationCamera controller={check} mode="face" />
    {check.challenge && <MovementGuide movement={check.challenge.type} />}
    <Text>{check.hint}</Text>
    <Button title="Cancel" onPress={check.cancel} />
    <HumanlyAttribution />
  </View>;
}
```

Use the supplied VerificationCamera for backend hand checks and profile mode so that its recording or photo output is connected. The default grace period is 500 ms for faces and 350 ms for hands. Short gaps pause observed time. Sustained loss, multiple faces after acquisition, or a changed face ID cancel the attempt and restart at step one. Use onTrackingLost to explain resets in your host. Camera and network errors offer a retry. Development builds emit FaceVerify diagnostics with angles. Production builds omit those logs.

## Release checklist

From the source directory install dependencies, run npm test and npm pack, then install the resulting archive in a clean Expo app. Verify camera permission denial, rotations, backgrounding, both hand and face checks, screen-reader labels, reduced motion, lost tracking, rejection and network failure on physical iOS and Android devices. Review NOTICE.md, model redistribution terms, npm name availability, and native package metadata before publishing. No registry upload is required for local use.

## Face camera orientation

The default front camera uses the package's iOS mirrored yaw and roll convention and Android's unmirrored analysis angles. The preview is a separate output. Set facing to front or back, and mirrorMode to auto, on or off. The camera and detector receive the same preview setting. Guide direction follows the preview while labels refer to the participant's own left and right. The package converts landmark coordinates once. For custom detectors use mirrored to specify reflected detector angles and mirrorRoll only if the supplied roll convention differs from yaw. These settings leave hand tracking unchanged.

### Reproducible iOS runtime installation

Add `"react-native-humanly"` to the Expo plugins array, keeping your existing entries. Run `npx expo prebuild --platform ios --no-install` and then `pod install` from the ios folder. The plugin prepares Microsoft's 1.24.3 NuGet XCFramework in the app's .expo directory and injects a local pod path during prebuild. That cache survives regenerating the ios directory. If the cache is removed, run prebuild again before using CocoaPods. The first run downloads approximately 119 MB and checks a pinned SHA-256 digest. For an offline build set ONNX_NUGET_ARCHIVE to the absolute path of the original Microsoft.ML.OnnxRuntime 1.24.3 nupkg. The working example uses the equivalent source plugin under plugins/profile-runtime.

## Application configuration

Use `configureVerification({mode: "local"})` for device-only testing. For hosted checks, use the public app key and a fresh signed request as shown above. Pass the returned backend field to your screen, modal or hook. See [configuration types, headers and examples](BACKEND.md#configure-a-custom-server).
