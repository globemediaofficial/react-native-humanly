# Security and privacy

This beta is intended for evaluation. Do not use a successful result as the sole basis for a high-risk decision. A manipulated client can supply prerecorded or generated media. The service does not attest capture hardware, certify presentation attack detection or prove legal identity. Local decisions are controlled by the device.

- Request informed permission before camera use or upload. Explain who processes the media, why, and how a person can request deletion. Provide an accessible alternative.
- Keep enrollment authoritative. A client-selected profile photo is for demonstration only. Verify sensitive account changes independently.
- Require HTTPS and short-lived user-scoped tokens. Keep PROFILE_SECRET outside the app. Enforce the session owner and verify the terminal result server-side. Never authorize based on a screenshot or a JavaScript callback alone.
- Restrict the API behind rate, body-size and concurrency limits. Do not log authorization headers, pairing codes, images, embeddings or video. The SDK can create temporary camera files and the backend can spool video to temporary storage. Secure that storage and test cleanup after interruption.
- The minimal example is an unauthenticated transport demonstration. Use it only on a private test network. It discards uploads and cannot grant access.

## Hosted requests

A publishable key is public. Your server must bind the signed attempt to an authenticated account and trusted photo. Verify [webhook signatures](sdk/BACKEND.md#decision-webhooks) before processing a decision or storing a live snapshot. Never put a server key or signed request in logs. Custom integrations own their authentication and independent video evaluation.
