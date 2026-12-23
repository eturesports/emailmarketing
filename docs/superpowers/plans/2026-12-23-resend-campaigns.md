# Resend campaigns: plan

**Goal:** consented bulk campaigns through Resend's batch API, fully automatic.
**Spec:** `docs/superpowers/specs/2026-12-23-resend-campaigns-design.md`
**Execution:** native, in one session (the user asked to start building).
**Tests:** `node:test` through `tsx`; integration tests on a real PostgreSQL with `fetch` stubbed.

## Review focus
- Timeout after Resend accepted a batch: the retry sends the same body and key, nobody gets two.
- One invalid address in a batch: the other 99 still go out.
- Two passes at once: each message leaves once.
- A list removed from a draft: its contacts leave the queue.
- `03/04/2026` in the Excel: read by the chosen date order, never guessed.

## Tasks
- [ ] 1. PostgreSQL, initial migration, test harness (`prisma/`, `tests/`).
- [ ] 2. Pure rules: `lib/consent.ts` (`parseConsentDate`, `hasConsent`), `lib/ramp.ts` (`rampLimit`),
      `lib/send-window.ts` (`isWithinWindow`, `nextWindowStart`), `lib/safety.ts` (`judge`).
- [ ] 3. Consent through import, contact editor, queue and send time; no resubscribe on import.
- [ ] 4. `lib/lock.ts` (`withWorkerLock`), `sendBatchViaResend`, `lib/resend-campaign.ts` (claim, store, dispatch, split on 422, resume).
- [ ] 5. Ramp in `lib/quota.ts`; safety brake and window in the worker; admin acknowledgement on resume.
- [ ] 6. Webhook: attribute by tag, count each bounce or complaint once, 500 on failure so Resend retries.
- [ ] 7. Footer, preheader, English unsubscribe page, sender identity settings.
- [ ] 8. UI for all of the above; import in chunks; README; full verification.
