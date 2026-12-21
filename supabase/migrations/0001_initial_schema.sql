-- =============================================================================
-- FOLIO: AI Invoice & Receipt Workspace
-- Migration: 0001_initial_schema.sql
-- Features: pgvector, full-text search, dual-stage auth profiles,
--           MD5 deduplication, chat citations, AI telemetry, RBAC & RLS
-- =============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 2. Custom Types / Enums
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('user', 'owner');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.invoice_source AS ENUM ('web_upload', 'whatsapp');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.chat_role AS ENUM ('user', 'assistant', 'system');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Profiles Table (unified identity linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email               TEXT UNIQUE NOT NULL,
  username            TEXT UNIQUE,
  full_name           TEXT,
  avatar_url          TEXT,
  whatsapp_number     TEXT UNIQUE,
  role                public.user_role NOT NULL DEFAULT 'user',
  is_allowed          BOOLEAN NOT NULL DEFAULT TRUE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  storage_quota_bytes BIGINT NOT NULL DEFAULT 524288000, -- 500 MB default cap
  last_active_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT username_format CHECK (
    username IS NULL OR username ~ '^[a-z0-9_.-]{3,30}$'
  ),
  CONSTRAINT storage_quota_positive CHECK (storage_quota_bytes > 0)
);

CREATE INDEX IF NOT EXISTS idx_profiles_username ON public.profiles (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_profiles_whatsapp ON public.profiles (whatsapp_number) WHERE whatsapp_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
CREATE INDEX IF NOT EXISTS idx_profiles_last_active ON public.profiles (last_active_at DESC);

-- 4. Invoices Table
CREATE TABLE IF NOT EXISTS public.invoices (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  md5_hash            TEXT NOT NULL,
  original_filename   TEXT NOT NULL,
  original_mime_type  TEXT NOT NULL,
  vendor_name         TEXT NOT NULL,
  invoice_number      TEXT,
  invoice_date        DATE NOT NULL,
  currency            TEXT NOT NULL DEFAULT 'INR',
  subtotal            NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount          NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  category            TEXT NOT NULL DEFAULT 'Other',
  line_items          JSONB NOT NULL DEFAULT '[]'::jsonb,
  executive_summary   TEXT NOT NULL,
  confidence_score    NUMERIC(4, 3) NOT NULL DEFAULT 0.900,
  raw_extracted_text  TEXT,
  pdf_storage_path    TEXT NOT NULL,
  file_size_bytes     BIGINT NOT NULL,
  source              public.invoice_source NOT NULL DEFAULT 'web_upload',
  embedding           vector(1536),
  search_vector       TSVECTOR,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT invoices_category_check CHECK (
    category IN (
      'Food & Dining',
      'Stationery & Office',
      'Travel & Fuel',
      'Utilities & Bills',
      'Electronics & Software',
      'Healthcare',
      'Shopping',
      'Other'
    )
  ),
  CONSTRAINT invoices_confidence_check CHECK (
    confidence_score >= 0 AND confidence_score <= 1
  ),
  CONSTRAINT invoices_unique_md5_per_user UNIQUE (user_id, md5_hash),
  CONSTRAINT invoices_file_size_nonneg CHECK (file_size_bytes >= 0)
);

CREATE INDEX IF NOT EXISTS idx_invoices_user_date ON public.invoices (user_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_user_category ON public.invoices (user_id, category);
CREATE INDEX IF NOT EXISTS idx_invoices_user_total ON public.invoices (user_id, total_amount);
CREATE INDEX IF NOT EXISTS idx_invoices_user_md5 ON public.invoices (user_id, md5_hash);
CREATE INDEX IF NOT EXISTS idx_invoices_search_vector ON public.invoices USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_invoices_embedding_hnsw
  ON public.invoices USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Trigger function to keep updated_at and search_vector synchronized
CREATE OR REPLACE FUNCTION public.invoices_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  items_text TEXT;
BEGIN
  NEW.updated_at := NOW();

  SELECT COALESCE(string_agg(elem->>'description', ' '), '')
  INTO items_text
  FROM jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(NEW.line_items) = 'array' THEN NEW.line_items
      ELSE '[]'::jsonb
    END
  ) AS elem;

  NEW.search_vector :=
    setweight(to_tsvector('english', COALESCE(NEW.vendor_name, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.invoice_number, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(NEW.category, '')), 'B') ||
    setweight(to_tsvector('english', COALESCE(NEW.executive_summary, '')), 'B') ||
    setweight(to_tsvector('english', COALESCE(items_text, '')), 'C') ||
    setweight(to_tsvector('english', COALESCE(NEW.raw_extracted_text, '')), 'D');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_before_write ON public.invoices;
CREATE TRIGGER trg_invoices_before_write
  BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.invoices_before_write();

-- Trigger function for profiles.updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Chat Sessions & Messages
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT 'New Invoice Query',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON public.chat_sessions (user_id, updated_at DESC);

DROP TRIGGER IF EXISTS trg_chat_sessions_updated_at ON public.chat_sessions;
CREATE TRIGGER trg_chat_sessions_updated_at
  BEFORE UPDATE ON public.chat_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role         public.chat_role NOT NULL,
  content      TEXT NOT NULL,
  invoice_ids  UUID[] NOT NULL DEFAULT '{}'::uuid[],
  tool_calls   JSONB NOT NULL DEFAULT '[]'::jsonb,
  tokens_used  INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON public.chat_messages (session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user ON public.chat_messages (user_id);

-- 6. AI Usage Logs (accurate per-user AI API call & token telemetry)
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  operation        TEXT NOT NULL, -- 'invoice_extract' | 'embedding' | 'chat_query'
  provider         TEXT NOT NULL, -- 'gemini' | 'openai' | 'heuristic'
  model            TEXT NOT NULL,
  prompt_tokens    INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens     INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON public.ai_usage_logs (user_id, created_at DESC);

-- 7. Admin Audit Logs (immutable owner action log)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_user_id   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action           TEXT NOT NULL, -- 'user_blocked' | 'user_allowed' | 'quota_updated' | 'role_changed'
  previous_value   JSONB,
  new_value        JSONB,
  note             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON public.admin_audit_logs (created_at DESC);

-- 8. Security-Definer Helper Functions (prevents RLS recursion)
CREATE OR REPLACE FUNCTION public.is_owner(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = uid
      AND role = 'owner'
      AND is_allowed = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_user_allowed(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = uid
      AND is_allowed = TRUE
  );
$$;

-- Auto-create profile row when a new Google OAuth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  provider_name TEXT;
  display_name  TEXT;
  avatar        TEXT;
BEGIN
  provider_name := COALESCE(NEW.raw_app_meta_data->>'provider', '');
  display_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(COALESCE(NEW.email, ''), '@', 1)
  );
  avatar := NEW.raw_user_meta_data->>'avatar_url';

  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    is_allowed,
    onboarding_completed
  )
  VALUES (
    NEW.id,
    LOWER(COALESCE(NEW.email, '')),
    display_name,
    avatar,
    'user',
    TRUE,
    FALSE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 9. Enable Row-Level Security on ALL Tables
ALTER TABLE public.profiles         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles policies
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_owner(auth.uid()));

DROP POLICY IF EXISTS "Users can update own profile non-privileged fields" ON public.profiles;
CREATE POLICY "Users can update own profile non-privileged fields"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id AND is_allowed = TRUE)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT role FROM public.profiles WHERE id = auth.uid())
    AND is_allowed = (SELECT is_allowed FROM public.profiles WHERE id = auth.uid())
    AND storage_quota_bytes = (SELECT storage_quota_bytes FROM public.profiles WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS "Owners can update any profile" ON public.profiles;
CREATE POLICY "Owners can update any profile"
  ON public.profiles FOR UPDATE
  USING (public.is_owner(auth.uid()))
  WITH CHECK (public.is_owner(auth.uid()));

-- Invoices policies (strictly gated on is_allowed)
DROP POLICY IF EXISTS "Users read own invoices" ON public.invoices;
CREATE POLICY "Users read own invoices"
  ON public.invoices FOR SELECT
  USING (
    (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
    OR public.is_owner(auth.uid())
  );

DROP POLICY IF EXISTS "Users insert own invoices" ON public.invoices;
CREATE POLICY "Users insert own invoices"
  ON public.invoices FOR INSERT
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users update own invoices" ON public.invoices;
CREATE POLICY "Users update own invoices"
  ON public.invoices FOR UPDATE
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users delete own invoices" ON public.invoices;
CREATE POLICY "Users delete own invoices"
  ON public.invoices FOR DELETE
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

-- Chat sessions policies
DROP POLICY IF EXISTS "Users manage own chat sessions" ON public.chat_sessions;
CREATE POLICY "Users manage own chat sessions"
  ON public.chat_sessions FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

-- Chat messages policies
DROP POLICY IF EXISTS "Users manage own chat messages" ON public.chat_messages;
CREATE POLICY "Users manage own chat messages"
  ON public.chat_messages FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

-- AI usage logs policies
DROP POLICY IF EXISTS "Users view own AI logs or owners view all" ON public.ai_usage_logs;
CREATE POLICY "Users view own AI logs or owners view all"
  ON public.ai_usage_logs FOR SELECT
  USING (auth.uid() = user_id OR public.is_owner(auth.uid()));

DROP POLICY IF EXISTS "Users insert own AI logs" ON public.ai_usage_logs;
CREATE POLICY "Users insert own AI logs"
  ON public.ai_usage_logs FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Admin audit logs policies (owner only)
DROP POLICY IF EXISTS "Owners read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Owners read audit logs"
  ON public.admin_audit_logs FOR SELECT
  USING (public.is_owner(auth.uid()));

DROP POLICY IF EXISTS "Owners insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Owners insert audit logs"
  ON public.admin_audit_logs FOR INSERT
  WITH CHECK (public.is_owner(auth.uid()) AND actor_id = auth.uid());

-- 10. Hybrid Semantic Vector Search RPC
CREATE OR REPLACE FUNCTION public.match_invoices_semantic(
  p_user_id         UUID,
  p_query_embedding vector(1536),
  p_match_count     INTEGER DEFAULT 10,
  p_start_date      DATE DEFAULT NULL,
  p_end_date        DATE DEFAULT NULL,
  p_category        TEXT DEFAULT NULL,
  p_min_similarity  FLOAT DEFAULT 0.25
)
RETURNS TABLE (
  id                UUID,
  vendor_name       TEXT,
  invoice_number    TEXT,
  invoice_date      DATE,
  currency          TEXT,
  subtotal          NUMERIC,
  tax_amount        NUMERIC,
  total_amount      NUMERIC,
  category          TEXT,
  executive_summary TEXT,
  pdf_storage_path  TEXT,
  similarity        FLOAT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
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
    i.pdf_storage_path,
    1 - (i.embedding <=> p_query_embedding) AS similarity
  FROM public.invoices i
  WHERE i.user_id = p_user_id
    AND i.embedding IS NOT NULL
    AND (p_start_date IS NULL OR i.invoice_date >= p_start_date)
    AND (p_end_date   IS NULL OR i.invoice_date <= p_end_date)
    AND (p_category   IS NULL OR i.category = p_category)
    AND (1 - (i.embedding <=> p_query_embedding)) >= p_min_similarity
  ORDER BY i.embedding <=> p_query_embedding
  LIMIT GREATEST(1, LEAST(p_match_count, 50));
$$;

-- 11. Owner Telemetry RPCs (used by /api/admin/overview)
CREATE OR REPLACE FUNCTION public.get_owner_platform_telemetry()
RETURNS TABLE (
  total_users          BIGINT,
  active_users_7d      BIGINT,
  total_invoices       BIGINT,
  total_storage_bytes  BIGINT,
  total_ai_tokens      BIGINT,
  total_ai_calls       BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (SELECT COUNT(*)::BIGINT FROM public.profiles) AS total_users,
    (SELECT COUNT(*)::BIGINT FROM public.profiles WHERE last_active_at >= NOW() - INTERVAL '7 days') AS active_users_7d,
    (SELECT COUNT(*)::BIGINT FROM public.invoices) AS total_invoices,
    (SELECT COALESCE(SUM(file_size_bytes), 0)::BIGINT FROM public.invoices) AS total_storage_bytes,
    (SELECT COALESCE(SUM(total_tokens), 0)::BIGINT FROM public.ai_usage_logs) AS total_ai_tokens,
    (SELECT COUNT(*)::BIGINT FROM public.ai_usage_logs) AS total_ai_calls;
$$;

CREATE OR REPLACE FUNCTION public.get_owner_user_metrics()
RETURNS TABLE (
  id                   UUID,
  email                TEXT,
  username             TEXT,
  full_name            TEXT,
  whatsapp_number      TEXT,
  role                 public.user_role,
  is_allowed           BOOLEAN,
  onboarding_completed BOOLEAN,
  storage_quota_bytes  BIGINT,
  created_at           TIMESTAMPTZ,
  last_active_at       TIMESTAMPTZ,
  invoice_count        BIGINT,
  storage_used_bytes   BIGINT,
  ai_calls_count       BIGINT,
  ai_tokens_used       BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.email,
    p.username,
    p.full_name,
    p.whatsapp_number,
    p.role,
    p.is_allowed,
    p.onboarding_completed,
    p.storage_quota_bytes,
    p.created_at,
    p.last_active_at,
    COALESCE(inv.invoice_count, 0)::BIGINT AS invoice_count,
    COALESCE(inv.storage_used_bytes, 0)::BIGINT AS storage_used_bytes,
    COALESCE(ai.ai_calls_count, 0)::BIGINT AS ai_calls_count,
    COALESCE(ai.ai_tokens_used, 0)::BIGINT AS ai_tokens_used
  FROM public.profiles p
  LEFT JOIN (
    SELECT
      user_id,
      COUNT(*)::BIGINT AS invoice_count,
      COALESCE(SUM(file_size_bytes), 0)::BIGINT AS storage_used_bytes
    FROM public.invoices
    GROUP BY user_id
  ) inv ON inv.user_id = p.id
  LEFT JOIN (
    SELECT
      user_id,
      COUNT(*)::BIGINT AS ai_calls_count,
      COALESCE(SUM(total_tokens), 0)::BIGINT AS ai_tokens_used
    FROM public.ai_usage_logs
    GROUP BY user_id
  ) ai ON ai.user_id = p.id
  ORDER BY p.created_at DESC;
$$;

-- 12. Private Supabase Storage Bucket: "invoices"
-- Path convention: invoices/{user_id}/{invoice_id}.pdf
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'invoices',
  'invoices',
  FALSE,
  26214400, -- 25 MB max per normalized PDF
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS policies
DROP POLICY IF EXISTS "Users upload own invoice PDFs" ON storage.objects;
CREATE POLICY "Users upload own invoice PDFs"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'invoices'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.is_user_allowed(auth.uid())
  );

DROP POLICY IF EXISTS "Users read own invoice PDFs" ON storage.objects;
CREATE POLICY "Users read own invoice PDFs"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'invoices'
    AND (
      ((storage.foldername(name))[1] = auth.uid()::text AND public.is_user_allowed(auth.uid()))
      OR public.is_owner(auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users delete own invoice PDFs" ON storage.objects;
CREATE POLICY "Users delete own invoice PDFs"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'invoices'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.is_user_allowed(auth.uid())
  );
