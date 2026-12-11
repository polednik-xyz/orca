# Personal build: Orca never touches agy's credentials

Switch: `PERSONAL_BUILD_NO_AGY_CREDENTIALS` in
`src/shared/agent-accounts/antigravity/personal-build-no-agy-credentials.ts` (default `true`).

## Why

Google's Antigravity terms allow running the unmodified `agy` CLI (terminal, `agy acp`, `agy -p`),
but forbid third-party software extracting, copying or wrapping Antigravity's OAuth tokens. Breaking
that risks a ban on the Google account. Upstream Orca reads agy's login store (Windows Credential
Manager `gemini:antigravity`, macOS keychain, Linux secret-tool, token file), keeps refresh-token
copies in its own vault, writes them back to switch accounts, copies them into temp homes, and sends
the access token to Google's userinfo endpoint. Upstream already removed usage polling once for
running agy outside ACP (#50137); it came back later.

## What is off when the switch is on

- **Saved Antigravity accounts.** `getAntigravityAccountService` returns a credential-free service:
  no saved accounts, its login reads return "none", writes and Google lookups throw. Account
  switching (manual and automatic on usage limits), inactive-account usage and the Settings rows
  are gone. Launches find no selected account, so `prepareForLaunch` never runs.
- **Orca's vault is deleted on startup:** `<userData>/antigravity-accounts` and
  `<userData>/antigravity-usage`. agy's own store is never touched.
- **No login-store reads:** `agyCredentialPresence` answers `present` and lets agy's ACP readiness
  probe decide; login-store snapshots read nothing.
- **No token copies** into chat homes, session slots or discovery homes; a copy an earlier build
  left in a chat home is removed at the next chat start.
- **No Google calls** with an agy token (`fetchGoogleIdentity` throws before any request).
- **No Antigravity usage**: the provider is `disabled`, `agy -p /usage` never runs, and the status
  bar item and the usage popover section are hidden.

Still works: launching agy in terminals, ACP chats and workers on the login agy manages, signing
agy in through agy itself, and the Gemini API key / gcloud chat sign-in.

## Known limitation

On hosts where agy keeps its login in a file (SSH, WSL, containers, Linux without a session bus),
chats that run in an Orca home no longer get a copy of that login, so agy there asks to sign in
inside that home. Windows and macOS keep the login in the OS store, which every home shares.

## Tests

`config/scripts/test-runtime/environment/vitest-personal-build-flags.ts` mocks the switch to
`false` for every unit test so upstream tests keep testing upstream behaviour.
`src/main/antigravity/personal-build-no-agy-credentials.test.ts` unmocks it and checks that no
credential reader, writer or Google fetch is reached.

## Re-enable

Set the constant to `false` and rebuild. Saved accounts deleted on startup do not come back; add
them again in Settings → Accounts.
