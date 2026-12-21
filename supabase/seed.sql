-- =============================================================================
-- FOLIO: Optional Seed Helper
-- Promotes a verified Google account to role = 'owner' manually if needed.
-- Note: The app's /auth/callback route also auto-promotes OWNER_EMAIL on login.
-- =============================================================================

-- Promotes dhanushs0705@gmail.com to role = 'owner' after first Google sign-in:
UPDATE public.profiles
SET role = 'owner', is_allowed = TRUE
WHERE LOWER(email) = LOWER('dhanushs0705@gmail.com');
