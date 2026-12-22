# P4.5c.1 founder iPhone retest

This session uses only the isolated HTTPS origin. Production, Neon, and paid providers stay disconnected. Use synthetic sentences only.

Viewport emulation is not physical-device acceptance.

## Current isolated origin

Read `.cache/p45a-device/runtime.json` if the address may have changed.

- Phone URL on the current Wi-Fi: `https://192.168.68.57:3243`
- Local desktop URL: `https://127.0.0.1:3243`
- Certificate: `C:\Project\parle\.cache\p45a-device\p45a-device.cer`
- Thumbprint: `71D5BC4F61FBA7AFB0AC5EAEE819A94183B35661`

## Secure-context check

HTTPS returned 200 on localhost and the current Wi-Fi address. A browser that accepts the test certificate reports `isSecureContext: true`.

Your earlier iPhone screenshots still showed **Not Secure**. That means Safari has not fully trusted the test certificate. Until the address bar no longer says Not Secure, do not treat the phone session as a confirmed secure context.

1. Keep the iPhone on the same Wi-Fi as this PC.
2. Install `p45a-device.cer`, then enable full trust in Settings → General → About → Certificate Trust Settings.
3. Open `https://192.168.68.57:3243` in Safari.
4. Confirm the page loads and the address bar does **not** say Not Secure.

## What to inspect

Sign in with `testuser_a@parle.test` / `TestPassword123!`.

1. Open New Chat. The greeting, Parlé illustration, and hint should sit centred in the space above the composer, with balanced side margins and no page scrollbar.
2. Send a short synthetic message. The full header should stay visible: sidebar, title, explore, options, and Chat/Focus.
3. Open Response preferences. Every label should be fully readable, wrap cleanly, and stay tappable. The header should remain visible.
4. Confirm desktop Chat on this PC is unchanged.

## What to send back

- Whether Safari still shows Not Secure
- Pass/fail for New Chat centring, existing Chat header, and response-preference options
- Screenshots of any remaining clipped, overlapping, or off-centre layout
