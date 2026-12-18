-- 080: Biskupská vysviacka (episkopát) v registri kňazov – záložka „Svätenia a ŽD“.
-- Rovnako ako diakonát / presbyterát: dátum, miesto, hlavný svätiteľ; navyše spolusvätitelia (text).
ALTER TABLE public.clergy
  ADD COLUMN IF NOT EXISTS episcopal_ordination_date DATE,
  ADD COLUMN IF NOT EXISTS episcopal_ordination_place TEXT,
  ADD COLUMN IF NOT EXISTS episcopal_ordination_ordainer_id UUID REFERENCES public.ordainers(id),
  ADD COLUMN IF NOT EXISTS episcopal_coconsecrators TEXT;

COMMENT ON COLUMN public.clergy.episcopal_ordination_date IS 'Biskupská vysviacka – dátum (080)';
COMMENT ON COLUMN public.clergy.episcopal_ordination_ordainer_id IS 'Biskupská vysviacka – hlavný svätiteľ (080)';
COMMENT ON COLUMN public.clergy.episcopal_coconsecrators IS 'Biskupská vysviacka – spolusvätitelia, voľný text (080)';
