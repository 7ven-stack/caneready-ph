-- Fresh databases only. Existing databases use the final hardening migration.
BEGIN;

CREATE TABLE IF NOT EXISTS public.farm_lots (
  id varchar(32) PRIMARY KEY,
  hacienda varchar(120) NOT NULL,
  planter varchar(120) NOT NULL,
  sector varchar(80) NOT NULL,
  variety varchar(80) NOT NULL,
  crop_class varchar(40) NOT NULL,
  area_ha numeric(6,2) NOT NULL,
  expected_tc_ha numeric(6,2) DEFAULT 75,
  planting_date date NOT NULL,
  crop_age_months numeric(4,1) NOT NULL,
  top_brix numeric(4,1) NOT NULL,
  bottom_brix numeric(4,1) NOT NULL,
  soil_moisture varchar(60) DEFAULT 'Optimal (18%)',
  last_sampled date NOT NULL,
  svg_points text,
  label_pos jsonb,
  dispatch jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.brix_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id varchar(32) NOT NULL REFERENCES public.farm_lots(id) ON DELETE CASCADE,
  top_brix numeric(4,1) NOT NULL,
  bottom_brix numeric(4,1) NOT NULL,
  sampled_at date NOT NULL DEFAULT current_date,
  sampled_by varchar(120) NOT NULL DEFAULT 'Field Officer',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.farm_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brix_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.farm_lots, public.brix_samples FROM PUBLIC, anon, authenticated;

-- Keep intermediate legacy grants closed until all policies are installed.
CREATE POLICY "Bootstrap blocks farm lot access"
  ON public.farm_lots AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);
CREATE POLICY "Bootstrap blocks Brix sample access"
  ON public.brix_samples AS RESTRICTIVE FOR ALL USING (false) WITH CHECK (false);

COMMIT;
