-- Milink Sign v1: electronic agreements and signatures (Contracts & Agreements).
--
-- Safe to re-run. It ONLY adds new tables/functions prefixed `sign_` plus one private
-- storage bucket. It does not touch the older `public.contracts` table (the per-project
-- typed-name agreement) or any other existing table.
--
-- Run once in the Supabase SQL editor of project `atsgrlvpulkaacezcnos` (after schema.sql and
-- fix_rls_recursion.sql, which define profiles and public.is_admin()).
--
-- Security model
--   * Guests (recipients without an account) never touch the database directly. Every guest
--     action goes through server routes that use the service-role key after checking a hashed
--     signing token and an email one-time code.
--   * Admins (public.is_admin()) can manage everything from the browser under RLS.
--   * Registered clients can only SELECT their own client agreements.
--   * sign_events is append-only (hash-chained) and signed content is frozen by triggers.

create extension if not exists pgcrypto;

-- ───────────────────────── settings ─────────────────────────
create table if not exists public.sign_settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.sign_settings (id, data) values (1, '{}'::jsonb) on conflict (id) do nothing;

-- ───────────────────────── templates ─────────────────────────
create table if not exists public.sign_templates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('client_website', 'partner_sales', 'custom')),
  category text not null check (category in ('client', 'partner')),
  name text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  is_default boolean not null default false,
  current_version_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sign_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.sign_templates(id) on delete restrict,
  version int not null,
  body jsonb not null,
  change_note text,
  approved_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version)
);

-- ───────────────────────── agreements ─────────────────────────
create table if not exists public.sign_counters (
  year int primary key,
  last_value int not null default 0
);

create or replace function public.sign_next_reference()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  y int := extract(year from (now() at time zone 'America/Toronto'))::int;
  n int;
begin
  insert into public.sign_counters (year, last_value) values (y, 1)
  on conflict (year) do update set last_value = public.sign_counters.last_value + 1
  returning last_value into n;
  return 'MLK-' || y::text || '-' || lpad(n::text, 4, '0');
end;
$$;
revoke all on function public.sign_next_reference() from public, anon, authenticated;

create table if not exists public.sign_agreements (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  category text not null check (category in ('client', 'partner')),
  source text not null default 'template' check (source in ('template', 'upload', 'custom')),
  kind text not null default 'client_website' check (kind in ('client_website', 'partner_sales', 'upload', 'custom')),
  title text not null,
  status text not null default 'draft' check (status in (
    'draft', 'ready_to_send', 'sent', 'viewed', 'recipient_signed', 'awaiting_milink',
    'completed', 'declined', 'expired', 'cancelled'
  )),
  template_version_id uuid references public.sign_template_versions(id) on delete restrict,
  variables jsonb not null default '{}'::jsonb,
  content jsonb,
  content_hash text,
  upload_path text,
  upload_sha256 text,
  version int not null default 1,
  recipient_name text not null default '',
  recipient_email text not null default '',
  company_name text,
  project_value_cents bigint,
  currency text not null default 'CAD',
  client_id uuid references public.profiles(id) on delete set null,
  project_id uuid references public.project_briefs(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  sent_at timestamptz,
  first_viewed_at timestamptz,
  last_viewed_at timestamptz,
  recipient_signed_at timestamptz,
  milink_signed_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz,
  cancelled_at timestamptz,
  declined_at timestamptz,
  decline_reason text,
  archived_at timestamptz,
  final_pdf_path text,
  final_sha256 text,
  certificate_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sign_agreements_status_idx on public.sign_agreements (status, created_at desc);
create index if not exists sign_agreements_email_idx on public.sign_agreements (lower(recipient_email));
create index if not exists sign_agreements_client_idx on public.sign_agreements (client_id) where client_id is not null;

create table if not exists public.sign_signers (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.sign_agreements(id) on delete restrict,
  role text not null check (role in ('recipient', 'milink')),
  name text not null default '',
  email text not null default '',
  title text,
  user_id uuid references public.profiles(id) on delete set null,
  email_verified_at timestamptz,
  consent_at timestamptz,
  signed_at timestamptz,
  signature_method text check (signature_method in ('draw', 'type')),
  signature_path text,
  signed_name text,
  doc_hash_at_signing text,
  ip text,
  user_agent text,
  created_at timestamptz not null default now(),
  unique (agreement_id, role)
);

create table if not exists public.sign_tokens (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.sign_agreements(id) on delete restrict,
  signer_id uuid not null references public.sign_signers(id) on delete restrict,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sign_tokens_agreement_idx on public.sign_tokens (agreement_id);

create table if not exists public.sign_otps (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.sign_tokens(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sign_otps_token_idx on public.sign_otps (token_id, created_at desc);

create table if not exists public.sign_sessions (
  id uuid primary key default gen_random_uuid(),
  token_id uuid not null references public.sign_tokens(id) on delete cascade,
  session_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Append-only, hash-chained audit log.
create table if not exists public.sign_events (
  id bigint generated always as identity primary key,
  agreement_id uuid not null references public.sign_agreements(id) on delete restrict,
  seq int not null,
  event_type text not null,
  actor_type text not null check (actor_type in ('admin', 'recipient', 'system')),
  actor_label text not null default '',
  detail jsonb not null default '{}'::jsonb,
  prev_hash text not null default '',
  hash text not null,
  created_at timestamptz not null default now(),
  unique (agreement_id, seq)
);

create table if not exists public.sign_documents (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid not null references public.sign_agreements(id) on delete restrict,
  kind text not null check (kind in ('original', 'unsigned', 'final', 'certificate')),
  storage_path text not null,
  sha256 text not null,
  size_bytes int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sign_documents_agreement_idx on public.sign_documents (agreement_id);
create index if not exists sign_documents_sha_idx on public.sign_documents (sha256);

create table if not exists public.sign_email_log (
  id uuid primary key default gen_random_uuid(),
  agreement_id uuid references public.sign_agreements(id) on delete restrict,
  template text not null,
  to_email text not null,
  subject text,
  dedupe_key text unique,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  attempts int not null default 0,
  last_error text,
  payload jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists sign_email_status_idx on public.sign_email_log (status, created_at desc);

-- ───────────────────────── integrity triggers ─────────────────────────
create or replace function public.sign_events_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'sign_events is append-only';
end;
$$;
drop trigger if exists sign_events_no_update on public.sign_events;
create trigger sign_events_no_update before update or delete on public.sign_events
  for each row execute function public.sign_events_append_only();

-- Once an agreement leaves draft, its contractual content cannot change. Amendments need a new agreement/version.
create or replace function public.sign_agreements_freeze()
returns trigger language plpgsql as $$
begin
  if old.status not in ('draft', 'ready_to_send') then
    if new.content is distinct from old.content
       or new.content_hash is distinct from old.content_hash
       or new.variables is distinct from old.variables
       or new.template_version_id is distinct from old.template_version_id
       or new.upload_sha256 is distinct from old.upload_sha256
       or new.recipient_email is distinct from old.recipient_email
       or new.reference is distinct from old.reference then
      raise exception 'Agreement % is frozen after sending; create a new version instead.', old.reference;
    end if;
  end if;
  if old.status = 'completed' and (new.status is distinct from old.status or new.final_sha256 is distinct from old.final_sha256 or new.final_pdf_path is distinct from old.final_pdf_path) then
    raise exception 'Completed agreement % cannot be changed.', old.reference;
  end if;
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists sign_agreements_freeze_trg on public.sign_agreements;
create trigger sign_agreements_freeze_trg before update on public.sign_agreements
  for each row execute function public.sign_agreements_freeze();

create or replace function public.sign_agreements_no_delete()
returns trigger language plpgsql as $$
begin
  if old.status not in ('draft', 'ready_to_send') then
    raise exception 'Sent or signed agreements cannot be deleted; archive them instead.';
  end if;
  return old;
end;
$$;
drop trigger if exists sign_agreements_no_delete_trg on public.sign_agreements;
create trigger sign_agreements_no_delete_trg before delete on public.sign_agreements
  for each row execute function public.sign_agreements_no_delete();

-- A signer's signature can be written once.
create or replace function public.sign_signers_write_once()
returns trigger language plpgsql as $$
begin
  if old.signed_at is not null and (
       new.signed_at is distinct from old.signed_at
    or new.signature_method is distinct from old.signature_method
    or new.signature_path is distinct from old.signature_path
    or new.signed_name is distinct from old.signed_name
    or new.doc_hash_at_signing is distinct from old.doc_hash_at_signing) then
    raise exception 'This signature has already been recorded and cannot be changed.';
  end if;
  return new;
end;
$$;
drop trigger if exists sign_signers_write_once_trg on public.sign_signers;
create trigger sign_signers_write_once_trg before update on public.sign_signers
  for each row execute function public.sign_signers_write_once();

-- ───────────────────────── row level security ─────────────────────────
alter table public.sign_settings enable row level security;
alter table public.sign_templates enable row level security;
alter table public.sign_template_versions enable row level security;
alter table public.sign_counters enable row level security;
alter table public.sign_agreements enable row level security;
alter table public.sign_signers enable row level security;
alter table public.sign_tokens enable row level security;
alter table public.sign_otps enable row level security;
alter table public.sign_sessions enable row level security;
alter table public.sign_events enable row level security;
alter table public.sign_documents enable row level security;
alter table public.sign_email_log enable row level security;

do $$
declare t text;
begin
  foreach t in array array['sign_settings','sign_templates','sign_template_versions','sign_agreements','sign_signers','sign_events','sign_documents','sign_email_log'] loop
    execute format('drop policy if exists "Admins manage %1$s" on public.%1$s', t);
    execute format('create policy "Admins manage %1$s" on public.%1$s for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Tokens, one-time codes, sessions and counters are service-role only: no browser policy at all.

drop policy if exists "Clients read own client agreements" on public.sign_agreements;
create policy "Clients read own client agreements" on public.sign_agreements
  for select to authenticated
  using (client_id = auth.uid() and category = 'client' and status <> 'draft' and status <> 'ready_to_send');

-- ───────────────────────── private storage ─────────────────────────
insert into storage.buckets (id, name, public) values ('sign-documents', 'sign-documents', false)
on conflict (id) do nothing;
-- No storage policies on purpose: documents are only read or written by server routes with the service role,
-- and handed to people through short-lived signed URLs after authorization checks.
