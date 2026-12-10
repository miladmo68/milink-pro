# Milink Sign: agreements and electronic signatures

Built inside the Milink admin dashboard and client portal. No third-party signing service.

## What it does
- Admin (`/admin?tab=agreements`): create client or partner agreements from built-in templates or by uploading a PDF; send; resend, remind, new link; cancel; archive; duplicate; countersign; verify a PDF; settings.
- Recipient (`/sign/<token>`): no account needed. Email one-time code, review, type name, draw or type signature, consent, sign or decline.
- Order: recipient signs first, then Milink. Completed agreements email the signed PDF and a certificate of completion to both sides.
- Portal members also see agreements under "Agreements" in `/portal`; non-members get email only.
- Money in integer cents, CAD, 50/50 default, first-year hosting and domain stated as included, renewals from year 2 stated as separate. The 30% partner tier is a per-agreement tick box.

## Files
`src/lib/sign/` (money, tokens, engine, templates, pdf, workflow, stores, emails), `src/app/api/sign/*`, `src/app/sign/[token]`, `src/components/sign/*`, `supabase/milink_sign_v1.sql`, tests in `tests/sign/` (`node --test tests/sign/*.test.mjs`).

## Setup (not done automatically)
1. Run `supabase/milink_sign_v1.sql` in Supabase (staging first), then `supabase/milink_sign_v2.sql` (adds the `deleted_at` column used by Delete). It creates `sign_*` tables, RLS, append-only triggers and the private `sign-documents` bucket.
2. Set `SIGN_TOKEN_PEPPER`, `SUPABASE_SERVICE_ROLE_KEY`, SMTP vars on Vercel.
3. Reminders, expiry and email retries run from the existing daily cron (`/api/notifications/send-digests`).

## Honest limits
- This is an electronic signature with a tamper-evident record (SHA-256 fingerprints, hash-chained audit trail, certificate). It is NOT a certificate-based digital signature. It does not guarantee legal compliance; have a lawyer review the templates. Clauses marked "Draft provision" in the templates are suggestions.
- Uploaded files: PDF only (3 MB). DOCX conversion, drag-and-drop signature placement, a template version manager and custom commission tiers are not built yet.
- Database, RLS, storage and real SMTP delivery have not been exercised; tests use an in-memory store and a fake mailer.
