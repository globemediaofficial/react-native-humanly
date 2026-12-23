# Backend contract

## Profile mode in 0.4.0

Upgrade the client and server together. Both server editions use the same protocol. Get a short-lived bearer for your authenticated account. Use mode="face" and backend={{ baseUrl, headers }} with the supplied VerificationCamera. Keep credentials stable for the attempt. A custom fetch must accept Expo File bodies.

1. POST /sessions with type face, purpose profile and capabilities. Require total 4, faceMatching true and videoRequired true in the returned session capabilities (total is top-level).
2. Fetch each challenge from /sessions/{id}/next. The order of smile, blink, tilt_left and tilt_right is randomized. The SDK records one silent MP4 across all movements, starting on first single-face detection.
3. POST /sessions/{id}/evidence as JSON with the six ChallengeEvidence fields and videoMs, the cumulative time from recording start in milliseconds. Each step consumes its nonce. AWAITING_SERVER_VERIFICATION acknowledges metadata only. The response echoes the six original fields. No snapshots are accepted.
4. POST /sessions/{id}/complete with the recording as the entire binary request body. Use video/mp4 or video/quicktime, H.264 or HEVC, a single video track, no audio, at most 32 MiB and 60 seconds. Target 720p. Do not wrap it in JSON or multipart. Allow 90 seconds for upload and processing. A pass requires SERVER_VERIFIED with the bound last evidence, profileMatched true and livenessPassed true. Treat PROFILE_MISMATCH as a rejection.
5. Cancel interrupted attempts. Restart the recording with the new session. Never reuse a previous clip. Use TLS, disable request buffering and body logging at the edge, and apply rate and concurrency limits. Give users a clear recording notice and get consent before starting.

The service compares sampled faces against the enrolled embedding and checks ordered movements including eye closure and reopening. Client timing and video can be manipulated. This is not certified presentation attack detection or proof of camera provenance.

## Movement-only backend mode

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
| apiKey | Short-lived client token without a Bearer prefix. |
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

## Hand checks on the self-hosted server

Pass mode `hand` and the backend returned by `configureVerification` to the screen or modal. No profile photo is required. For local tracking, omit the backend. The development app uses a separate Hand pairing field. In production, use HTTPS and issue a short-lived bearer token from a trusted account service.

Rebuild the native app after updating the SDK. Both hand modes use the rear camera and display the tracked hand. Backend mode records one silent video from that camera as soon as the hand appears. Start with an open hand, then pinch the highlighted fingertip and hold it until the guide changes. The progress ring measures the hold. Losing tracking clears the overlay and sustained loss restarts the attempt. The server checks the recorded gestures independently. Local hand checks do not record or upload video.

1. POST /sessions with type `hand` and capabilities. Require two steps and `session.capabilities.videoRequired === true`. Each /next response identifies a different random finger. The targetFinger values 8, 12, 16 and 20 correspond to index, middle, ring and little finger.
2. POST each /evidence with the bound sessionId, challengeId, nonce, sequenceIndex, durationMs, completedAt and cumulative videoMs in milliseconds. The server rejects handSamples. An accepted marker only advances the challenge.
3. POST /complete under the session URL with the video as the raw binary body. Use video/mp4 or video/quicktime, one H.264 or HEVC video stream, no audio, up to 1080p, 25 seconds and 32 MiB. Target 720p. The final timestamp must be within 650 ms of the last marker.
4. Require SERVER_VERIFIED with the last bound evidence and `evidence.handVerified === true`. A rejection, timeout or recording failure requires a fresh attempt. Never fall back to local success.

This is a breaking change for clients that submitted distance measurements. Upgrade the app and server together. Commercial hosting code is excluded. The hand check verifies gestures in a submitted video. It does not authenticate the camera source or prove identity. Test genuine captures and replay attacks before publishing accuracy claims.

## Decision webhooks

Hosted profile checks deliver signed JSON by HTTPS POST to the URL registered under Webhook in the hosting dashboard. Use port 443. Save the signing secret when it is shown. Rotating it supersedes pending events. The self-hosted reference server has no outgoing webhook worker. For that deployment, consume terminal session status in your trusted service and queue callbacks there. Local checks emit no webhooks.

| Event | Status | Action |
|---|---|---|
| `session_succeeded` | `completed` | Confirm tenant, subject and session before granting access. |
| `session_rejected` | `failed` | Deny access and offer a fresh attempt. |
| `session_rejected` | `expired` | Treat TIMEOUT as unsuccessful. |

Explicit cancellation sends neither decision. A transport failure or missing notification is not approval. Mobile onResult and onError callbacks are for UI feedback.

```json
{"eventId":"<uuid>","type":"session_succeeded","tenantId":"<tenant>","sessionId":"<session>","subject":"alice","status":"completed","reason":null,"occurredAt":"2026-12-22T12:00:00Z"}
```

```json
{"eventId":"<uuid>","type":"session_rejected","tenantId":"<tenant>","sessionId":"<session>","subject":"alice","status":"failed","reason":"VIDEO_MISMATCH","occurredAt":"2026-12-22T12:00:00Z"}
```

1. Read the raw bytes before JSON parsing. Reject X-Webhook-Timestamp values more than 300 seconds from current Unix time.
2. Hex-decode the signing secret. Compute HMAC-SHA256 over the ASCII timestamp, a dot and the exact body bytes. Compare its hex digest to X-Webhook-Signature in constant time.
3. Parse the verified body. Match eventId to X-Webhook-Id and bind tenantId, subject and sessionId to the expected attempt. Never assume delivery order.
4. Deduplicate by eventId transactionally. Commit before returning 2xx and acknowledge known duplicates. Delivery retries start after 60 seconds and double up to eight total attempts. Reconcile exhausted deliveries in the dashboard.
