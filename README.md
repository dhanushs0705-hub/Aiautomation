# Negociu — Billing, stock and accounts

Indian shop billing and inventory workspace, evolved from the existing Folio invoice project. Built on Next.js, TypeScript, Supabase/PostgreSQL, Tailwind and a responsive orange-white interface. The approved orange Shop Receipt icon is included on the login, navigation, and PWA. Existing invoice, inventory, ledger, profit, estimates, vault and AI search workflows are preserved.

## Setup

1. Create an isolated staging Supabase project. Apply canonical migrations [0001–0008](supabase/migrations) in order, then review and apply [security hardening](supabase/migrations/20270102000000_security_hardening.sql). Do not run the older competing 20261219 initialization script after them.
2. Configure Google OAuth and the [email recovery OTP template](docs/ERP_ROADMAP.md#email-recovery-otp-setup); approved callback URLs include `http://localhost:3000/auth/callback` and your canonical HTTPS application URL. Copy `.env.example` to `.env.local`; set `NEXT_PUBLIC_APP_URL`, Supabase URL/anon key, and private server service-role key. Set `OWNER_EMAIL` to the verified platform-admin Google identity.
3. Only configure AI/WhatsApp keys after securing vendor access and consent. Keep secrets out of Git and client bundles. No sample records are seeded; add your actual location, supplier and item information.
4. Run:

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run test:db
npm run build
```

## First contribution

- Orange-white design system; responsive desktop/mobile navigation, persistent locale picker (English, Kannada, Hindi) for login and navigation, bundled script fonts. Other screens still require full translation.
- Verified Google onboarding, local redirect checking, durable per-identifier authentication rate limit, email recovery OTP with a short-lived session-bound proof and restrictions on privileged database functions.
- Account-scoped RLS and inventory references; reservation, confirmation and repeat-confirm checks. Database-backed ledger audit and direct stock write protections.
- No fake production inventory data or hard-coded administrator email. Real inventory setup; disabled unapproved self-service paid upgrades.

## Testing and limitations

The pure tests cover accounting calculations, CSV injection handling, multilingual XLSX round-trip, locale and authentication boundaries (including email recovery proof). Production dependency audit on Jan 2, 2027 reported zero known vulnerabilities after updating Zod, PostCSS and SheetJS; this is not a guarantee of future security. SheetJS is pinned to the [official vendor release](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/). `npm run test:db` runs real PostgreSQL authorization, stock and audit logic in local PGlite with synthetic accounts, stubbed Supabase auth/storage and vector distance. It does **not** verify live OAuth, actual Supabase/PostgREST storage/vector integration, real provider credentials or production throughput.

The current owner/user roles and data model are account-scoped; shared shop/staff membership requires the planned next migration. 1,000–10,000 users is a design target, not a benchmark. Do not merge/deploy changes to production before staging verification, legacy-data integrity audit and maintainer review.

See [ERP roadmap and deployment gate](docs/ERP_ROADMAP.md).
