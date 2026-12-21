-- =============================================================================
-- Folio AI Invoice Workspace - Complete Supabase PostgreSQL Schema & Migrations
-- Includes: pgvector, pg_trgm, profiles, invoices, chat_sessions, chat_messages,
--           admin_audit_logs, storage bucket, triggers, RLS policies & RPCs
-- =============================================================================

-- 1. Required Extensions
create extension if not exists "pgcrypto";
create extension if not exists "vector";
create extension if not exists "pg_trgm";

-- 2. Custom Types / Enums
do $$ begin
  create type public.user_role as enum ('user', 'owner');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.invoice_source as enum ('web_upload', 'whatsapp');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.invoice_category as enum (
    'Food & Dining',
    'Stationery & Office',
    'Travel & Fuel',
    'Utilities & Bills',
    'Electronics & Software',
    'Healthcare',
    'Shopping',
    'Other'
  );
exception when duplicate_object then null;
end $$;

-- 3. PROFILES TABLE
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  username text unique,
  full_name text,
  avatar_url text,
  whatsapp_number text unique,
  role public.user_role not null default 'user',
  is_allowed boolean not null default true,
  onboarding_completed boolean not null default false,
  storage_quota_bytes bigint not null default 524288000, -- 500 MB default cap
  ai_api_calls integer not null default 0,
  ai_tokens_used bigint not null default 0,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint username_format check (
    username is null or username ~ '^[a-z0-9_.-]{3,32}$'
  ),
  constraint storage_quota_positive check (storage_quota_bytes >= 0)
);

create index if not exists idx_profiles_username_lower on public.profiles (lower(username));
create index if not exists idx_profiles_whatsapp on public.profiles (whatsapp_number) where whatsapp_number is not null;
create index if not exists idx_profiles_last_active on public.profiles (last_active_at desc);

-- 4. INVOICES TABLE
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  md5_hash text not null,
  original_filename text not null,
  original_mime_type text,
  vendor_name text not null,
  invoice_number text,
  invoice_date date not null default current_date,
  currency text not null default 'INR',
  subtotal numeric(14, 2) not null default 0,
  tax_amount numeric(14, 2) not null default 0,
  total_amount numeric(14, 2) not null default 0,
  category public.invoice_category not null default 'Other',
  line_items jsonb not null default '[]'::jsonb,
  executive_summary text not null default '',
  confidence_score numeric(3, 2) not null default 0.00 check (confidence_score >= 0 and confidence_score <= 1),
  raw_extracted_text text,
  pdf_storage_path text not null,
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  source public.invoice_source not null default 'web_upload',
  ai_tokens_used integer not null default 0,
  embedding vector(1536),
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', coalesce(vendor_name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(invoice_number, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(category::text, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(executive_summary, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(line_items::text, '')), 'C')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint unique_user_md5 unique (user_id, md5_hash)
);

create index if not exists idx_invoices_user_date on public.invoices (user_id, invoice_date desc);
create index if not exists idx_invoices_user_category on public.invoices (user_id, category);
create index if not exists idx_invoices_user_created on public.invoices (user_id, created_at desc);
create index if not exists idx_invoices_search_vector on public.invoices using gin (search_vector);
create index if not exists idx_invoices_vendor_trgm on public.invoices using gin (vendor_name gin_trgm_ops);
create index if not exists idx_invoices_embedding on public.invoices
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- 5. CHAT SESSIONS & MESSAGES TABLES
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New Invoice Chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_sessions_user_updated on public.chat_sessions (user_id, updated_at desc);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  invoice_ids uuid[] not null default '{}',
  tool_calls jsonb not null default '[]'::jsonb,
  tokens_used integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_session_created on public.chat_messages (session_id, created_at asc);

-- 6. ADMIN AUDIT LOGS TABLE
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_created on public.admin_audit_logs (created_at desc);

-- 7. UPDATED_AT TRIGGER FUNCTION
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

drop trigger if exists set_invoices_updated_at on public.invoices;
create trigger set_invoices_updated_at
  before update on public.invoices
  for each row execute function public.handle_updated_at();

drop trigger if exists set_chat_sessions_updated_at on public.chat_sessions;
create trigger set_chat_sessions_updated_at
  before update on public.chat_sessions
  for each row execute function public.handle_updated_at();

-- 8. HELPER SECURITY DEFINER FUNCTIONS (prevent RLS recursion)
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'owner'
      and is_allowed = true
  );
$$;

create or replace function public.is_current_user_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select is_allowed from public.profiles
    where id = auth.uid()
  ), false);
$$;

-- 9. AUTO-PROVISION PROFILE ON AUTH.USERS INSERT (Google OAuth first-time signup)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    is_allowed,
    onboarding_completed
  )
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url',
    'user',
    true,
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 10. ENABLE ROW-LEVEL SECURITY ON ALL TABLES
alter table public.profiles enable row level security;
alter table public.invoices enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.admin_audit_logs enable row level security;

-- PROFILES RLS
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles for select
  using (auth.uid() = id or public.is_owner());

drop policy if exists "Users can update own safe profile fields" on public.profiles;
create policy "Users can update own safe profile fields"
  on public.profiles for update
  using (auth.uid() = id and is_allowed = true)
  with check (
    auth.uid() = id
    and role = (select role from public.profiles where id = auth.uid())
    and is_allowed = (select is_allowed from public.profiles where id = auth.uid())
    and storage_quota_bytes = (select storage_quota_bytes from public.profiles where id = auth.uid())
  );

drop policy if exists "Owner can update any profile" on public.profiles;
create policy "Owner can update any profile"
  on public.profiles for update
  using (public.is_owner())
  with check (public.is_owner());

-- INVOICES RLS
drop policy if exists "Users can read own invoices" on public.invoices;
create policy "Users can read own invoices"
  on public.invoices for select
  using ((auth.uid() = user_id and public.is_current_user_allowed()) or public.is_owner());

drop policy if exists "Users can insert own invoices" on public.invoices;
create policy "Users can insert own invoices"
  on public.invoices for insert
  with check (auth.uid() = user_id and public.is_current_user_allowed());

drop policy if exists "Users can update own invoices" on public.invoices;
create policy "Users can update own invoices"
  on public.invoices for update
  using (auth.uid() = user_id and public.is_current_user_allowed())
  with check (auth.uid() = user_id and public.is_current_user_allowed());

drop policy if exists "Users can delete own invoices" on public.invoices;
create policy "Users can delete own invoices"
  on public.invoices for delete
  using ((auth.uid() = user_id and public.is_current_user_allowed()) or public.is_owner());

-- CHAT SESSIONS RLS
drop policy if exists "Users manage own chat sessions" on public.chat_sessions;
create policy "Users manage own chat sessions"
  on public.chat_sessions for all
  using (auth.uid() = user_id and public.is_current_user_allowed())
  with check (auth.uid() = user_id and public.is_current_user_allowed());

-- CHAT MESSAGES RLS
drop policy if exists "Users manage own chat messages" on public.chat_messages;
create policy "Users manage own chat messages"
  on public.chat_messages for all
  using (auth.uid() = user_id and public.is_current_user_allowed())
  with check (auth.uid() = user_id and public.is_current_user_allowed());

-- ADMIN AUDIT LOGS RLS (Owner only)
drop policy if exists "Owner reads audit logs" on public.admin_audit_logs;
create policy "Owner reads audit logs"
  on public.admin_audit_logs for select
  using (public.is_owner());

drop policy if exists "Owner inserts audit logs" on public.admin_audit_logs;
create policy "Owner inserts audit logs"
  on public.admin_audit_logs for insert
  with check (public.is_owner() and actor_id = auth.uid());

-- 11. PRIVATE STORAGE BUCKET FOR STANDARDIZED PDFs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoices',
  'invoices',
  false,
  26214400, -- 25 MB max single PDF
  array['application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 26214400,
      allowed_mime_types = array['application/pdf'];

drop policy if exists "Users access own invoice PDFs" on storage.objects;
create policy "Users access own invoice PDFs"
  on storage.objects for select
  using (
    bucket_id = 'invoices'
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and public.is_current_user_allowed())
      or public.is_owner()
    )
  );

drop policy if exists "Users upload own invoice PDFs" on storage.objects;
create policy "Users upload own invoice PDFs"
  on storage.objects for insert
  with check (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_current_user_allowed()
  );

drop policy if exists "Users delete own invoice PDFs" on storage.objects;
create policy "Users delete own invoice PDFs"
  on storage.objects for delete
  using (
    bucket_id = 'invoices'
    and (
      ((storage.foldername(name))[1] = auth.uid()::text and public.is_current_user_allowed())
      or public.is_owner()
    )
  );

-- 12. RPC: PGVECTOR SEMANTIC SEARCH WITH STRUCTURED FILTERS
create or replace function public.match_invoices(
  query_embedding vector(1536),
  match_user_id uuid,
  match_threshold float default 0.35,
  match_count int default 10,
  filter_category public.invoice_category default null,
  filter_date_from date default null,
  filter_date_to date default null
)
returns table (
  id uuid,
  vendor_name text,
  invoice_number text,
  invoice_date date,
  currency text,
  subtotal numeric,
  tax_amount numeric,
  total_amount numeric,
  category public.invoice_category,
  executive_summary text,
  line_items jsonb,
  pdf_storage_path text,
  file_size_bytes bigint,
  source public.invoice_source,
  similarity float
)
language sql
stable
security invoker
as $$
  select
    i.id,
    i.vendor_name,
    i.invoice_number,
    i.invoice_date,
    i.currency,
    i.subtotal,
    i.tax_amount,
    i.total_amount,
    i.category,
    i.executive_summary,
    i.line_items,
    i.pdf_storage_path,
    i.file_size_bytes,
    i.source,
    1 - (i.embedding <=> query_embedding) as similarity
  from public.invoices i
  where i.user_id = match_user_id
    and i.embedding is not null
    and (filter_category is null or i.category = filter_category)
    and (filter_date_from is null or i.invoice_date >= filter_date_from)
    and (filter_date_to is null or i.invoice_date <= filter_date_to)
    and 1 - (i.embedding <=> query_embedding) > match_threshold
  order by i.embedding <=> query_embedding
  limit match_count;
$$;

-- 13. RPC: ATOMICALLY INCREMENT AI USAGE METRICS
create or replace function public.increment_ai_usage(
  target_user_id uuid,
  calls_delta int default 1,
  tokens_delta bigint default 0
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
  set ai_api_calls = ai_api_calls + calls_delta,
      ai_tokens_used = ai_tokens_used + tokens_delta,
      last_active_at = now()
  where id = target_user_id;
$$;

-- 14. RPC: OWNER TELEMETRY & USER STORAGE AGGREGATION
create or replace function public.get_admin_user_stats()
returns table (
  id uuid,
  email text,
  username text,
  full_name text,
  whatsapp_number text,
  role public.user_role,
  is_allowed boolean,
  onboarding_completed boolean,
  storage_quota_bytes bigint,
  ai_api_calls integer,
  ai_tokens_used bigint,
  last_active_at timestamptz,
  created_at timestamptz,
  invoice_count bigint,
  storage_used_bytes bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    p.email,
    p.username,
    p.full_name,
    p.whatsapp_number,
    p.role,
    p.is_allowed,
    p.onboarding_completed,
    p.storage_quota_bytes,
    p.ai_api_calls,
    p.ai_tokens_used,
    p.last_active_at,
    p.created_at,
    count(i.id)::bigint as invoice_count,
    coalesce(sum(i.file_size_bytes), 0)::bigint as storage_used_bytes
  from public.profiles p
  left join public.invoices i on i.user_id = p.id
  group by p.id
  order by p.created_at desc;
$$;
