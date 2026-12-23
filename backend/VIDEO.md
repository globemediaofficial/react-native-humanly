# Backend contract

## Profile mode in 0.3.0

Upgrade the client and server together. Both server editions use the same protocol. Get a short-lived bearer for your authenticated account. Use mode="face" and backend={{ baseUrl, headers }} with the supplied VerificationCamera. Keep credentials stable for the attempt. A custom fetch must accept Expo File bodies.

1. POST /sessions with type face, purpose profile and capabilities. Require total 4, faceMatching true and videoRequired true in the returned session capabilities (total is top-level).
2. Fetch each challenge from /sessions/{id}/next. The order of smile, blink, tilt_left and tilt_right is randomized. The SDK records one silent MP4 across all movements, starting on first single-face detection.
3. POST /sessions/{id}/evidence as JSON with the six ChallengeEvidence fields and videoMs, the cumulative time from recording start in milliseconds. Each step consumes its nonce. AWAITING_SERVER_VERIFICATION acknowledges metadata only. The response echoes the six original fields. No snapshots are accepted.
4. POST /sessions/{id}/complete with the recording as the entire binary request body. Use video/mp4 or video/quicktime, H.264 or HEVC, a single video track, no audio, at most 32 MiB and 60 seconds. Target 720p. Do not wrap it in JSON or multipart. Allow 90 seconds for upload and processing. A pass requires SERVER_VERIFIED with the bound last evidence, profileMatched true and livenessPassed true. Treat PROFILE_MISMATCH as a rejection.
5. Cancel interrupted attempts. Restart the recording with the new session. Never reuse a previous clip. Use TLS, disable request buffering and body logging at the edge, and apply rate and concurrency limits. Give users a clear recording notice and get consent before starting.

The service compares sampled faces against the enrolled embedding and checks ordered movements including eye closure and reopening. Client timing and video can be manipulated. This is not certified presentation attack detection or proof of camera provenance.

