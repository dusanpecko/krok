-- 082: E-maily k ročnému výkazu farností (081).
-- Farárovi: potvrdenie s odpoveďami, vrátenie, prijatie, odomknutie, zamietnutie žiadosti.
-- Úradu (notify_emails ročníka): nový výkaz, opravený výkaz so zoznamom zmien, žiadosť o odomknutie.
-- Texty sa dajú upraviť alebo vypnúť v administrácii → E-mailové šablóny.

-- 1. Kam chodia upozornenia úradu (upraviteľné v Ročný výkaz → Nastavenie ročníka)
ALTER TABLE public.annual_report_rounds ADD COLUMN IF NOT EXISTS notify_emails TEXT[] NOT NULL DEFAULT '{}';
UPDATE public.annual_report_rounds SET notify_emails = ARRAY['dusan@pecko.me', 'juraj.malobicky@dcza.sk'] WHERE notify_emails = '{}';

-- 2. Naposledy odoslaná verzia – pri oprave vráteného výkazu vidno, čo farár zmenil
ALTER TABLE public.annual_reports ADD COLUMN IF NOT EXISTS submitted_answers JSONB;
UPDATE public.annual_reports SET submitted_answers = answers WHERE submitted_answers IS NULL AND status IN ('submitted', 'verified');

-- 3. Šablóny
INSERT INTO public.email_templates (template_key, name, description, category, subject, body, available_variables, from_email, from_name, is_active)
SELECT n.template_key, n.name, n.description, 'diocese', n.subject, n.body, n.vars, t.from_email, t.from_name, true
FROM (VALUES
  ('annual_report_submitted', 'Ročný výkaz – potvrdenie odoslania s odpoveďami',
   'Farárovi po odoslaní výkazu alebo jeho opravy: časová pečiatka a zoznam vyplnených údajov.',
   'Ročný výkaz za rok {{year}} – {{#corrected}}oprava odoslaná{{/corrected}}{{^corrected}}odoslaný{{/corrected}} ({{parish_name}})',
   $b$<p>Dobrý deň,</p>
<p>ďakujeme, ročný výkaz farnosti <strong>{{parish_name}}</strong> za rok <strong>{{year}}</strong> sme prijali na kontrolu.{{#corrected}} Ide o opravenú verziu.{{/corrected}}</p>
<p>Odoslané: <strong>{{submitted_at}}</strong>, {{submitted_by}}</p>
<p>Kým výkaz biskupský úrad neprijme, môžete ho ešte upraviť:</p>
<p><a href="{{form_url}}">Otvoriť výkaz</a></p>
<p><strong>Vyplnené údaje:</strong></p>
{{{answers_html}}}
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
   '["{{parish_name}}", "{{year}}", "{{submitted_at}}", "{{submitted_by}}", "{{form_url}}", "{{{answers_html}}}", "{{#corrected}}", "{{site_url}}"]'::jsonb),
  ('annual_report_returned', 'Ročný výkaz – vrátený na opravu',
   'Farárovi, keď úrad vráti odoslaný výkaz na opravu.',
   'Ročný výkaz za rok {{year}} treba opraviť ({{parish_name}})',
   $b$<p>Dobrý deň,</p>
<p>ročný výkaz farnosti <strong>{{parish_name}}</strong> za rok <strong>{{year}}</strong> sme skontrolovali a prosíme Vás o opravu:</p>
<blockquote>{{note}}</blockquote>
<p>Vaše odpovede ostali uložené. Upravte potrebné údaje a výkaz znova odošlite.</p>
<p><a href="{{form_url}}">Opraviť výkaz</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
   '["{{parish_name}}", "{{year}}", "{{note}}", "{{form_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_verified', 'Ročný výkaz – prijatý',
   'Farárovi, keď úrad výkaz overí a prijme (výkaz sa zamkne).',
   'Ročný výkaz za rok {{year}} je prijatý ({{parish_name}})',
   $b$<p>Dobrý deň,</p>
<p>ročný výkaz farnosti <strong>{{parish_name}}</strong> za rok <strong>{{year}}</strong> sme overili a prijali. Ďakujeme za vyplnenie.</p>
<p>Výkaz je teraz zamknutý. Ak v ňom nájdete chybu, požiadajte o odomknutie priamo pri výkaze.</p>
<p><a href="{{form_url}}">Zobraziť výkaz</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
   '["{{parish_name}}", "{{year}}", "{{form_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_unlocked', 'Ročný výkaz – odomknutý',
   'Farárovi, keď úrad odomkne už prijatý výkaz (na žiadosť alebo z vlastného podnetu).',
   'Ročný výkaz za rok {{year}} je odomknutý ({{parish_name}})',
   $b$<p>Dobrý deň,</p>
<p>ročný výkaz farnosti <strong>{{parish_name}}</strong> za rok <strong>{{year}}</strong> sme odomkli, môžete ho opraviť.</p>
<blockquote>{{note}}</blockquote>
<p>Po oprave ho, prosím, <strong>znova odošlite</strong> – inak ostane neodovzdaný.</p>
<p><a href="{{form_url}}">Opraviť výkaz</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
   '["{{parish_name}}", "{{year}}", "{{note}}", "{{form_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_unlock_rejected', 'Ročný výkaz – žiadosť o odomknutie zamietnutá',
   'Farárovi, keď úrad zamietne žiadosť o odomknutie.',
   'Ročný výkaz za rok {{year}} – žiadosť o odomknutie ({{parish_name}})',
   $b$<p>Dobrý deň,</p>
<p>ročný výkaz farnosti <strong>{{parish_name}}</strong> za rok <strong>{{year}}</strong> ostáva prijatý a zamknutý. Žiadosti o odomknutie sme nevyhoveli:</p>
<blockquote>{{note}}</blockquote>
<p><a href="{{form_url}}">Zobraziť výkaz</a></p>
<p>S pozdravom</p>
<p>Žilinská diecéza<br>Jána Kalinčiaka 1<br>010 01 Žilina</p>$b$,
   '["{{parish_name}}", "{{year}}", "{{note}}", "{{form_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_office_submitted', 'Ročný výkaz – úradu: nový výkaz',
   'Úradu, keď farnosť prvý raz odošle výkaz. Ak ich chodí priveľa, šablónu vypnite.',
   'Nový ročný výkaz {{year}}: {{parish_name}}',
   $b$<p>{{parish_name}} odoslala ročný výkaz za rok {{year}}.</p>
<p>Odoslané: <strong>{{submitted_at}}</strong>, {{submitted_by}}</p>
<p><a href="{{review_url}}">Skontrolovať výkaz</a></p>
$b$,
   '["{{parish_name}}", "{{year}}", "{{submitted_at}}", "{{submitted_by}}", "{{review_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_office_corrected', 'Ročný výkaz – úradu: opravený výkaz',
   'Úradu, keď farnosť odošle opravený výkaz; obsahuje zoznam zmien.',
   'Opravený ročný výkaz {{year}}: {{parish_name}}',
   $b$<p>{{parish_name}} odoslala opravený ročný výkaz za rok {{year}}.</p>
<p>Odoslané: <strong>{{submitted_at}}</strong>, {{submitted_by}}</p>
{{#has_changes}}<p><strong>Čo sa zmenilo:</strong></p>
{{{changes_html}}}{{/has_changes}}
{{#unchanged}}<p>Oproti predchádzajúcej verzii sa údaje nezmenili.</p>{{/unchanged}}
<p><a href="{{review_url}}">Skontrolovať výkaz</a></p>
$b$,
   '["{{parish_name}}", "{{year}}", "{{submitted_at}}", "{{submitted_by}}", "{{{changes_html}}}", "{{#has_changes}}", "{{#unchanged}}", "{{review_url}}", "{{site_url}}"]'::jsonb),
  ('annual_report_office_unlock_request', 'Ročný výkaz – úradu: žiadosť o odomknutie',
   'Úradu, keď farár požiada o odomknutie prijatého výkazu.',
   'Žiadosť o odomknutie výkazu {{year}}: {{parish_name}}',
   $b$<p>{{submitted_by}} žiada o odomknutie ročného výkazu farnosti <strong>{{parish_name}}</strong> za rok {{year}}:</p>
<blockquote>{{note}}</blockquote>
<p><a href="{{review_url}}">Posúdiť žiadosť</a></p>
$b$,
   '["{{parish_name}}", "{{year}}", "{{note}}", "{{submitted_by}}", "{{review_url}}", "{{site_url}}"]'::jsonb)
) AS n(template_key, name, description, subject, body, vars)
JOIN public.email_templates t ON t.template_key = 'annual_report_reminder'
ON CONFLICT (template_key) DO NOTHING;
