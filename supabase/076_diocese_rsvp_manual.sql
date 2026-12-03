-- 076: Podujatia – prihlášku môže zapísať aj sekretariát (napr. keď niekto zavolá), aj bez e-mailu.
-- source: web = odoslal pozvaný sám, admin = zapísal sekretariát v admine.

ALTER TABLE public.diocese_rsvp_responses ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.diocese_rsvp_responses ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'admin'));
