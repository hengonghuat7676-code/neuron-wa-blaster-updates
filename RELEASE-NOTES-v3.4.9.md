# Neuron WA Blaster 3.4.9

## Warming Start validation

- Remove saved Warming selections that no longer correspond to actual accounts, including leftover test IDs such as qa-account; deduplicate selections without losing valid account progress.
- Reconcile at licensed account loading and before Start, so hidden stale IDs no longer block valid selected accounts.
- Name the account and reason when Start is rejected: disconnected, busy with a campaign/Filter, or group access not confirmed.

## Account-list persistence

- Save accounts.json through serialized, synced temporary writes and atomic replacement, with a validated accounts.json.bak backup.
- Restore missing/corrupt account metadata from a valid backup when available.
- Report failure and preserve existing files/session folders when neither list can be safely loaded; do not silently replace unreadable metadata with an empty list.
- Detect existing session folders when both metadata files are missing instead of treating that profile as a new installation.

This protects account-list metadata, not the Signal/auth key store. Socket lifecycle, reconnect, sending/CTA payloads, delays, Baileys version and updater installation/replacement/restart code remain unchanged from 3.4.8.

## Test isolation

- The legacy runtime test now creates its own temporary profile and debug port, never attaches to an already running customer app, and removes its profile afterward.
- Add regressions for stale IDs, Warming Start validation, metadata restart/recovery/interruption and unchanged auth/socket/sending code, alongside the existing UI/Contacts/updater suites.

Real account delivery still needs user verification after updating. This release cannot recreate session files already lost without a surviving backup, reverse a WhatsApp unlink/restriction, or guarantee against bans. Publishing does not replace the user's local EXE.
