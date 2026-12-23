# Validation and release checklist

Run the SDK tests from sdk with `npm install`, then `npm test` and `npm pack`. Confirm the tarball contains humanly.png, the compiled attribution component, native module files, licenses and model assets.

In example, run `npm ci`, `npx tsc --noEmit`, `npx eslint src` and `node --experimental-transform-types --test src/verification/core/verification.test.mjs tests/pinch.test.mjs`. The example contains source copies. Keep matching paths in sync with sdk/src, sdk/ios and sdk/android before publishing.

In backend, follow the [fixture instructions](../backend/README.md), set the three PROFILE_TEST variables and run `python -m unittest discover`. Check model integrity with `shasum -a 256 -c SHA256SUMS`. Legacy distance tests check the historical evaluator. The HTTP server requires video.

## Physical devices

- Test iOS and Android with permission granted and denied, a narrow screen, large text, the home indicator and Android navigation bars. Verify the icon and exact attribution through every state, including custom content, alerts owned by the app, retry and completion.
- Check local mode offline. Verify rear hand landmarks follow each fingertip. Empty frames must never earn progress. Leaving the frame must reset the attempt after the grace period.
- Check mirrored and unmirrored face previews, successive tilts, blink and smile. Test a different person's profile, multiple faces and interrupted recording.
- In backend mode verify a real two-pinch recording and a genuine profile video. Reject missing video, static imagery, invalid tokens, reused nonces and interrupted uploads. Confirm no audio and inspect cleanup of temporary files.
- Before making performance claims, measure genuine, impostor and presentation-attack trials separately on consented, held-out participants. Report trial counts, device and lighting mix, confidence intervals, failure-to-acquire rates and thresholds. Unit tests, synthetic landmarks and mocked verdicts are not biometric accuracy measurements.
