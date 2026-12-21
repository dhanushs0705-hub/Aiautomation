-- =============================================================================
-- FOLIO: Migration 0002 — User Plans (Lite / Pro / Max), Credits & Active Users
-- Run this in Supabase SQL Editor after 0001_initial_schema.sql
-- =============================================================================

-- 1. Add plan & credit columns to public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'lite',
  ADD COLUMN IF NOT EXISTS plan_selected BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS credits_limit INTEGER NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS credits_remaining INTEGER NOT NULL DEFAULT 50;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_plan_tier_check
    CHECK (plan_tier IN ('lite', 'pro', 'max'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Replace telemetry RPCs with active-now (15 min) + plan/credit metrics
DROP FUNCTION IF EXISTS public.get_owner_platform_telemetry();
CREATE OR REPLACE FUNCTION public.get_owner_platform_telemetry()
RETURNS TABLE (
  total_users             BIGINT,
  active_now_users        BIGINT,
  active_users_7d         BIGINT,
  total_invoices          BIGINT,
  total_storage_bytes     BIGINT,
  total_ai_tokens         BIGINT,
  total_ai_calls          BIGINT,
  total_credits_remaining BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    (SELECT COUNT(*)::BIGINT FROM public.profiles) AS total_users,
    (SELECT COUNT(*)::BIGINT FROM public.profiles WHERE last_active_at >= NOW() - INTERVAL '15 minutes') AS active_now_users,
    (SELECT COUNT(*)::BIGINT FROM public.profiles WHERE last_active_at >= NOW() - INTERVAL '7 days') AS active_users_7d,
    (SELECT COUNT(*)::BIGINT FROM public.invoices) AS total_invoices,
    (SELECT COALESCE(SUM(file_size_bytes), 0)::BIGINT FROM public.invoices) AS total_storage_bytes,
    (SELECT COALESCE(SUM(total_tokens), 0)::BIGINT FROM public.ai_usage_logs) AS total_ai_tokens,
    (SELECT COUNT(*)::BIGINT FROM public.ai_usage_logs) AS total_ai_calls,
    (SELECT COALESCE(SUM(credits_remaining), 0)::BIGINT FROM public.profiles) AS total_credits_remaining;
$$;

DROP FUNCTION IF EXISTS public.get_owner_user_metrics();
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
  plan_tier            TEXT,
  plan_selected        BOOLEAN,
  credits_limit        INTEGER,
  credits_remaining    INTEGER,
  storage_quota_bytes  BIGINT,
  created_at           TIMESTAMPTZ,
  last_active_at       TIMESTAMPTZ,
  is_online            BOOLEAN,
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
    p.plan_tier,
    p.plan_selected,
    p.credits_limit,
    p.credits_remaining,
    p.storage_quota_bytes,
    p.created_at,
    p.last_active_at,
    (p.last_active_at >= NOW() - INTERVAL '15 minutes') AS is_online,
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
  ORDER BY p.last_active_at DESC;
$$;

-- 3. Reload PostgREST schema cache so new columns are immediately visible
NOTIFY pgrst, 'reload schema';
