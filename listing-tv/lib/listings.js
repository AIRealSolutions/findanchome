import { createClient } from '@supabase/supabase-js';
import { SAMPLE_LISTING } from './sample';

// Reads from the findanchome.com Supabase project:
//   fanc_properties (listing) + fanc_listing_tv (TV extras) + fanc_brokerages + fanc_user_profiles (agent)
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PHOTO_BUCKET = process.env.PROPERTY_PHOTO_BUCKET || 'listing-photos';

// Server-only client (service role). Never import this from a client component.
export const db = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;

const LIVE = ['active', 'pending'];

// fanc_properties.images / amenities are jsonb; accept strings or objects in a few common shapes.
function imageRef(x) {
  if (!x) return null;
  if (typeof x === 'string') return { ref: x, caption: '' };
  const ref = x.url || x.src || x.publicUrl || x.public_url || x.path;
  return ref ? { ref, caption: x.caption || x.alt || x.title || '' } : null;
}
function amenityText(x) {
  if (!x) return null;
  if (typeof x === 'string') return x;
  return x.name || x.label || x.title || null;
}

async function resolvePhotos(images) {
  const refs = (Array.isArray(images) ? images : []).map(imageRef).filter(Boolean).slice(0, 12);
  const paths = refs.filter((r) => !/^https?:\/\//i.test(r.ref)).map((r) => r.ref.replace(/^\/+/, ''));
  let signed = {};
  if (paths.length && db) {
    // Private bucket → signed URLs, valid 24h (TV re-fetches every 5 min and reboots nightly).
    const { data } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60 * 24);
    for (const d of data || []) if (d.signedUrl) signed[d.path] = d.signedUrl;
  }
  return refs
    .map((r) => ({ url: /^https?:\/\//i.test(r.ref) ? r.ref : signed[r.ref.replace(/^\/+/, '')], caption: r.caption }))
    .filter((p) => p.url);
}

function lotText(n) {
  if (n == null || n === '') return null;
  const v = Number(n);
  if (!v) return null;
  return v < 100 ? `${v} acre${v === 1 ? '' : 's'}` : `${v.toLocaleString('en-US')} sq ft lot`;
}

// Returns one normalized listing object used by the TV, the chat and the AI.
export async function getListing(slug, { includeDisabled = false } = {}) {
  if (!db) return slug === 'demo' ? SAMPLE_LISTING : null;

  const { data: p, error } = await db.from('fanc_properties').select('*').eq('slug', slug).in('status', LIVE).maybeSingle();
  if (error) console.error('getListing', error);
  if (!p) return slug === 'demo' ? SAMPLE_LISTING : null;

  const [tvRes, brRes, agentRes] = await Promise.all([
    db.from('fanc_listing_tv').select('*').eq('property_id', p.id).maybeSingle(),
    p.brokerage_id ? db.from('fanc_brokerages').select('name, phone, email, website, logo_url').eq('id', p.brokerage_id).maybeSingle() : { data: null },
    p.created_by ? db.from('fanc_user_profiles').select('first_name, last_name, phone').eq('id', p.created_by).maybeSingle() : { data: null },
  ]);
  const tv = tvRes.data || {};
  if (tv.enabled === false && !includeDisabled) return null;
  const br = brRes.data || {};
  const ag = agentRes.data || {};

  const updated = [p.updated_at, tv.updated_at].filter(Boolean).sort().pop();

  return {
    id: p.id,
    brokerage_id: p.brokerage_id,
    slug: p.slug,
    status: p.status,
    headline: tv.headline || p.title,
    address: [p.address_line1, p.address_line2].filter(Boolean).join(' '),
    city: p.city,
    state: p.state || 'NC',
    zip: p.zip_code,
    price: p.price,
    beds: p.bedrooms,
    baths: p.bathrooms,
    sqft: p.square_feet,
    lot_size: lotText(p.lot_size),
    year_built: p.year_built,
    description: p.description,
    amenities: (Array.isArray(p.amenities) ? p.amenities : []).map(amenityText).filter(Boolean),
    neighborhood: tv.neighborhood || [],
    photos: await resolvePhotos(p.images),
    virtual_tour_url: p.virtual_tour_url,
    faqs: tv.faqs || [],
    ai_notes: tv.ai_notes || '',
    is_hud: p.listing_type === 'hud' || !!(p.hud_case_number && p.hud_case_number.trim()),
    hud_case_number: p.hud_case_number || '',
    bid_deadline: tv.bid_deadline || '',
    agent_name: [ag.first_name, ag.last_name].filter(Boolean).join(' ') || br.name,
    agent_phone: ag.phone || br.phone,
    agent_email: br.email,
    brokerage: br.name || 'Lightkeeper Realty',
    website: br.website,
    slide_seconds: tv.slide_seconds || 9,
    tv_enabled: tv.enabled !== false,
    updated_at: updated,
  };
}

// Strip fields that must never reach the TV or the browser.
export function publicListing(l) {
  if (!l) return null;
  const { ai_notes, faqs, brokerage_id, ...rest } = l;
  return rest;
}
