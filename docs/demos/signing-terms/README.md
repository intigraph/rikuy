# Signing terms at 390x844

Synthetic data and a fixed clock, from `scripts/test-signing-terms-browser.mjs`
with `RIKUY_TERMS_SCREENSHOTS` set. Nothing was signed and no challenge was sent.

| Image | Shows |
|---|---|
| `today-task-390.png` | A task with a published request has the signing link and no plain choice |
| `deck-grant-ends-first-390.png` | The grant ends before the request, so its end is the sign-by time |
| `deck-no-grant-evidence-390.png` | No grant evidence: the time is unavailable. This is what a deployment without `readGrant` shows. |
| `deck-grant-for-another-signer-390.png` | A grant that does not match: UNKNOWN, with the choices off |
