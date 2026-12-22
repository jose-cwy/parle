# P4.5c founder iPhone inspection

This session uses only the isolated HTTPS origin. Production, Neon, and paid providers stay disconnected. Use synthetic sentences only.

Viewport emulation is not physical-device acceptance.

## Current isolated origin

Read `.cache/p45a-device/runtime.json` if the address may have changed.

- Phone URL on the current Wi-Fi: `https://192.168.68.57:3243`
- Local desktop URL: `https://127.0.0.1:3243`
- Certificate: `C:\Project\parle\.cache\p45a-device\p45a-device.cer`
- Thumbprint: `71D5BC4F61FBA7AFB0AC5EAEE819A94183B35661`

The Wi-Fi address changed from `192.168.68.58` to `192.168.68.57`, so the certificate was regenerated. Reinstall and trust the current `.cer` file even if an older Parlé test profile is already on the iPhone.

Next stays on `127.0.0.1:3240`. HTTPS listens on localhost and the current Wi-Fi address, port `3243`.

## Synthetic accounts

- Guest mode for Chat and consent
- `testuser_a@parle.test`
- `testuser_b@parle.test`
- `testuser_guest_empty@parle.test`
- Password: `TestPassword123!`

## iPhone Safari

1. Keep the iPhone on the same Wi-Fi as this PC.
2. Copy `p45a-device.cer` to the iPhone, install the profile, then enable full trust in Settings → General → About → Certificate Trust Settings.
3. Open `https://192.168.68.57:3243` in Safari.
4. Check landing, login, dashboard, Chat, guest consent, and bottom navigation at portrait phone size.
5. Confirm titles, Chat/Focus, Cross-Mode, and primary buttons are fully readable and comfortably tappable.

## What to send back

- Pass/fail for landing, dashboard, Chat, consent, and navigation
- Screenshots of any remaining cramped, clipped, or overflowing layout
- Confirmation that desktop Chrome/Edge on this PC still looks intact
