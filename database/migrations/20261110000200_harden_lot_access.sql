BEGIN;

ALTER TABLE public.farm_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brix_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.farm_lots, public.brix_samples FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_lots, public.brix_samples TO authenticated;

DROP POLICY IF EXISTS "Allow public delete access" ON public.farm_lots;
DROP POLICY IF EXISTS "Allow public read brix_samples" ON public.brix_samples;
DROP POLICY IF EXISTS "Allow public insert brix_samples" ON public.brix_samples;
DROP POLICY IF EXISTS "Allow public update brix_samples" ON public.brix_samples;
DROP POLICY IF EXISTS "Allow public delete brix_samples" ON public.brix_samples;

-- The hosted project retains this legacy SELECT policy. Fresh installs use
-- the authenticated-only SELECT policy created by migration 002.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'farm_lots'
      AND policyname = 'Allow public read access'
  ) THEN
    ALTER POLICY "Allow public read access" ON public.farm_lots TO authenticated;
  END IF;
END;
$$;

ALTER POLICY "Farm lot inserts require an editor" ON public.farm_lots TO authenticated;
ALTER POLICY "Farm lot updates require an editor" ON public.farm_lots TO authenticated;
ALTER POLICY "Farm lot deletes require an editor" ON public.farm_lots TO authenticated;
ALTER POLICY "Brix sample inserts require an editor" ON public.brix_samples TO authenticated;
ALTER POLICY "Brix sample updates require an editor" ON public.brix_samples TO authenticated;
ALTER POLICY "Brix sample deletes require an editor" ON public.brix_samples TO authenticated;

-- Existing restrictive policies still apply. Legacy permissive policies can
-- never grant access to anonymous sessions or give viewers write privileges.
CREATE POLICY "Farm lots require an identified user"
  ON public.farm_lots AS RESTRICTIVE FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true')
  WITH CHECK (auth.uid() IS NOT NULL AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true');
CREATE POLICY "Brix samples require an identified user"
  ON public.brix_samples AS RESTRICTIVE FOR ALL TO authenticated
  USING (auth.uid() IS NOT NULL AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true')
  WITH CHECK (auth.uid() IS NOT NULL AND auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true');

-- Migration 002 already restricts all three writes to editors.
CREATE POLICY "Editors can manage Brix samples"
  ON public.brix_samples TO authenticated
  USING (public.can_edit_farm_lots()) WITH CHECK (public.can_edit_farm_lots());

DROP POLICY IF EXISTS "Bootstrap blocks farm lot access" ON public.farm_lots;
DROP POLICY IF EXISTS "Bootstrap blocks Brix sample access" ON public.brix_samples;

COMMIT;
