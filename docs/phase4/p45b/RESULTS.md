# P4.5b physical-device results

Record only genuine physical-device outcomes. Emulation does not count.

## Desktop Chrome

- Status: partially executed on this Windows PC
- Device: ASUS Zenbook 15 UM3504DA
- OS: Windows 10.0.26200
- Browser: Google Chrome 158.0.8127.109
- Origin: `https://127.0.0.1:3243`
- Results:
  - Secure context: pass
  - Guest Chat stub send: pass
  - Crisis 1767: pass
  - Voice control available and listening UI opened: pass
  - Spoken transcript review/send: not executed; no spoken phrase was captured
  - Chapters camera preview without recording: pass
  - Start, pause, resume, finish, review: pass
  - Review playback before CSP fix: fail, `Media load rejected by URL safety check`
  - Review playback after CSP fix: pass, 720×720, duration 2.52s, play advanced
  - Save and saved playback: pass
  - Audio-only preview, record, review play, save: pass

## Desktop Edge

- Status: partially executed on this Windows PC
- Device: ASUS Zenbook 15 UM3504DA
- OS: Windows 10.0.26200
- Browser: Microsoft Edge 159.0.4402.72
- Results:
  - Chapters video review and saved playback after CSP fix: pass
  - Audio-only preview, record, review, save: pass
  - Full Chat/Voice/keyboard checklist: not fully executed in Edge

## iPhone Safari

- Status: founder selected this device; checklist not yet executed
- Device model, iOS, and Safari version: not yet recorded

## Android Chrome

- Status: not selected for this session

## Desktop Safari

- Status: not selected; unavailable on this Windows PC
