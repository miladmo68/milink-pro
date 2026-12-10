-- Milink Sign v2: "Delete" support (hides an agreement everywhere; the record is kept for audit).
-- Safe to run more than once. Touches only public.sign_agreements.
alter table public.sign_agreements add column if not exists deleted_at timestamptz;
create index if not exists sign_agreements_deleted_idx on public.sign_agreements (deleted_at) where deleted_at is not null;

drop policy if exists "Clients read own client agreements" on public.sign_agreements;
create policy "Clients read own client agreements" on public.sign_agreements
  for select to authenticated
  using (client_id = auth.uid() and category = 'client' and status <> 'draft' and status <> 'ready_to_send' and deleted_at is null);
