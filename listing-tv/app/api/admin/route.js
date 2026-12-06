import { timingSafeEqual } from 'crypto';
import { db } from '@/lib/listings';

export const dynamic = 'force-dynamic';

function authed(req) {
  const want = process.env.ADMIN_PASSWORD || '';
  const got = req.headers.get('x-admin-key') || '';
  if (!want || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// Listing facts (price, photos, beds…) are edited in the findanchome.com admin as usual.
// This only edits the TV extras in fanc_listing_tv.
const TV_FIELDS = ['enabled', 'headline', 'neighborhood', 'faqs', 'ai_notes', 'bid_deadline', 'slide_seconds'];

export async function GET(req) {
  if (!authed(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!db) return Response.json({ error: 'Supabase is not configured (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).' }, { status: 500 });
  const [props, tv, questions] = await Promise.all([
    db.from('fanc_properties')
      .select('id, slug, title, address_line1, city, status, listing_type, hud_case_number, price, brokerage_id, updated_at')
      .in('status', ['active', 'pending']).order('updated_at', { ascending: false }),
    db.from('fanc_listing_tv').select('*'),
    db.from('fanc_tv_questions').select('*, fanc_properties(address_line1)').order('created_at', { ascending: false }).limit(300),
  ]);
  const err = props.error || tv.error || questions.error;
  if (err) return Response.json({ error: err.message }, { status: 500 });
  const byId = Object.fromEntries((tv.data || []).map((t) => [t.property_id, t]));
  return Response.json({
    listings: (props.data || []).map((p) => ({ ...p, tv: byId[p.id] || null })),
    questions: questions.data || [],
  });
}

export async function POST(req) {
  if (!authed(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!db) return Response.json({ error: 'Supabase is not configured.' }, { status: 500 });
  const body = await req.json();
  const { data: p } = await db.from('fanc_properties').select('id, brokerage_id').eq('id', body.property_id).maybeSingle();
  if (!p) return Response.json({ error: 'Property not found' }, { status: 404 });

  const row = { property_id: p.id, brokerage_id: p.brokerage_id };
  for (const k of TV_FIELDS) if (k in body) row[k] = body[k] === '' ? null : body[k];
  if (!row.neighborhood) row.neighborhood = [];
  if (!row.faqs) row.faqs = [];

  const { data, error } = await db.from('fanc_listing_tv').upsert(row, { onConflict: 'property_id' }).select().single();
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ tv: data });
}
