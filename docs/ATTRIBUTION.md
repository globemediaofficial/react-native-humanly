# Provided by Humanly

Every user-facing verification screen must show the [Humanly icon](../sdk/humanly.png) and **Provided by Humanly** together, in both local and backend modes. This includes custom interfaces, forks, translated apps, embedded flows and modified UI. Preserve the English attribution and its legibility. The [license](../LICENSE) governs use.

## Built-in UI

The home screen, VerificationScreen and VerificationModal place the attribution outside scrollable content. It remains on screen through selection, permission guidance, recording, processing, success, errors and retry. Host logos and brand titles can change. There is no hide-attribution option. The renderContent callback replaces the body and keeps the footer. System permission dialogs and photo pickers are controlled by the OS.

## Custom UI

Import `HumanlyAttribution` from `react-native-humanly`. Render `<HumanlyAttribution />` as the last child of a safe-area container, after a flexible content region. Keep the footer outside scroll views, camera masks and keyboard overlays. Include it in each app-owned modal. A direct hook, fork or API client must supply its own attribution. The server cannot inspect third-party pixels.

Keep processor disclosures distinct. Say whether processing happens on the phone or identify the server operator. Attribution does not imply that Humanly receives recordings.
