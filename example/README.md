# Humanly Expo example

Follow the [device quick start](../README.md#try-it-on-a-phone). This example includes native adapters and a copy of the SDK. Do not install a second copy. Use a development build, not Expo Go.

Local mode is for testing only. To exercise the custom transport, start the [minimal example backend](../backend/README.md), expose it over HTTPS on a private test network and set `EXPO_PUBLIC_HUMANLY_URL` in .env.local to that HTTPS origin. Restart Metro. Choose **Custom example**. The example discards uploaded video and always rejects a completed check.

The root layout implements `processVerification` with Expo fetch to support native File bodies. To use hosted checks, replace the configuration with [the hosted example](../sdk/README.md#configure-once-in-the-main-layout) and supply a fresh signed verificationRequest for each attempt through your authenticated application server. Never put a server secret in an Expo public variable.
