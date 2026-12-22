# P4.5a isolated device access

This environment is for founder physical-device testing only. It uses the existing synthetic local database, local Chapters media, stubbed chat replies, and a short-lived local HTTPS certificate. It does not use Neon, production credentials, R2, or paid AI providers.

Playwright WebKit and viewport emulation are not physical-device evidence.

## Start

1. Confirm the isolated synthetic database is already running. The usual local origin is `http://127.0.0.1:3220`.
2. From `C:\Project\parle` run:

```powershell
node scripts/p45a-device-serve.js
```

3. Wait for a line that starts with `P45A_READY`.
4. Read the printed HTTPS URLs. The same values are written to `.cache/p45a-device/runtime.json`.

The Next process itself stays on `127.0.0.1:3240`. Only the HTTPS proxy listens on localhost and the machine’s current Wi-Fi/LAN address, port `3243`. Do not port-forward this service to the public internet.

## Connect a phone or tablet

1. Put the phone on the same private Wi-Fi or hotspot as this computer.
2. Copy `.cache/p45a-device/p45a-device.cer` to the device, or open the HTTPS URL and continue only after installing/trusting that certificate.
3. On iPhone: install the profile, then enable full trust in Settings → General → About → Certificate Trust Settings.
4. Open the LAN URL, for example `https://172.20.10.3:3243/chat`. Use the address printed at startup if the Wi-Fi address has changed. Restart the script after a network change so the certificate includes the new address.
5. If Windows Firewall asks, allow the Node process on private networks only.

Camera, microphone, and some Voice APIs require this HTTPS origin. Plain `http://` LAN addresses are not a secure browser context.

## Synthetic accounts

- `testuser_a@parle.test`
- `testuser_b@parle.test`
- `testuser_guest_empty@parle.test`
- Password for all three: `TestPassword123!`

Use guest mode for Chat/Voice smoke checks. Use the synthetic accounts for Settings, Chapters, Moments, and isolation checks. Do not enter real personal content.

## What this origin does

- Chat replies are stubbed (`stub-ok`). They are not model output.
- Isolated guest daily caps are skipped so a hardware checklist can finish. Crisis handling is unchanged.
- Server transcription stays off. Voice uses the browser if the browser provides it.
- Chapters recordings save to local isolated media storage.
- Crisis replies remain the frozen canned text with 1767.

## Shutdown

In the terminal that started the script, press Ctrl+C. Confirm port `3243` is no longer listening. The certificate files can stay in `.cache/p45a-device/` for the next session; they expire after 14 days.

## Unavailable on this Windows machine

- Desktop Safari is not installed here.
- No physical iPhone, Android phone, or Mac Safari session was attached during P4.5a.
