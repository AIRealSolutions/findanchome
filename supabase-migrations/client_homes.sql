-- Homes our clients own (Client page → "Homes"): the house itself, value updates over time, the people who
-- service it, improvements made, and local government items (planning board, board of adjustment, council)
-- that could affect it. Everything a broker needs to help a past client maintain the home and, one day, sell it.
--   * Staff of the brokerage read and write everything (same rules as the rest of the client database).
--   * Clients never read these tables directly. fanc_my_home() returns only what is theirs and marked shared:
--     no broker notes, no unshared government items.
-- Run after client_database.sql, multi_tenancy.sql and my_home.sql. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.fanc_client_homes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_request_brokerage() REFERENCES public.fanc_brokerages (id),
  client_id UUID NOT NULL REFERENCES public.fanc_clients (id) ON DELETE CASCADE,
  transaction_id UUID REFERENCES public.fanc_client_transactions (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'second_home', 'investment', 'previous')),
  is_primary BOOLEAN NOT NULL DEFAULT false,
  address TEXT NOT NULL,
  city TEXT,
  state TEXT NOT NULL DEFAULT 'NC',
  zip_code TEXT,
  county TEXT,
  jurisdiction TEXT,              -- the town or county whose zoning applies, e.g. 'Oak Island'
  parcel_id TEXT,
  mls_number TEXT,
  listing_url TEXT,
  purchase_date DATE,
  purchase_price NUMERIC(12, 2),
  beds NUMERIC(4, 1),
  baths NUMERIC(4, 1),
  sqft INTEGER,
  lot_acres NUMERIC(10, 3),
  year_built INTEGER,
  flood_zone TEXT,
  hoa_name TEXT,
  estimated_value NUMERIC(12, 2),
  value_as_of DATE,
  value_update_months INTEGER NOT NULL DEFAULT 6 CHECK (value_update_months BETWEEN 0 AND 24),  -- 0 = no schedule
  last_value_sent_at TIMESTAMPTZ,
  sell_outlook TEXT NOT NULL DEFAULT 'not_now' CHECK (sell_outlook IN ('not_now', 'someday', 'within_2y', 'within_1y', 'ready')),
  notes TEXT                      -- broker only
);
CREATE INDEX IF NOT EXISTS idx_fanc_client_homes_client ON public.fanc_client_homes (client_id);
CREATE INDEX IF NOT EXISTS idx_fanc_client_homes_brokerage ON public.fanc_client_homes (brokerage_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fanc_client_homes_primary ON public.fanc_client_homes (client_id) WHERE is_primary;

CREATE TABLE IF NOT EXISTS public.fanc_home_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_request_brokerage() REFERENCES public.fanc_brokerages (id),
  home_id UUID NOT NULL REFERENCES public.fanc_client_homes (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  as_of DATE NOT NULL DEFAULT CURRENT_DATE,
  value NUMERIC(12, 2) NOT NULL CHECK (value > 0),
  low NUMERIC(12, 2),
  high NUMERIC(12, 2),
  source TEXT NOT NULL DEFAULT 'broker_opinion' CHECK (source IN ('purchase', 'broker_opinion', 'cma', 'appraisal', 'tax_value', 'online_estimate')),
  notes TEXT,                     -- shown to the client when the update is sent (comps, market note)
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_fanc_home_values_home ON public.fanc_home_values (home_id, as_of DESC);

CREATE TABLE IF NOT EXISTS public.fanc_home_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_request_brokerage() REFERENCES public.fanc_brokerages (id),
  home_id UUID NOT NULL REFERENCES public.fanc_client_homes (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  category TEXT NOT NULL,
  company TEXT NOT NULL,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  account_number TEXT,
  last_service DATE,
  next_service DATE,
  notes TEXT,
  shared_with_client BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_fanc_home_providers_home ON public.fanc_home_providers (home_id);

CREATE TABLE IF NOT EXISTS public.fanc_home_improvements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_request_brokerage() REFERENCES public.fanc_brokerages (id),
  home_id UUID NOT NULL REFERENCES public.fanc_client_homes (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  done_on DATE,
  category TEXT NOT NULL DEFAULT 'other',
  description TEXT NOT NULL,
  cost NUMERIC(12, 2),
  contractor TEXT,
  permit_number TEXT,
  warranty_until DATE,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_fanc_home_improvements_home ON public.fanc_home_improvements (home_id);

CREATE TABLE IF NOT EXISTS public.fanc_home_watch (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_request_brokerage() REFERENCES public.fanc_brokerages (id),
  home_id UUID NOT NULL REFERENCES public.fanc_client_homes (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  body TEXT NOT NULL CHECK (body IN ('town_council', 'planning_board', 'board_of_adjustment', 'county_commissioners',
                                     'county_planning', 'hoa', 'state', 'other')),
  title TEXT NOT NULL,
  case_number TEXT,
  meeting_date DATE,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'heard', 'approved', 'denied', 'continued', 'info')),
  impact TEXT NOT NULL DEFAULT 'watch' CHECK (impact IN ('info', 'watch', 'high')),
  url TEXT,
  summary TEXT,
  shared_with_client BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_fanc_home_watch_home ON public.fanc_home_watch (home_id, meeting_date DESC);

-- Child rows belong to their parent's brokerage.
CREATE OR REPLACE TRIGGER fanc_inherit_brokerage BEFORE INSERT OR UPDATE OF client_id, brokerage_id ON public.fanc_client_homes
  FOR EACH ROW EXECUTE FUNCTION private.fanc_inherit_brokerage('fanc_clients', 'client_id');
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fanc_home_values', 'fanc_home_providers', 'fanc_home_improvements', 'fanc_home_watch'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER fanc_inherit_brokerage BEFORE INSERT OR UPDATE OF home_id, brokerage_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION private.fanc_inherit_brokerage(%L, %L)', t, 'fanc_client_homes', 'home_id');
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION private.fanc_home_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := NOW(); RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER fanc_home_touch BEFORE UPDATE ON public.fanc_client_homes
  FOR EACH ROW EXECUTE FUNCTION private.fanc_home_touch();

-- Keep the home's current estimate in step with its newest value entry.
CREATE OR REPLACE FUNCTION private.fanc_home_latest_value()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE h uuid := COALESCE(NEW.home_id, OLD.home_id);
BEGIN
  UPDATE public.fanc_client_homes ch SET
    estimated_value = v.value, value_as_of = v.as_of
  FROM (SELECT value, as_of FROM public.fanc_home_values WHERE home_id = h ORDER BY as_of DESC, created_at DESC LIMIT 1) v
  WHERE ch.id = h;
  IF NOT EXISTS (SELECT 1 FROM public.fanc_home_values WHERE home_id = h) THEN
    UPDATE public.fanc_client_homes SET estimated_value = NULL, value_as_of = NULL WHERE id = h;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.fanc_home_latest_value() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER fanc_home_latest_value AFTER INSERT OR UPDATE OF value, as_of OR DELETE ON public.fanc_home_values
  FOR EACH ROW EXECUTE FUNCTION private.fanc_home_latest_value();

-- Access: brokerage staff only, fenced to their brokerage.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fanc_client_homes', 'fanc_home_values', 'fanc_home_providers', 'fanc_home_improvements', 'fanc_home_watch'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Brokers and admins have full access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Brokers and admins have full access" ON public.%I FOR ALL TO authenticated '
                   'USING (private.fanc_is_staff()) WITH CHECK (private.fanc_is_staff())', t);
    EXECUTE format('DROP POLICY IF EXISTS "Tenant fence" ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY "Tenant fence" ON public.%I AS RESTRICTIVE FOR ALL TO public '
      'USING ((SELECT private.fanc_tenant_scope()) IS NULL OR brokerage_id = (SELECT private.fanc_tenant_scope())) '
      'WITH CHECK (CASE WHEN (SELECT private.fanc_tenant_scope()) IS NULL THEN private.fanc_brokerage_open(brokerage_id) '
      'ELSE brokerage_id = (SELECT private.fanc_tenant_scope()) END)', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

-- My Home now also carries the client's tracked homes: value history, shared providers, improvements and the
-- local government items the broker chose to share. Broker notes never leave the database.
CREATE OR REPLACE FUNCTION public.fanc_my_home()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH mine AS (
    SELECT cl.* FROM public.fanc_clients cl WHERE cl.user_id = auth.uid() AND auth.uid() IS NOT NULL
  )
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM mine) THEN NULL ELSE jsonb_build_object(
    'first_name', (SELECT first_name FROM mine ORDER BY created_at LIMIT 1),
    'homes', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'address', t.property_address, 'city', t.city, 'zip_code', t.zip_code,
        'closing_date', t.closing_date, 'purchase_price', t.sale_price, 'is_hud', t.is_hud
      ) ORDER BY t.closing_date DESC NULLS LAST)
      FROM public.fanc_client_transactions t
      WHERE t.client_id IN (SELECT id FROM mine) AND t.side IN ('buyer', 'both')
    ), '[]'::jsonb),
    'address_on_file', (
      SELECT jsonb_build_object('address', address_line1, 'city', city, 'zip_code', zip_code, 'home_anniversary', home_anniversary)
      FROM mine WHERE address_line1 IS NOT NULL ORDER BY created_at LIMIT 1
    ),
    'dates', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'kind', d.kind, 'label', d.label, 'date', d.date, 'repeats', d.repeats,
        'provider', d.provider, 'added_by_client', d.added_by_client
      ) ORDER BY d.date)
      FROM public.fanc_client_dates d
      WHERE d.client_id IN (SELECT id FROM mine) AND d.kind <> 'wedding_anniversary'
    ), '[]'::jsonb),
    'tracked', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', h.id, 'status', h.status, 'is_primary', h.is_primary, 'address', h.address, 'city', h.city,
        'zip_code', h.zip_code, 'county', h.county, 'jurisdiction', h.jurisdiction, 'parcel_id', h.parcel_id,
        'purchase_date', h.purchase_date, 'purchase_price', h.purchase_price, 'beds', h.beds, 'baths', h.baths,
        'sqft', h.sqft, 'year_built', h.year_built, 'flood_zone', h.flood_zone, 'hoa_name', h.hoa_name,
        'estimated_value', h.estimated_value, 'value_as_of', h.value_as_of,
        'values', COALESCE((SELECT jsonb_agg(jsonb_build_object('as_of', v.as_of, 'value', v.value, 'low', v.low, 'high', v.high,
                              'source', v.source, 'notes', v.notes) ORDER BY v.as_of DESC)
                            FROM public.fanc_home_values v WHERE v.home_id = h.id AND (v.sent_at IS NOT NULL OR v.source = 'purchase')), '[]'::jsonb),
        'providers', COALESCE((SELECT jsonb_agg(jsonb_build_object('category', p.category, 'company', p.company,
                              'contact_name', p.contact_name, 'phone', p.phone, 'email', p.email, 'website', p.website,
                              'last_service', p.last_service, 'next_service', p.next_service) ORDER BY p.category, p.company)
                            FROM public.fanc_home_providers p WHERE p.home_id = h.id AND p.shared_with_client), '[]'::jsonb),
        'improvements', COALESCE((SELECT jsonb_agg(jsonb_build_object('done_on', i.done_on, 'category', i.category,
                              'description', i.description, 'cost', i.cost, 'contractor', i.contractor,
                              'permit_number', i.permit_number, 'warranty_until', i.warranty_until) ORDER BY i.done_on DESC NULLS LAST)
                            FROM public.fanc_home_improvements i WHERE i.home_id = h.id), '[]'::jsonb),
        'watch', COALESCE((SELECT jsonb_agg(jsonb_build_object('body', w.body, 'title', w.title, 'case_number', w.case_number,
                              'meeting_date', w.meeting_date, 'status', w.status, 'impact', w.impact, 'url', w.url,
                              'summary', w.summary) ORDER BY w.meeting_date DESC NULLS LAST)
                            FROM public.fanc_home_watch w WHERE w.home_id = h.id AND w.shared_with_client), '[]'::jsonb)
      ) ORDER BY h.is_primary DESC, h.created_at)
      FROM public.fanc_client_homes h
      WHERE h.client_id IN (SELECT id FROM mine) AND h.status <> 'previous'
    ), '[]'::jsonb)
  ) END
$$;
REVOKE ALL ON FUNCTION public.fanc_my_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fanc_my_home() TO authenticated;
