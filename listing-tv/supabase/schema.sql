-- Listing TV — additions to the findanchome.com Supabase database (project "Findanchome.com").
-- Listing data itself comes from the existing public.fanc_properties table; buyer leads go into
-- the existing public.fanc_consultation_requests intake (which auto-creates/links a CRM client).
-- These two tables only hold TV-specific extras and the Q&A log.
-- Access: the Next.js server uses the service role key. Staff can also read/manage via RLS.

create table if not exists public.fanc_listing_tv (
  property_id   uuid primary key references public.fanc_properties(id) on delete cascade,
  brokerage_id  uuid not null references public.fanc_brokerages(id),
  enabled       boolean not null default true,
  headline      text,                                   -- TV headline override (defaults to property title)
  neighborhood  text[] not null default '{}',           -- "Location & lifestyle" slide
  faqs          jsonb  not null default '[]'::jsonb,    -- [{ "q": "...", "a": "..." }] — AI only
  ai_notes      text,                                   -- private facts for the AI — never shown on TV
  bid_deadline  text,                                   -- HUD bid period text
  slide_seconds integer not null default 9,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.fanc_tv_questions (
  id             uuid primary key default gen_random_uuid(),
  property_id    uuid references public.fanc_properties(id) on delete cascade,
  brokerage_id   uuid not null references public.fanc_brokerages(id),
  session_id     text,
  question       text not null,
  answer         text,
  needs_followup boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists fanc_tv_questions_prop_idx on public.fanc_tv_questions(property_id, created_at desc);

drop trigger if exists update_fanc_listing_tv_updated_at on public.fanc_listing_tv;
create trigger update_fanc_listing_tv_updated_at before update on public.fanc_listing_tv
for each row execute function public.update_fanc_updated_at_column();

alter table public.fanc_listing_tv   enable row level security;
alter table public.fanc_tv_questions enable row level security;

create policy "Tenant fence" on public.fanc_listing_tv as restrictive for all to public
  using (((select private.fanc_tenant_scope()) is null) or (brokerage_id = (select private.fanc_tenant_scope())));
create policy "Staff manage listing tv" on public.fanc_listing_tv for all to authenticated
  using (private.fanc_is_staff()) with check (private.fanc_is_staff());

create policy "Tenant fence" on public.fanc_tv_questions as restrictive for all to public
  using (((select private.fanc_tenant_scope()) is null) or (brokerage_id = (select private.fanc_tenant_scope())));
create policy "Staff read tv questions" on public.fanc_tv_questions for select to authenticated
  using (private.fanc_is_staff());
