import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { PHOTO_BUCKET } from '@/lib/field';
import { AUDIENCES, LISTING_STATUSES, PRIVATE_SHOTS, areaBackground, propertyBrief, shotKeyOf, statusMeta, type MarketingCopy, type VisitData } from '@/lib/listing-visit';
import type { ListingOpportunity, ListingPhoto } from '@/lib/listings';
import { BROKERAGE } from '@/lib/site';

// AI marketing assistant for the marketing studio (/dashboard/listings/[id]/marketing). Brokers and admins only.
// The property brief is built here from the opportunity the broker can see (RLS), never from text the browser
// sends, and seller-private details (mortgage, reason for selling, known issues) are never included.
// Needs ANTHROPIC_API_KEY in the environment (Vercel → Settings → Environment Variables).

export const maxDuration = 120;

const MODEL = 'claude-opus-5-5';
const MAX_PHOTOS = 5;

const SYSTEM = `You are the listing copywriter for ${BROKERAGE.name}, a real estate brokerage in Southeastern North Carolina (Wilmington, the Brunswick and Pender County beaches, Jacksonville and Onslow County, Columbus County). You write marketing for homes the brokerage is listing: MLS remarks, print flyers, newspaper/postcard ads and social posts.

How to write:
- Use only facts in the property brief and what is plainly visible in the photos. Never invent square footage, upgrades, views, distances, school assignments or amenities. If a fact would help but is missing, leave it out.
- Lead with what makes this home different. Concrete beats generic: "screened porch overlooking the marsh" beats "great outdoor space".
- Warm, confident and specific. No clichés such as "won't last long", "must see", "nestled", "boasts", "dream home". Little or no exclamation.
- Area color comes from the "Area" sections of the brief; keep it brief and factual.
- Write for the requested audience by choosing which features to emphasize, never by describing who should live there.

Fair Housing (required): describe the property, never the people. Do not mention or imply race, color, religion, sex, disability, familial status or national origin. Avoid phrases like "perfect for families", "ideal for singles", "walking distance to church", "safe neighborhood", "exclusive", "master bedroom" (say "primary bedroom"). For military or VA audiences you may mention VA financing eligibility questions and drive time to a base, never "perfect for military families". If the brief or instructions ask for something that would break these rules, write compliant copy and say what you changed in compliance_notes.

MLS remarks: plain text, no phone numbers, emails, URLs, agent or brokerage names, or showing instructions (MLS rules forbid them). Stay under 1,000 characters.

Field guidance:
- headline: 3–8 words, no address.
- subhead: one line with the key specs and price if given (e.g. "3 bed · 2 bath · 1,850 sq ft · $389,000").
- highlights: 5–6 short bullet phrases (2–6 words each) for flyer and graphics.
- flyer_body: 90–140 words for a printed flyer.
- print_ad: 35–55 words for a small newspaper or postcard ad; may start with the status.
- facebook_post: 80–150 words, a short hook line first, the address, the open house time if given, ends with a call to message the agent; the link on its own line if given. Up to 3 tasteful emoji.
- instagram_caption: 60–120 words, line breaks for readability, "Link in bio" instead of a URL, no hashtags (they go in hashtags).
- hashtags: 8–12, local and real estate (e.g. #WilmingtonNC #NCCoast), no spaces.
- email_subject: under 60 characters.
- text_message: under 160 characters.
- compliance_notes: anything you left out or changed for accuracy or Fair Housing, or facts the broker should verify before publishing. Empty if none.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'subhead', 'highlights', 'mls_remarks', 'flyer_body', 'print_ad', 'facebook_post', 'instagram_caption', 'hashtags', 'email_subject', 'text_message', 'compliance_notes'],
  properties: {
    headline: { type: 'string' },
    subhead: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
    mls_remarks: { type: 'string' },
    flyer_body: { type: 'string' },
    print_ad: { type: 'string' },
    facebook_post: { type: 'string' },
    instagram_caption: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    email_subject: { type: 'string' },
    text_message: { type: 'string' },
    compliance_notes: { type: 'array', items: { type: 'string' } },
  },
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const supabase = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u } = await supabase.auth.getUser(token);
  if (!u.user) return NextResponse.json({ error: 'Your session has expired.' }, { status: 401 });
  const { data: me } = await supabase.from('fanc_user_profiles').select('role').eq('id', u.user.id).maybeSingle();
  if (!me || !['broker', 'admin'].includes(me.role)) return NextResponse.json({ error: 'Brokers only.' }, { status: 403 });

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: 'The AI assistant isn’t set up yet: add ANTHROPIC_API_KEY to the site’s environment variables. Template copy is shown instead.', notConfigured: true }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const id = str(body.opportunityId, 40);
  const status = LISTING_STATUSES.some((s) => s.value === body.status) ? body.status : 'just_listed';
  const audience = AUDIENCES.includes(body.audience) ? body.audience : '';
  const price = str(body.price, 30);
  const openHouse = str(body.openHouse, 120);
  const link = str(body.link, 300);
  const instructions = str(body.instructions, 1500);
  const photoIds: string[] = Array.isArray(body.photoIds) ? body.photoIds.filter((x: unknown) => typeof x === 'string').slice(0, 20) : [];

  // RLS decides whether this broker may see the opportunity.
  const { data: o } = await supabase.from('fanc_listing_opportunities').select('*').eq('id', id).maybeSingle();
  if (!o) return NextResponse.json({ error: 'Opportunity not found.' }, { status: 404 });
  const opp = o as ListingOpportunity;
  const visit = (opp.visit_data ?? {}) as VisitData;
  const area = areaBackground({ county: opp.county, city: opp.city }, visit.subdivision);

  // Photos: the broker's chosen ones first (hero first), never the private shots, JPEG/PNG/WebP only.
  const { data: ph } = await supabase.from('fanc_listing_photos').select('*').eq('opportunity_id', opp.id).order('sort');
  const all = ((ph ?? []) as ListingPhoto[]).filter((p) => !PRIVATE_SHOTS.includes(shotKeyOf(p.caption) ?? '') && /\.(jpe?g|png|webp)$/i.test(p.path));
  const chosen = [...photoIds.map((pid) => all.find((p) => p.id === pid)).filter(Boolean) as ListingPhoto[], ...all.filter((p) => !photoIds.includes(p.id))].slice(0, MAX_PHOTOS);
  const { data: signed } = chosen.length ? await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(chosen.map((p) => p.path), 600) : { data: [] };
  const images: Anthropic.Beta.BetaContentBlockParam[] = [];
  chosen.forEach((p, i) => {
    const s = signed?.find((x) => x.path === p.path)?.signedUrl;
    if (!s) return;
    images.push({ type: 'text', text: `Photo ${i + 1}${i === 0 ? ' (cover)' : ''}: ${p.caption ?? 'property photo'}` });
    images.push({ type: 'image', source: { type: 'url', url: s } });
  });

  const request_ = [
    propertyBrief(opp, visit, area),
    '',
    '## This campaign',
    `Status: ${statusMeta(status).label}`,
    price && `List price: ${price}`,
    openHouse && `Open house: ${openHouse}`,
    link && `Link for posts: ${link}`,
    audience && `Emphasize what appeals to: ${audience}`,
    `Listing agent signature for social posts (not MLS): ${BROKERAGE.name}`,
    instructions && `\n## Broker's instructions\n${instructions}`,
  ].filter(Boolean).join('\n');

  try {
    const client = new Anthropic();
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: [...images, { type: 'text', text: `${request_}\n\nWrite the marketing kit for this listing.` }] }],
    });
    if (response.stop_reason === 'refusal') {
      return NextResponse.json({ error: 'The assistant declined this request. Try rewording your instructions.' }, { status: 422 });
    }
    const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text ?? '';
    const copy = JSON.parse(text) as MarketingCopy;
    return NextResponse.json({ copy, photosUsed: chosen.length });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: 'The AI assistant is busy. Try again in a minute.' }, { status: 429 });
    if (e instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: 'The AI key was rejected. Check ANTHROPIC_API_KEY.' }, { status: 502 });
    if (e instanceof Anthropic.APIError) {
      console.error('listing-ai API error', e.status, e.message);
      return NextResponse.json({ error: `The AI assistant had a problem (${e.status ?? 'error'}). Try again.` }, { status: 502 });
    }
    console.error('listing-ai failed', e);
    return NextResponse.json({ error: 'The AI response could not be read. Try again.' }, { status: 502 });
  }
}
