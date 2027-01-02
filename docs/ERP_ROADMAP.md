# Negociu ERP implementation plan

## Current repository and first contribution
Keep Next.js/Supabase (the working implementation) rather than replacing an entire app with a new stack without migration review. This PR establishes a security and design foundation for the existing screens: sign-in, onboarding, shop profile, dashboard, invoice creation, estimates, inventory, parties/ledger, vault, AI invoice search and platform admin.

**Current ownership model:** each existing account owns records keyed by `user_id`. It is **not yet a shared-shop multi-member system**. The platform owner is a governance role, not an ordinary shop owner. Never expose another account's data through client RPCs or storage. Do not deploy the new migration without staging and migration review.

## Planned database evolution (separate reviewed migration)
- Add shops, shop_memberships (account, shop, role, status; unique pair), and shop_id to all shop-owned records; initially migrate each existing account into one shop. Backfill and validate all foreign keys before enforcing NOT NULL.
- Roles: shop owner (membership, billing configuration, exports), manager (inventory/report approvals), clerk (approved sales/purchase workflows), read-only accountant, platform admin (metadata only by default; audited elevated access). Deny by default; validate membership and permission on the server and via RLS. Never accept tenant identifiers solely on trust from a browser.
- Monetary values in integer paise, item costs captured at posting, explicit fiscal year, GST split by state, append-only stock/financial events.
- Move creation, conversion, receiving, posting, cancelling and reversals to transactional RPCs and add per-shop unique idempotency keys. Existing reservation and confirmation tests are the baseline; partial purchase receipts still need request-level idempotency and linked invoice/challan stock posting.
- Replace broad data downloads with indexed, tenant-scoped keyset pagination and query-specific aggregates; enforce bounded request sizes. Add distributed IP/edge throttling, connection pooling, background job queue for AI/PDF generation, observability and a load testing suite. The included durable per-identifier auth limit is not a substitute for an upstream IP/rate policy.
- Scale target: 1,000–10,000 registered users, not a guarantee of concurrent capacity. On the actual server measure concurrency, workload mix, p95 latency, errors, DB pool saturation, cold starts and recoveries; size the system from results.

## Screen sequence and scope
1. Security/design foundation (this PR): orange-white design, clean login, persisted navigation language, desktop collapse and mobile bottom navigation; real empty inventory setup instead of sample data; account isolation, auth throttle and audited ledger changes.
2. Shared tenant membership, staff permissions, real locations/items/parties and complete localization coverage (all form labels, validation, dialogs, exports).
3. Sales order/challan/invoice lifecycle, GST/paise, templates, PDF/share and duplicate-safe stock accounting.
4. Purchases, returns, vault, cashbook and ledger with work queues and atomic posting.
5. Home/dashboard truthful live aggregates, fiscal-year reports, pagination, performance and accessibility testing.
6. Consent-first voice/scans, offline encrypted draft queue, vendor retention review, Android packaging, owner/admin governance. User reviews scopes and server deployment.

Deferred: government e-invoicing/IRN, e-way bills, GST filing, deep warehouse/batch support. Do not claim compliance, certification or vendor zero retention without actual review.

## Deployment gate
- Apply canonical migrations `0001` through `0008` in order to a staging Supabase DB; the historical timestamped `20261219000000_init_folio.sql` is a competing older initialization schema, not an extra step.
- Audit cross-account legacy associations; the new composite constraints are NOT VALID intentionally to preserve old rows while enforcing new/changed references. Correct existing invalid rows with the owner, then VALIDATE constraints. Take encrypted backup and verify recovery.
- Configure verified Google OAuth, canonical HTTPS NEXT_PUBLIC_APP_URL, server-side secrets, private storage, SMTP, authorization/audit monitoring, and edge limits. Existing phone-only user transition needs explicit review.
- After deploying security migration, verify two real test accounts, OAuth/reset/onboarding, staff permissions once implemented, no cross-account joins or storage reads, rollback path and all business workflow transactions. The local PGlite regression simulates auth/storage and vector distance; it is not a real Supabase/pgvector deployment.
- Retention job: remove expired auth_attempt_windows (e.g. older than 24h) on a scheduled private DB job; monitor request spikes.
- No production sample data. Tests use synthetic fixtures only.

### Email recovery OTP setup
In staging Supabase Auth, configure the **Reset Password** email template to include the provider-generated `{{ .Token }}` (not just a URL), with a short configured OTP lifetime and a verified SMTP sender. The app asks for the registered email/username, returns a generic response, verifies a six-digit recovery OTP using Supabase Auth, then allows password update only for that specific authenticated recovery session and expires the signed proof after ten minutes. No OTP is generated, persisted or logged by the app. Test delivery, wrong/expired/reused OTP, resend cooldown, suspension and session revocation before release. Existing link-only templates must be updated before enabling recovery.
