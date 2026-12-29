-- 079: Zámok úprav článkov dcza.sk – kým jeden redaktor článok upravuje, druhý ho
-- neotvorí na úpravu (len s upozornením, kto ho drží). Zámok obnovuje editor každých 30 s;
-- po 90 s bez obnovenia (zatvorená karta) vyprší sám.
ALTER TABLE public.diocese_posts
  ADD COLUMN IF NOT EXISTS locked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

COMMENT ON COLUMN public.diocese_posts.locked_by IS 'Kto článok práve upravuje (zámok editora, 079)';
COMMENT ON COLUMN public.diocese_posts.locked_at IS 'Posledné obnovenie zámku; staršie ako 90 s = voľné';
