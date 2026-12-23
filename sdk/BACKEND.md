# Backend contract

## Profile mode in 0.5.0

Upgrade the client and server together. For hosted checks, first [authorize the attempt](#authorize-a-hosted-verification). The public self-hosted server uses its own bearer authentication. Use mode="face" and backend={{ baseUrl, headers }} with the supplied VerificationCamera. Keep credentials stable for the attempt. A custom fetch must accept Expo File bodies.

1. POST /sessions with type face, purpose profile and capabilities. Require total 4, faceMatching true and videoRequired true in the returned session capabilities (total is top-level).
2. Fetch each challenge from /sessions/{id}/next. The order of smile, blink, tilt_left and tilt_right is randomized. The SDK records one silent MP4 across all movements, starting on first single-face detection.
3. POST /sessions/{id}/evidence as JSON with the six ChallengeEvidence fields and videoMs, the cumulative time from recording start in milliseconds. Each step consumes its nonce. AWAITING_SERVER_VERIFICATION acknowledges metadata only. The response echoes the six original fields. No snapshots are accepted.
4. POST /sessions/{id}/complete with the recording as the entire binary request body. Use video/mp4 or video/quicktime, H.264 or HEVC, a single video track, no audio, at most 32 MiB and 60 seconds. Target 720p. Do not wrap it in JSON or multipart. Allow 90 seconds for upload and processing. A pass requires SERVER_VERIFIED with the bound last evidence, profileMatched true and livenessPassed true. Treat PROFILE_MISMATCH as a rejection.
5. Cancel interrupted attempts. Restart the recording with the new session. Never reuse a previous clip. Use TLS, disable request buffering and body logging at the edge, and apply rate and concurrency limits. Give users a clear recording notice and get consent before starting.

The service compares sampled faces against the trusted reference embedding and checks ordered movements including eye closure and reopening. Client timing and video can be manipulated. This is not certified presentation attack detection or proof of camera provenance.

## Movement-only mode for custom providers

Supply a provider when constructing the flow. Do not put a permanent secret in a client app.

```ts
import { RemoteChallengeProvider, VerificationFlow } from "react-native-humanly";

const provider = new RemoteChallengeProvider({
  baseUrl: "https://api.example.com/verification",
  headers: async () => ({ Authorization: "Bearer " + await getSessionToken() }),
  timeoutMs: 12000,
});
const flow = new VerificationFlow("face", provider);
```

Implement getSessionToken in your host. All paths below are relative to baseUrl. Return JSON with a successful HTTP status. The exported TypeScript types define each payload.

1. **POST /sessions** accepts `{ type, capabilities }` and returns `{ session: VerificationSession, total: number }`. Use a positive integer total, a URL-safe alphanumeric ID with optional underscores or hyphens, provider remote, status created, matching verificationType and future expiresAt.
2. **POST /sessions/{id}/next** accepts an empty object and returns a Challenge. Use a unique nonce, zero-based sequenceIndex, matching sessionId, ISO dates, positive requiredDuration and timeout in milliseconds. Choose a supported face type or pinch_index, pinch_middle, pinch_ring, pinch_little with matching parameters.targetFinger of 8, 12, 16 or 20.
3. **POST /sessions/{id}/evidence** accepts ChallengeEvidence with sessionId, challengeId, nonce, sequenceIndex, durationMs and completedAt. Return `{ status: "AWAITING_SERVER_VERIFICATION", sessionId, evidence }` echoing the accepted evidence, or a terminal rejection or expiry.
4. **POST /sessions/{id}/complete** accepts an empty object. Return `{ status: "SERVER_VERIFIED", sessionId, evidence }` with the last accepted evidence only after an independent server decision. Other terminal responses are `{ status: "REJECTED", sessionId, reason }` and `{ status: "EXPIRED", sessionId }`.
5. **GET /sessions/{id}** returns `{ status: SessionStatus }`. **POST /sessions/{id}/cancel** accepts an empty object and may return 204.

Remote mode never falls back to local success. On network or protocol errors, cancel and start a new attempt. For movement-only sessions the client sends timing metadata only. No images, embeddings or raw landmarks are sent. A server cannot establish liveness from timing claims alone. Bind sessions to authenticated users, enforce ordering, expiry and single-use nonces, and verify any trusted capture evidence through your own channel. A custom PlannedProvider can integrate an existing transport.


## Configure a custom server

## Configure once in the main layout

In the Humanly dashboard, register a signed HTTPS webhook, create a **publishable app key** for each app and keep the separate **secret server key** on your application server. A public key identifies the app. Anyone can copy it, so it cannot authorize an account or choose a reference photo.

```tsx
// app/_layout.tsx
import { configureVerification } from "react-native-humanly";

export const config = configureVerification({
  baseUrl: "default",
  apiKey: "pk_replace_with_your_app_key",
});
```

Pass `config.backend` through your app context. The SDK resolves `default` to `https://humanly.addrite.uk`. Confirm the service is provisioned before use. For **both** checks, obtain a new signed request through an authenticated endpoint on your own server. Your server must derive the account from the login session.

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

For the public self-hosted Python example, use `configureVerification({ mode: "backend", baseUrl: "https://verify.example.org", getToken: getShortLivedToken, headers: { "X-App": "mobile" } })` and omit verificationRequest. Custom backends can use `apiKey` to send X-Humanly-Key and optional headers. Hosted secrets, signing keys and profile photos never belong in the mobile configuration.

**Required flow** — set `canClose={false}` on VerificationModal or VerificationScreen. The close button stays hidden until success. A rejected attempt offers retry. Use Done after passing. Native modal back dismissal is blocked for required flows.

**User-initiated flow** — omit `canClose` or set it to true to let the user leave without passing. Closing is never proof of success. For custom content, use the second argument of `renderContent(controller, { canClose, close })` to render a guarded close control. Host navigation, unmounts and external links remain under your control. Guard route exits separately and provide recovery for users unable to finish.

### Advanced authentication

Existing self-hosted integrations can still pass `mode: "backend"` with a getToken function or custom authentication headers instead of apiKey. Never combine getToken and apiKey.

### Exported configuration types

```ts
type VerificationHeaders =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

type ConfigureVerificationOptions =
  | { baseUrl: string; apiKey: string; headers?: VerificationHeaders; mode?: "backend"; allowInsecureDevelopment?: boolean; fetch?: typeof fetch; timeoutMs?: number; getToken?: never }
  | { mode: "local" }
  | {
      mode: "backend";
      baseUrl: string;
      headers?: VerificationHeaders;
      getToken?: () => string | Promise<string>;
      fetch?: typeof fetch;
      timeoutMs?: number;
      allowInsecureDevelopment?: boolean;
    };

type VerificationConfiguration =
  | { mode: "local"; backend: undefined }
  | { mode: "backend"; backend: BackendOptions };
```

| Field | Behavior |
|---|---|
| apiKey | Publishable app key sent as X-Humanly-Key. Never pass a server key. |
| baseUrl | "default" or HTTPS origin with optional path prefix. The SDK appends /sessions. |
| headers | Static string map, synchronous factory or asynchronous factory. The resolved BackendOptions.headers is a callback. |
| getToken | Returns the raw, nonempty token. The SDK adds Bearer. Supplying Authorization as well raises an error regardless of capitalization. |
| fetch | Optional transport. Must support AbortSignal and binary Expo File uploads. |
| timeoutMs | JSON request timeout in milliseconds, default 12000. Video upload uses 90000. |
| allowInsecureDevelopment | Defaults off. Only in a development build, permits an HTTP origin on the 192.168.x.x LAN with an explicit port. Data is unencrypted. Never use on shared networks. |

The SDK owns Content-Type and Content-Length. Passing either through configureVerification raises an error when headers are resolved. Use canonical HTTP header names and string values.

### Profile API data types

These wire shapes extend the SDK's exported VerificationSession, Challenge and ChallengeEvidence types. Timestamps are ISO 8601 strings in UTC. Durations and offsets are integer milliseconds. IDs and nonces are opaque strings.

```ts
type StartRequest = { type: "face"; purpose: "profile"; capabilities: VerificationCapabilities };
type StartResponse = {
  total: 4;
  session: VerificationSession<"face"> & {
    status: "created"; provider: "remote";
    capabilities: VerificationCapabilities & { faceMatching: true; videoRequired: true };
  };
};
type NextResponse = Challenge<"smile" | "blink" | "tilt_left" | "tilt_right">;
type EvidenceRequest = ChallengeEvidence & { videoMs: number };
type EvidenceResponse = {
  status: "AWAITING_SERVER_VERIFICATION"; sessionId: string; evidence: ChallengeEvidence;
};
type CompleteResponse =
  | { status: "SERVER_VERIFIED"; sessionId: string; evidence: ChallengeEvidence;
      profileMatched: true; livenessPassed: true }
  | { status: "REJECTED"; sessionId: string; reason: string }
  | { status: "EXPIRED"; sessionId: string };
type StatusResponse = { status: SessionStatus };
```

The complete request is raw binary. Responses are JSON except successful cancellation (204). Authentication, ordering, expiry, size and media errors may instead return non-2xx HTTP status codes. The SDK fails closed on transport errors. Keep photos, videos, credentials and request bodies out of logs.

## Hand video protocol

Pass mode `hand` and the backend returned by `configureVerification` to the screen or modal. No profile photo is required. For local tracking, omit the backend. The development app uses a separate Hand pairing field. In production, use HTTPS and issue a short-lived bearer token from a trusted account service.

Rebuild the native app after updating the SDK. Both hand modes use the rear camera and display the tracked hand. Backend mode records one silent video from that camera as soon as the hand appears. Start with an open hand, then pinch the highlighted fingertip and hold it until the guide changes. The progress ring measures the hold. Losing tracking clears the overlay and sustained loss restarts the attempt. The server checks the recorded gestures independently. Local hand checks do not record or upload video.

1. POST /sessions with type `hand` and capabilities. Require two steps and `session.capabilities.videoRequired === true`. Each /next response identifies a different random finger. The targetFinger values 8, 12, 16 and 20 correspond to index, middle, ring and little finger.
2. POST each /evidence with the bound sessionId, challengeId, nonce, sequenceIndex, durationMs, completedAt and cumulative videoMs in milliseconds. The server rejects handSamples. An accepted marker only advances the challenge.
3. POST /complete under the session URL with the video as the raw binary body. Use video/mp4 or video/quicktime, one H.264 or HEVC video stream, no audio, up to 1080p, 25 seconds and 32 MiB. Target 720p. The final timestamp must be within 650 ms of the last marker.
4. Require SERVER_VERIFIED with the last bound evidence and `evidence.handVerified === true`. A rejection, timeout or recording failure requires a fresh attempt. Never fall back to local success.

This is a breaking change for clients that submitted distance measurements. Upgrade the app and server together. Commercial hosting code is excluded. The hand check verifies gestures in a submitted video. It does not authenticate the camera source or prove identity. Test genuine captures and replay attacks before publishing accuracy claims.

## Authorize a hosted verification

This contract covers the private hosted service for SDK 0.5.0. The public Python reference backend retains its own development enrollment and bearer-token workflow.

1. Obtain consent. Authenticate the user on **your** server. Use an opaque externalId, not a name, email or phone number. Apply your own rate limits and eligibility rules.
2. From your server, POST JSON to `https://humanly.addrite.uk/verification-requests`. Use `Authorization: Bearer sk_…` and `X-Humanly-Key: pk_…` from the same tenant. Request one of the following.

```json
{"externalId":"account_42","type":"hand"}
```

```json
{"externalId":"account_42","type":"face","referenceImage":"<base64 JPEG or PNG from your trusted account record>"}
```

The external ID accepts 1–100 ASCII letters, digits, underscores or hyphens. Use raw base64 without a data URL prefix, at most 4,000,000 characters and 16 megapixels. Supply exactly one clear face. Hand checks must omit the photo. Do not proxy a user-supplied ID or arbitrary replacement photo.

3. On HTTP 201 save the verificationId against the authenticated account, expected type and app ID. Return only the opaque verificationRequest to the SDK. Keep it in memory. The start deadline is 180 seconds.

```json
{"verificationId":"<id>","verificationRequest":"<opaque signed request>","startWithinSeconds":180}
```

4. The SDK sends X-Humanly-Key and the request as a Bearer credential on the session routes. Each authorization starts one session. A different app, type, session ID or reused start is rejected. New attempts consume quota when the session starts. Supersede older attempts on your server so a late callback cannot overwrite a newer decision. An unused request, invalid reference, authorization error or local camera failure before session creation has no terminal webhook.

## Decision webhooks

Register the destination in the tenant dashboard under Webhook. Use a public HTTPS URL on port 443. Route multiple apps using the signed appId. Save the hex signing secret once. Rotating the destination supersedes pending events and invalidates active requests. Self-hosted reference and local-only checks do not emit these hosted events.

A successful profile match returns a JPEG crop from an identity-matched frame of the live video. The reference photo is never returned. Hand results and failures always have a null snapshot.

```json
{
  "eventId":"<uuid>", "event":"verification.succeeded",
  "verificationId":"<id>", "tenantId":"<uuid>", "appId":"<uuid>",
  "externalId":"account_42", "type":"face", "success":true,
  "reason":null, "occurredAt":"2026-12-22T12:00:00Z",
  "snapshot":{"mimeType":"image/jpeg","base64":"<JPEG bytes encoded as base64>"}
}
```

```json
{
  "eventId":"<uuid>", "event":"verification.failed",
  "verificationId":"<id>", "tenantId":"<uuid>", "appId":"<uuid>",
  "externalId":"account_42", "type":"hand", "success":false,
  "reason":"HAND_GESTURE_MISSED", "occurredAt":"2026-12-22T12:00:00Z",
  "snapshot":null
}
```

Failure codes include PROFILE_MISMATCH, BLINK_MISSED, NO_CLEAR_SNAPSHOT, HAND_GESTURE_MISSED, VIDEO_DECODE, CANCELLED and TIMEOUT. Explicit cancellation of a started attempt counts as unsuccessful. Treat unknown reasons as failure. Require a JPEG snapshot on successful face events. Never infer success from silence.

### Verify before processing

1. Preserve the exact HTTP body bytes. Reject an X-Webhook-Timestamp outside a five-minute window. Compute HMAC-SHA256 with the hex-decoded webhook secret over the ASCII timestamp, a literal dot and the original body bytes. Compare the hex digest with X-Webhook-Signature in constant time before parsing JSON.
2. Match X-Webhook-Id to eventId. Check tenantId, appId, verificationId, type and externalId against the pending request. Validate the event and success fields together. Ignore stale attempts and durably deduplicate eventId.
3. Validate decoded JPEG size and format. Save the decision and any authorized image on your server before returning 2xx. Acknowledge known duplicates. Avoid logging webhook bodies, including at reverse proxies and error reporting services.
4. Delivery retries begin after 60 seconds and double up to eight total attempts. Monitor the dashboard for exhausted deliveries. A missing snapshot after a restart requires a new attempt. Events can arrive out of order.

### Storage boundary

Your app owns profile data, consent, long-term decisions and image retention. Hosted Humanly processes reference images in memory and silent videos in temporary storage. The encrypted reference embedding is removed after completion or cancellation and otherwise expires after ten minutes. Encrypted successful JPEGs remain in a shared RAM-backed queue until delivery, final failure or four hours. The worker sweeps expired items. A restart can lose pending media. The service keeps opaque session and delivery metadata for about 24 hours with the worker running. Tenant configuration, billing and aggregate usage persist. No hosted end-user enrollment or permanent biometric gallery is required.
