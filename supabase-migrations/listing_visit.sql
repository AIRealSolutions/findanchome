-- Listing visit (/dashboard/listings/[id]/visit) and the marketing studio (/dashboard/listings/[id]/marketing).
-- The walkthrough's details (systems, features, HOA, showing notes, room-by-room photo shot list) live in one JSON
-- document on the opportunity; the marketing studio keeps its last AI drafts beside it.
-- Run after field_capture.sql. Safe to run more than once.

ALTER TABLE public.fanc_listing_opportunities
  ADD COLUMN IF NOT EXISTS visit_data JSONB CHECK (pg_column_size(visit_data) < 60000),
  ADD COLUMN IF NOT EXISTS visited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_kit JSONB CHECK (pg_column_size(marketing_kit) < 60000);

-- Photos keep their room in fanc_listing_photos.caption (e.g. "Kitchen"); the cover photo is sort 0. No change needed.
