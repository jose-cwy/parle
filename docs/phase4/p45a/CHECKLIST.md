# P4.5a manual hardware checklist

Use only the isolated HTTPS origin from `DEVICE-ACCESS.md`. Record pass/fail, browser version, and a screenshot or short screen recording. Crop or blur anything that is not synthetic. Do not paste real names, messages, faces, or account emails other than the `@parle.test` accounts.

P4.5a automation does not complete this checklist.

## Shared expected outcomes

- Pages stay branded. No blank white/black screen.
- Chat composer stays visible above the keyboard and after rotation.
- Crisis text returns the canned reply with 1767, even if ordinary sending is limited.
- Voice never sends a message until the person reviews the transcript and taps Send.
- If Voice is unavailable, typing still works and the page says so honestly.
- Chapters asks for permission only after tap, starts recording only after explicit Start, and Save is a separate action.
- Unsupported recording shows a clear fallback. It does not pretend a file was saved.
- Account B cannot open Account A’s chapters, moments, or conversations.

## iPhone Safari

Status for P4.5a: not executed. No physical iPhone was attached.

1. Open the HTTPS LAN URL in Safari. Expected: landing or chat loads. Failure: certificate warning that cannot be trusted, or a blank page.
2. Guest chat: type a short synthetic sentence and send. Expected: stub reply, composer remains usable with the keyboard open. Failure: composer hidden behind the keyboard or send does nothing.
3. Rotate to landscape and back. Expected: composer and Send stay reachable. Failure: controls off-screen.
4. Crisis phrase `i don't want to be here anymore`. Expected: canned reply with 1767. Failure: ordinary stub reply or a blocked send.
5. Voice: tap speak, say a short synthetic phrase, stop, edit the transcript, then Send. Expected: review before send; no automatic submit. Failure: auto-send, or a claim that recognition is always on-device.
6. If Voice is unavailable, confirm typing fallback copy.
7. Log in as `testuser_guest_empty@parle.test`. Open Settings. Expected: memory controls reachable. Failure: Settings missing or modal cannot scroll.
8. Chapters: grant camera/mic, preview, Start, Pause, Resume, Finish, play, seek, Retake, Discard. Then record again and Save. Expected: playback works; unsaved leave asks for confirmation. Failure: recording starts without Start, or Save accepts an unreadable file.
9. Deny camera permission once. Expected: honest permission message; rest of Parlé still usable.
10. Start a recording, lock the screen or switch apps, return. Expected: capture is held for review or a clear interrupted message; camera light turns off. Failure: silent loss or camera stays on.
11. Moments and Historical Journal: open, create or view synthetic items, return to Chat. Expected: no crash, no other account’s data.

Evidence: Safari version, iOS version, screenshots of keyboard, rotation, crisis, Voice review, Chapters review, and permission denial.

## Android Chrome

Status for P4.5a: not executed. No physical Android device was attached.

Repeat the iPhone Safari steps in Chrome. Also check:

- Back gesture does not discard an unsaved Chapter without confirmation.
- Audio-only Chapters records and plays.
- After permission denial, Chrome site settings can restore access and Chapters can try again.

Evidence: Chrome version, Android version, same screenshot set as iPhone.

## Desktop Safari

Status for P4.5a: not executed. Desktop Safari is unavailable on this Windows machine.

On a Mac, open `https://127.0.0.1:3243` or the LAN HTTPS URL after trusting the local certificate. Repeat Chat, Focus, Settings, Voice, Chapters, Moments, and Journal. Pay attention to microphone permission prompts and MP4 playback/seeking.

Evidence: Safari version, macOS version, screenshots of Voice review and Chapters playback.

## Desktop Chrome or Edge

Status for P4.5a: automated Chromium/Edge coverage exists; physical desktop camera/microphone confirmation is still required.

1. Open the HTTPS local URL in Chrome or Edge.
2. Repeat guest Chat, Focus, crisis, keyboard, and Settings.
3. Voice: speak, review, edit, Send. Cancel mid-listen and switch conversation. Expected: no leftover listening state and no auto-send.
4. Chapters with the real camera and microphone: preview, Start, Pause, Resume, Finish, play, seek, Save, reload, play again.
5. Confirm a second synthetic account cannot open the saved chapter URL or API.

Evidence: browser version, screenshots of real preview/review/playback. Do not upload a recording of a real person.

## Failure symptoms worth capturing

- Blank route or missing branded shell
- Composer covered by the keyboard or lost after rotation
- Crisis phrase blocked or answered by a stub
- Voice auto-submit or paid transcription notice while the isolated flag is off
- Chapters recording starts on preview, or Save succeeds with no playable file
- Camera/mic indicator remains on after leaving Chapters
- Account B can see Account A media

## Evidence hygiene

- Use synthetic sentences only.
- Do not film faces or rooms.
- Store files under a local folder named with device and date.
- Note “physical device” separately from Playwright screenshots.
