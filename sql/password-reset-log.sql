-- Password resets by owners and SLAB admins (website portal, admin pages and the app's Owner view).
-- Written only by the server (service role) from src/utils/users/accounts.ts setAccountPassword.
-- Owners can read their own company's resets; SLAB admins can read all. Nobody can change or delete a row.

BEGIN;

CREATE TABLE IF NOT EXISTS public.password_reset_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role  TEXT NOT NULL,
  target_id   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  target_role TEXT,
  company_id  UUID REFERENCES public.companies(id) ON DELETE SET NULL,
  via         TEXT NOT NULL DEFAULT 'web' CHECK (via IN ('web', 'app')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_log_company_idx ON public.password_reset_log (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS password_reset_log_target_idx ON public.password_reset_log (target_id, created_at DESC);

ALTER TABLE public.password_reset_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "password_reset_log read" ON public.password_reset_log;
CREATE POLICY "password_reset_log read" ON public.password_reset_log
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles p
      WHERE p.id = auth.uid()
        AND (p.role = 'super_admin' OR (p.role = 'company_admin' AND p.company_id = password_reset_log.company_id))
    )
  );

-- No insert/update/delete policies: only the service role writes
REVOKE INSERT, UPDATE, DELETE ON public.password_reset_log FROM anon, authenticated;

COMMIT;
