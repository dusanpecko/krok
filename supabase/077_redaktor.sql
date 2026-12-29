-- 077: Rola Redaktor – píše a upravuje články na dcza.sk (Web diecézy → Aktuality).
-- Nové oprávnenie edit_diocese_posts (len články + obrázky k nim); manage_diocese_web
-- naďalej znamená celý web diecézy (časopis, galéria, kontakty, kategórie článkov…).
-- Nové oprávnenie manage_krok_web: obsah webu mojkrok.sk (aktuality, podporené projekty,
-- na stiahnutie, sponzori) – doteraz ho mohol upravovať ktokoľvek s akoukoľvek rolou.

INSERT INTO public.permissions (id, name, description) VALUES
  ('edit_diocese_posts', 'Články webu diecézy', 'Pridávanie a úprava článkov (aktualít) na dcza.sk'),
  ('manage_krok_web', 'Obsah webu KROK', 'Aktuality, podporené projekty, na stiahnutie a sponzori na mojkrok.sk')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.roles (id, name, description)
VALUES ('redaktor', 'Redaktor', 'Pridáva a upravuje články na webe diecézy dcza.sk')
ON CONFLICT (id) DO NOTHING;

-- Kto spravuje celý web diecézy, smie aj články
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT role_id, 'edit_diocese_posts' FROM public.role_permissions WHERE permission_id = 'manage_diocese_web'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id) VALUES
  ('redaktor', 'edit_diocese_posts'),
  ('administrator', 'edit_diocese_posts'),
  ('administrator', 'manage_krok_web')
ON CONFLICT DO NOTHING;
