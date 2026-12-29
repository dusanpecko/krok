-- 081: Ročný výkaz farností – Dáta pre Annuario Pontificio a Ročný výkaz o Cirkvi pre MK SR.
-- Farár / administrátor (parish_users.role = 'admin') vyplní výkaz v kňazskej zóne, úrad ho overí.
-- Priebeh: draft (rozpracovaný) → submitted (odoslaný, farár ho ešte môže meniť) → verified (prijatý, zamknutý).
--          submitted → returned (vrátený na opravu) → submitted …
--          verified + žiadosť o odomknutie → returned → submitted …
-- Otázky sú v kóde (app/src/lib/annual-report/questions.ts), odpovede v answers (JSONB).
-- Čítanie aj zápis len cez server (service role) – tabuľky nemajú žiadnu RLS politiku.

-- 1. Ročníky ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_report_rounds (
  year INT PRIMARY KEY CHECK (year BETWEEN 2000 AND 2100),
  deadline DATE NOT NULL,
  -- preview = vidia len preview_users (skúšanie); open = vypĺňajú farnosti; closed = len na čítanie
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'open', 'closed')),
  preview_users UUID[] NOT NULL DEFAULT '{}',
  opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Výkazy – jeden na farnosť a rok --------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year INT NOT NULL REFERENCES public.annual_report_rounds(year) ON DELETE RESTRICT,
  parish_id UUID NOT NULL REFERENCES public.parishes(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'returned', 'verified')),
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  original JSONB,                             -- pôvodné znenie odpovedí pri importe („cca 150“)
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'import')),
  version INT NOT NULL DEFAULT 1,             -- zvyšuje sa pri každom zápise (súbežné úpravy)
  submitted_at TIMESTAMPTZ,
  submitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_name TEXT,
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_name TEXT,
  review_note TEXT,                           -- prečo je výkaz vrátený na opravu
  unlock_requested_at TIMESTAMPTZ,
  unlock_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (year, parish_id)
);
CREATE INDEX IF NOT EXISTS idx_annual_reports_parish ON public.annual_reports (parish_id, year DESC);

-- 3. História -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_report_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES public.annual_reports(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name TEXT,
  action TEXT NOT NULL,                       -- submit | resubmit | verify | return | unlock_request | unlock | unlock_reject | admin_update | import
  note TEXT,
  changes JSONB,                              -- { otázka: [pred, po] }
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_annual_report_log_report ON public.annual_report_log (report_id, created_at DESC);

ALTER TABLE public.annual_report_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annual_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.annual_report_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.annual_report_rounds, public.annual_reports, public.annual_report_log FROM anon, authenticated;
GRANT ALL ON public.annual_report_rounds, public.annual_reports, public.annual_report_log TO service_role;

-- 4. Oprávnenie pre úrad ----------------------------------------------------------
INSERT INTO public.permissions (id, name, description) VALUES
  ('manage_annual_reports', 'Ročný výkaz farností', 'Kontrola, overenie a export výkazov pre Annuario Pontificio a MK SR')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.role_permissions (role_id, permission_id) VALUES ('administrator', 'manage_annual_reports')
ON CONFLICT DO NOTHING;

-- 5. Ročníky 2025 (import z Google formulára) a 2026 – zatiaľ len v náhľade pre dvoch administrátorov
INSERT INTO public.annual_report_rounds (year, deadline, status, preview_users)
SELECT y.year, y.deadline, 'preview',
       COALESCE((SELECT array_agg(u.id) FROM auth.users u WHERE lower(u.email) IN ('dusan@pecko.me', 'juraj.malobicky@dcza.sk')), '{}')
FROM (VALUES (2025, DATE '2026-01-15'), (2026, DATE '2027-01-15')) AS y(year, deadline)
ON CONFLICT (year) DO NOTHING;

-- 6. Pripomienka farnostiam bez odoslaného výkazu (posiela sa len ručne z administrácie)
INSERT INTO public.email_templates (template_key, name, description, category, subject, body, available_variables, from_email, from_name, is_active)
SELECT 'annual_report_reminder',
       'Pripomienka ročného výkazu farnosti',
       'Farárovi / administrátorovi, ktorého farnosť ešte neodoslala ročný výkaz. Posiela sa ručne z administrácie.',
       'diocese',
       'Ročný výkaz za rok {{year}} – {{parish_name}}',
       $b$<p>Dobrý deň,</p>
<p>prosíme Vás o vyplnenie dotazníka <strong>Dáta pre Annuario Pontificio a Ročný výkaz o Cirkvi a náboženskej spoločnosti pre MK SR za rok {{year}}</strong> pre <strong>{{parish_name}}</strong>.</p>
<p>Termín: <strong>{{deadline}}</strong></p>
<p>Dotazník nájdete v kňazskej zóne po prihlásení diecéznym účtom. Údaje, ktoré sa menia zriedka (kostoly, vykurovanie…), sú predvyplnené z minulého roka.</p>
<p><a href="{{form_url}}">Vyplniť dotazník</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
       '["{{year}}", "{{parish_name}}", "{{deadline}}", "{{form_url}}", "{{site_url}}"]'::jsonb,
       t.from_email, t.from_name, true
FROM public.email_templates t WHERE t.template_key = 'parish_access_clergy_granted'
ON CONFLICT (template_key) DO NOTHING;
