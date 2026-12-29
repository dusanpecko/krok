-- 083: Tlačivá pre kňazov s potvrdením cez Google – prvé: sv. omše na úmysel ordinára 2027.
-- Kňaz v kňazskej zóne prečíta list a potvrdí ho novým prihlásením cez Google (@dcza.sk);
-- uloží sa kto, kedy, ktorým účtom a presné znenie listu. Papierovú návratku zapíše úrad.
-- Zoznam kňazov sa importuje skriptom app/scripts/import-umysly-2027.ts (nie je v migrácii – osobné údaje).

CREATE TABLE IF NOT EXISTS public.clergy_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,                          -- mass_intentions
  year INT NOT NULL,
  title TEXT NOT NULL,
  letter_date DATE NOT NULL,
  signed_by TEXT NOT NULL,
  deadline DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'open', 'closed')),
  preview_users UUID[] NOT NULL DEFAULT '{}',  -- kto vidí tlačivo v náhľade
  variants JSONB NOT NULL,                     -- { farar: { label, ref_no, count, letter, pledge }, … }
  ask_fulfilment BOOLEAN NOT NULL DEFAULT false, -- na konci roka žiadať aj potvrdenie o odslúžení
  opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.clergy_form_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES public.clergy_forms(id) ON DELETE CASCADE,
  clergy_id UUID REFERENCES public.clergy(id) ON DELETE RESTRICT,
  test_user UUID REFERENCES auth.users(id) ON DELETE CASCADE, -- skúšobný príjemca v náhľade
  variant TEXT NOT NULL,
  full_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  salutation TEXT NOT NULL DEFAULT '',
  role_text TEXT,
  parish_text TEXT,
  deanery_text TEXT,
  invited_at TIMESTAMPTZ,
  reminded_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  confirmed_via TEXT CHECK (confirmed_via IN ('google', 'paper')),
  confirmed_email TEXT,
  google_sub TEXT,
  document JSONB,                              -- presné znenie, ktoré kňaz potvrdil
  document_hash TEXT,                          -- SHA-256 znenia
  fulfilled_at TIMESTAMPTZ,
  fulfilled_via TEXT CHECK (fulfilled_via IN ('google', 'paper')),
  fulfilled_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((clergy_id IS NULL) <> (test_user IS NULL)),
  CHECK ((confirmed_at IS NULL) = (confirmed_via IS NULL)),
  UNIQUE (form_id, clergy_id),
  UNIQUE (form_id, test_user)
);
CREATE INDEX IF NOT EXISTS idx_clergy_form_recipients_clergy ON public.clergy_form_recipients (clergy_id);

-- Súkromný zoznam dátumov odslúžených omší: aplikácia ho ukazuje len kňazovi, úradu nie
CREATE TABLE IF NOT EXISTS public.clergy_form_dates (
  recipient_id UUID NOT NULL REFERENCES public.clergy_form_recipients(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL,
  served_on DATE NOT NULL,
  PRIMARY KEY (recipient_id, position)
);

CREATE TABLE IF NOT EXISTS public.clergy_form_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES public.clergy_forms(id) ON DELETE CASCADE,
  recipient_id UUID REFERENCES public.clergy_form_recipients(id) ON DELETE SET NULL,
  recipient_name TEXT,
  action TEXT NOT NULL,                        -- confirm | fulfil | paper | cancel | add | remove | open | settings
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_clergy_form_log_form ON public.clergy_form_log (form_id, created_at DESC);

ALTER TABLE public.clergy_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clergy_form_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clergy_form_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clergy_form_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clergy_forms, public.clergy_form_recipients, public.clergy_form_dates, public.clergy_form_log FROM anon, authenticated;
GRANT ALL ON public.clergy_forms, public.clergy_form_recipients, public.clergy_form_dates, public.clergy_form_log TO service_role;

INSERT INTO public.permissions (id, name, description) VALUES
  ('manage_clergy_forms', 'Tlačivá pre kňazov', 'Listy na potvrdenie (úmysly ordinára): zoznam, návratky, pripomienky a export')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.role_permissions (role_id, permission_id) VALUES ('administrator', 'manage_clergy_forms')
ON CONFLICT DO NOTHING;

INSERT INTO public.clergy_forms (slug, kind, year, title, letter_date, signed_by, deadline, preview_users, variants)
SELECT 'umysly-2027', 'mass_intentions', 2027, 'Sväté omše na úmysel ordinára v roku 2027', DATE '2026-12-29', 'Peter Beňo, žilinský biskup', DATE '2027-01-31',
       COALESCE((SELECT array_agg(u.id) FROM auth.users u WHERE lower(u.email) IN ('dusan@pecko.me', 'juraj.malobicky@dcza.sk')), '{}'),
       $j${
 "farar": {
  "label": "Farári a administrátori",
  "ref_no": "726/2026-1",
  "count": 20,
  "letter": "Veľadôstojný pán,\n\nposielam Vám list so žiadosťou o odslúženie {{pocet}} svätých omší na úmysel ordinára v roku {{rok}}. Prosím, potvrďte do {{termin}} v kňazskej zóne, že toto moje rozhodnutie beriete na vedomie a že sa zaväzujete zadosťučiniť tejto povinnosti. Ak nemôžete potvrdiť elektronicky, podpísanú návratku odovzdajte dekanovi Vášho dekanátu na kňazskej rekolekcii v januári {{rok}} alebo ju doručte na biskupský úrad. Sväté omše, prosím, odslúžte v ľubovoľný deň roka.\n\nZa túto Vašu službu úprimne ďakujem.",
  "pledge": "Beriem na vedomie rozhodnutie žilinského biskupa o svätých omšiach na úmysel ordinára a zaväzujem sa do konca roka {{rok}} odslúžiť {{pocet}} svätých omší na úmysel ordinára."
 },
 "kaplan": {
  "label": "Kapláni",
  "ref_no": "726/2026-2",
  "count": 10,
  "letter": "Dôstojný pán,\n\nposielam Vám list so žiadosťou o odslúženie {{pocet}} svätých omší na úmysel ordinára v roku {{rok}}. Prosím, potvrďte do {{termin}} v kňazskej zóne, že toto moje rozhodnutie beriete na vedomie a že sa zaväzujete zadosťučiniť tejto povinnosti. Ak nemôžete potvrdiť elektronicky, podpísanú návratku odovzdajte dekanovi Vášho dekanátu na kňazskej rekolekcii v januári {{rok}} alebo ju doručte na biskupský úrad. Sväté omše, prosím, odslúžte v ľubovoľný deň roka.\n\nZa túto Vašu službu úprimne ďakujem.",
  "pledge": "Beriem na vedomie rozhodnutie žilinského biskupa o svätých omšiach na úmysel ordinára a zaväzujem sa do konca roka {{rok}} odslúžiť {{pocet}} svätých omší na úmysel ordinára."
 }
}$j$::jsonb
ON CONFLICT (slug) DO NOTHING;

-- Skúšobní príjemcovia pre náhľad (jeden list farára, jeden kaplána)
INSERT INTO public.clergy_form_recipients (form_id, test_user, variant, full_name, last_name, salutation, role_text, parish_text)
SELECT f.id, u.id, CASE WHEN lower(u.email) = 'dusan@pecko.me' THEN 'farar' ELSE 'kaplan' END, 'Skúšobný príjemca', 'Skúšobný', 'Vdp.', 'skúška', 'Moja farnosť'
FROM public.clergy_forms f JOIN auth.users u ON u.id = ANY (f.preview_users)
WHERE f.slug = 'umysly-2027' AND f.status = 'preview'
ON CONFLICT DO NOTHING;

INSERT INTO public.email_templates (template_key, name, description, category, subject, body, available_variables, from_email, from_name, is_active)
SELECT n.k, n.name, n.description, 'diocese', n.subject, n.body, '["{{salutation}}", "{{full_name}}", "{{form_title}}", "{{deadline}}", "{{email}}", "{{form_url}}", "{{statement}}", "{{confirmed_at}}", "{{site_url}}"]'::jsonb, t.from_email, t.from_name, true
FROM (VALUES
  ('clergy_form_invite', 'Tlačivo pre kňazov – výzva na potvrdenie', 'Kňazovi, ktorý má v kňazskej zóne potvrdiť list (napr. úmysly ordinára). Posiela sa ručne z administrácie.', '{{form_title}} – prosíme o potvrdenie',
   $b$<p>{{salutation}} {{full_name}},</p>
<p>v kňazskej zóne máte pripravený list <strong>{{form_title}}</strong>. Prosíme Vás o jeho potvrdenie do <strong>{{deadline}}</strong>.</p>
<p><strong>Ako potvrdiť:</strong> prihláste sa diecéznym účtom Google <strong>{{email}}</strong>, prečítajte si list a kliknite na „Potvrdiť cez Google“. Papierovú návratku potom už neposielajte.</p>
<p><a href="{{form_url}}">Otvoriť list</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$),
  ('clergy_form_reminder', 'Tlačivo pre kňazov – pripomienka', 'Kňazovi, ktorý list ešte nepotvrdil. Posiela sa ručne z administrácie.', 'Pripomienka: {{form_title}}',
   $b$<p>{{salutation}} {{full_name}},</p>
<p>zatiaľ nemáme Vaše potvrdenie listu <strong>{{form_title}}</strong>. Prosíme Vás oň do <strong>{{deadline}}</strong>.</p>
<p>Prihláste sa diecéznym účtom Google <strong>{{email}}</strong>. Ak ste už odovzdali papierovú návratku, túto správu považujte za bezpredmetnú.</p>
<p><a href="{{form_url}}">Otvoriť list</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$),
  ('clergy_form_confirmed', 'Tlačivo pre kňazov – kópia potvrdenia', 'Kňazovi hneď po potvrdení cez Google: čo a kedy potvrdil.', 'Potvrdené: {{form_title}}',
   $b$<p>{{salutation}} {{full_name}},</p>
<p>ďakujeme, prijali sme Vaše potvrdenie:</p>
<blockquote>{{statement}}</blockquote>
<p>Potvrdené: <strong>{{confirmed_at}}</strong>, účtom Google {{email}}</p>
<p><a href="{{form_url}}">Zobraziť list</a></p>
<p>Ak ste toto potvrdenie neurobili Vy, oznámte to, prosím, biskupskému úradu.</p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$)
) AS n(k, name, description, subject, body)
JOIN public.email_templates t ON t.template_key = 'annual_report_reminder'
ON CONFLICT (template_key) DO NOTHING;
