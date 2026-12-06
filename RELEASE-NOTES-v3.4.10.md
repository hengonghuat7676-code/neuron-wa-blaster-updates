# Neuron WA Blaster 3.4.10

## QR / connection compatibility

- Look up the current WhatsApp Web protocol version directly from WhatsApp Web through the existing Baileys live-version helper, instead of the repository version lookup that can fail or return a rejected version.
- Validate the lookup result and apply a 15-second deadline. Do not silently connect with an old bundled fallback if verification fails.
- Release the failed setup's connecting state and report a lookup error without deleting session files.
- Show connection failure reason/code and automatic retry status/countdown in the QR dialog rather than leaving "Generating secure QR code" indefinitely. Hide invalidated QR images after connection failure.

Baileys remains 7.0.0-rc.9. Sending/CTA payloads, delays, Warming engine, authentication/Signal-key persistence, account metadata backup and updater installation/replacement/restart code are unchanged. The only manager connection-code change is the approved protocol lookup and its failure handling.

Validation includes protocol-resolution success/failure cases, QR error UI, isolated live QR generation and the existing UI, Contacts, account metadata, Warming/CTA and packaged updater regressions. Tests use disposable profiles, never the user's current sessions.

QR generation does not certify phone login, long-running reconnect or delivery on every account. Verify after updating; this change does not remove account restrictions or guarantee against bans. Publishing does not replace the user's local EXE.
