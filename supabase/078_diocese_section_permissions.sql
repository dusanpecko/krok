-- 078: Oprávnenia po sekciách webu diecézy – aby sa diecézne roly dali skladať po sekciách.
-- Redaktor: aktuality + Naša Žilinská diecéza, galéria, ocenenia, kontakty, podujatia
-- (pridať, upraviť, zmazať). Dokumenty pápežov a kategórie článkov ostávajú na manage_diocese_web.

INSERT INTO public.permissions (id, name, description) VALUES
  ('edit_diocese_magazine', 'Časopis diecézy', 'Naša Žilinská diecéza – čísla časopisu na dcza.sk'),
  ('edit_diocese_gallery', 'Galéria diecézy', 'Albumy a fotografie na dcza.sk'),
  ('edit_diocese_awards', 'Ocenenia diecézy', 'Ocenenia na dcza.sk'),
  ('edit_diocese_contacts', 'Kontakty diecézy', 'Kontakty na dcza.sk'),
  ('edit_diocese_events', 'Podujatia diecézy', 'Podujatia, pozvánky a prihlášky na dcza.sk')
ON CONFLICT (id) DO NOTHING;

-- Kto spravuje celý web diecézy, smie všetky sekcie
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT rp.role_id, p.id
FROM public.role_permissions rp
CROSS JOIN (VALUES ('edit_diocese_magazine'), ('edit_diocese_gallery'), ('edit_diocese_awards'), ('edit_diocese_contacts'), ('edit_diocese_events')) AS p(id)
WHERE rp.permission_id = 'manage_diocese_web'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id) VALUES
  ('redaktor', 'edit_diocese_magazine'),
  ('redaktor', 'edit_diocese_gallery'),
  ('redaktor', 'edit_diocese_awards'),
  ('redaktor', 'edit_diocese_contacts'),
  ('redaktor', 'edit_diocese_events')
ON CONFLICT DO NOTHING;
