# P4.5b founder physical-device session

This session uses only the isolated HTTPS origin. It does not use production, Neon, R2, or paid Parlé providers. Use synthetic sentences only. Do not film faces or rooms.

Playwright and viewport emulation are not physical-device evidence.

## Current isolated origin

Read `.cache/p45a-device/runtime.json` if the address may have changed.

- Local desktop URL: `https://127.0.0.1:3243/chat`
- Phone/tablet URL on the current private network: `https://172.20.10.3:3243/chat`
- Certificate: `.cache/p45a-device/p45a-device.cer`
- Thumbprint: `030D294AD41128224FF93CA6FCEFA3046651AD58`

Next stays on `127.0.0.1:3240`. HTTPS listens only on localhost and the current Wi-Fi address, port `3243`. Do not port-forward this service.

## Synthetic accounts

- Guest mode for Chat smoke checks
- `testuser_guest_empty@parle.test`
- `testuser_a@parle.test`
- `testuser_b@parle.test`
- Password: `TestPassword123!`

## Desktop Chrome or Edge on this Windows PC

1. Open Chrome or Edge.
2. Go to `https://127.0.0.1:3243/chat`.
3. If the browser warns about the certificate, continue only after confirming the address is `127.0.0.1:3243`. For a trusted padlock, import `.cache/p45a-device/p45a-device.cer` into the Windows Trusted Root store for the current user, then restart the browser.
4. Confirm the page is branded and Chat loads.

## iPhone Safari

1. Keep the iPhone on the same private Wi-Fi or hotspot as this PC.
2. AirDrop or otherwise copy `p45a-device.cer` to the iPhone, install the profile, then enable full trust in Settings → General → About → Certificate Trust Settings.
3. Open `https://172.20.10.3:3243/chat` in Safari.
4. Confirm there is no remaining certificate warning and the page loads.

## Android Chrome

1. Keep the phone on the same private Wi-Fi or hotspot as this PC.
2. Install/trust `p45a-device.cer` as a user CA if Chrome requires it.
3. Open `https://172.20.10.3:3243/chat` in Chrome.

## Desktop Safari

Requires a Mac. This Windows PC cannot run Safari.

## What to send back after each device

- Device model
- OS version
- Browser version
- Pass/fail for each checklist item attempted
- Exact failure symptoms
- Screenshots with synthetic content only

Voice uses the browser speech API only after explicit founder approval, because recognition may involve external processing. Server transcription stays off.

## After testing

Remove the temporary certificate/profile from each test device, then the isolated HTTPS service will be shut down.
