# Backend contract

## Profile mode in 0.3.0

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
import { RemoteChallengeProvider, VerificationFlow } from "finger-verify-ui";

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

Call `configureVerification` in the root layout. It returns a configuration value without changing other components. Pass its `backend` field to VerificationModal, VerificationScreen or useVerification. The source mode chooses where verification runs. The component mode chooses the check, for example face or hand. Keep the same configuration for an active attempt.

```tsx
import { configureVerification, VerificationModal } from "finger-verify-ui";

const config = useBackend
  ? configureVerification({
      mode: "backend",
      baseUrl: "https://verify.example.org/v1",
      getToken: async () => getShortLivedUserToken(),
      headers: { "X-Client": "ios", "X-Tenant": tenantId },
    })
  : configureVerification({ mode: "local" });

return <VerificationModal visible mode="face" backend={config.backend}
  onClose={close} onResult={handleResult} />;
```

Your app supplies useBackend, tenantId, getShortLivedUserToken, close and handleResult. A tenant header is a hint. Authenticate and authorize the tenant on the server. Never embed a server API key, signing secret or Stripe credential in an app.

For custom authorization, omit getToken and provide your own headers.

```ts
const config = configureVerification({
  mode: "backend",
  baseUrl: "https://verify.example.org",
  headers: async () => ({
    Authorization: "Session " + await readSessionCredential(),
    "X-Request-ID": newRequestId(),
  }),
});
```

The callback runs for every SDK request, including the video upload and cancellation. Errors propagate and prevent verification. Supply a stable account identity throughout an attempt. Custom authentication requires your own server integration. The bundled servers expect a bearer token. The example app's pairing and deletion calls are separate development endpoints.

### Exported configuration types

```ts
type VerificationHeaders =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

type ConfigureVerificationOptions =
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
| baseUrl | HTTPS origin with optional path prefix. The SDK appends /sessions. |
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
