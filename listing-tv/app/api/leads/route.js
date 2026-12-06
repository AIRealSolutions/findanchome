import { db, getListing } from '@/lib/listings';
import { makeLeadToken, leadCookieHeader } from '@/lib/docs';

export const dynamic = 'force-dynamic';

// Leads go into the existing findanchome.com intake (fanc_consultation_requests).
// Its trigger matches/creates the CRM client (fanc_clients) and logs client activity.
export async function POST(req) {
  let b;
  try { b = await req.json(); } catch { return Response.json({ error: 'Bad request' }, { status: 400 }); }
  const name = String(b?.name || '').trim().slice(0, 120);
  const phone = String(b?.phone || '').trim().slice(0, 40);
  const email = String(b?.email || '').trim().slice(0, 160);
  const note = String(b?.message || '').trim().slice(0, 1500);
  // fanc_consultation_requests requires an email (CHECK length >= 3)
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: 'Please enter your name and a valid email.' }, { status: 400 });

  const slug = String(b?.slug || '');
  const listing = await getListing(slug, { includeDisabled: true });
  const cookie = { 'Set-Cookie': leadCookieHeader(makeLeadToken(email)) };
  if (!db || !listing?.id) return Response.json({ ok: true, demo: true }, { headers: cookie });

  const where = [listing.address, listing.city].filter(Boolean).join(', ');
  const { error } = await db.from('fanc_consultation_requests').insert({
    brokerage_id: listing.brokerage_id,
    name,
    email,
    phone: phone || null,
    preferred_contact: phone ? 'call' : 'email',
    intent: [listing.is_hud ? 'hud' : 'buy'],
    message: `Listing TV / QR chat — ${where}${listing.hud_case_number ? ` (HUD #${listing.hud_case_number})` : ''}\n${note}`.trim(),
    source_page: `/ask/${slug}`,
    user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
    priority: 'hot',
  });
  if (error) {
    console.error('lead insert', error);
    return Response.json({ error: 'Could not save. Please call the agent directly.' }, { status: 500 });
  }
  return Response.json({ ok: true }, { headers: cookie });
}
