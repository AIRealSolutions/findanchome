-- Listing forms library (/dashboard/listings/forms): the brokerage's blank listing forms (Form 101, 140, 141, the
-- Working With Real Estate Agents Disclosure, the Estate Property Flowchart) and each agent's firm/license details used
-- to pre-fill them. The PDFs live in the private "listing-forms" bucket, never in the (public) repository: the
-- NC REALTORS® forms are licensed to members. Brokers and admins of a brokerage can read its forms; admins upload them.
-- Safe to run more than once.

-- ───────────────────────── Forms on file, one per form per brokerage ─────────────────────────
CREATE TABLE IF NOT EXISTS public.fanc_listing_forms (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL DEFAULT private.fanc_current_brokerage() REFERENCES public.fanc_brokerages(id) ON DELETE CASCADE,
  form_key     TEXT NOT NULL CHECK (form_key ~ '^[a-z0-9-]{1,24}$'),
  path         TEXT NOT NULL UNIQUE CHECK (path ~ '^forms/[0-9a-f-]{36}\.pdf$'),
  file_name    TEXT CHECK (char_length(file_name) <= 300),
  sha256       TEXT CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes   INTEGER CHECK (size_bytes BETWEEN 1 AND 20971520),
  uploaded_by  UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (brokerage_id, form_key)
);
ALTER TABLE public.fanc_listing_forms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read brokerage listing forms" ON public.fanc_listing_forms;
CREATE POLICY "Staff read brokerage listing forms" ON public.fanc_listing_forms FOR SELECT TO authenticated
  USING (private.fanc_is_staff() AND brokerage_id = private.fanc_tenant_scope());
DROP POLICY IF EXISTS "Admins add brokerage listing forms" ON public.fanc_listing_forms;
CREATE POLICY "Admins add brokerage listing forms" ON public.fanc_listing_forms FOR INSERT TO authenticated
  WITH CHECK (private.fanc_is_admin() AND brokerage_id = private.fanc_tenant_scope());
DROP POLICY IF EXISTS "Admins replace brokerage listing forms" ON public.fanc_listing_forms;
CREATE POLICY "Admins replace brokerage listing forms" ON public.fanc_listing_forms FOR UPDATE TO authenticated
  USING (private.fanc_is_admin() AND brokerage_id = private.fanc_tenant_scope())
  WITH CHECK (private.fanc_is_admin() AND brokerage_id = private.fanc_tenant_scope());
DROP POLICY IF EXISTS "Admins remove brokerage listing forms" ON public.fanc_listing_forms;
CREATE POLICY "Admins remove brokerage listing forms" ON public.fanc_listing_forms FOR DELETE TO authenticated
  USING (private.fanc_is_admin() AND brokerage_id = private.fanc_tenant_scope());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.fanc_listing_forms TO authenticated;

-- ───────────────────────── Each agent's details for the forms ─────────────────────────
CREATE TABLE IF NOT EXISTS public.fanc_listing_form_settings (
  user_id        UUID PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  firm_name      TEXT CHECK (char_length(firm_name) <= 200),
  firm_license   TEXT CHECK (char_length(firm_license) <= 50),
  firm_phone     TEXT CHECK (char_length(firm_phone) <= 50),
  office_address TEXT CHECK (char_length(office_address) <= 300),
  agent_name     TEXT CHECK (char_length(agent_name) <= 200),
  agent_license  TEXT CHECK (char_length(agent_license) <= 50),
  agent_contact  TEXT CHECK (char_length(agent_contact) <= 300),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.fanc_listing_form_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff manage own form settings" ON public.fanc_listing_form_settings;
CREATE POLICY "Staff manage own form settings" ON public.fanc_listing_form_settings FOR ALL TO authenticated
  USING (user_id = auth.uid() AND private.fanc_is_staff())
  WITH CHECK (user_id = auth.uid() AND private.fanc_is_staff());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.fanc_listing_form_settings TO authenticated;

-- ───────────────────────── Private PDF storage ─────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('listing-forms', 'listing-forms', false, 20971520, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- Read: a file listed in the caller's brokerage's forms (that table's RLS does the brokerage check).
-- Upload: admins, under forms/. Delete: admins, a file their brokerage lists (when a form is replaced).
DROP POLICY IF EXISTS "Staff read listing forms" ON storage.objects;
CREATE POLICY "Staff read listing forms" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'listing-forms' AND private.fanc_is_staff()
         AND EXISTS (SELECT 1 FROM public.fanc_listing_forms f WHERE f.path = name));
DROP POLICY IF EXISTS "Admins upload listing forms" ON storage.objects;
CREATE POLICY "Admins upload listing forms" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'listing-forms' AND private.fanc_is_admin() AND (storage.foldername(name))[1] = 'forms');
DROP POLICY IF EXISTS "Admins delete listing forms" ON storage.objects;
CREATE POLICY "Admins delete listing forms" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'listing-forms' AND private.fanc_is_admin()
         AND EXISTS (SELECT 1 FROM public.fanc_listing_forms f WHERE f.path = name));
