import { db } from '@/lib/listings';
import { DOC_BUCKET, LEAD_COOKIE, getCookie, readLeadToken } from '@/lib/docs';

export const dynamic = 'force-dynamic';

// GET /api/docs/<id>            → redirects to a 10-minute signed link
// GET /api/docs/<id>?check=1    → JSON { ok } or { contact_required: true } (lets the chat decide whether to show the form)
export async function GET(req, { params }) {
  const { id } = await params;
  const check = new URL(req.url).searchParams.get('check') === '1';
  if (!db || !/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: 'Not found' }, { status: 404 });

  const { data: d } = await db.from('fanc_listing_documents')
    .select('id, property_id, brokerage_id, path, file_name, shareable, require_contact, fanc_properties!inner(status)')
    .eq('id', id).maybeSingle();
  if (!d || !d.shareable || !['active', 'pending'].includes(d.fanc_properties?.status)) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  const lead = readLeadToken(getCookie(req, LEAD_COOKIE));
  if (d.require_contact && !lead) {
    return Response.json({ contact_required: true }, { status: check ? 200 : 403 });
  }
  if (check) return Response.json({ ok: true });

  const { data: s, error } = await db.storage.from(DOC_BUCKET).createSignedUrl(d.path, 600);
  if (error || !s?.signedUrl) return Response.json({ error: 'File unavailable' }, { status: 500 });

  await db.from('fanc_tv_document_events').insert({
    document_id: d.id, property_id: d.property_id, brokerage_id: d.brokerage_id, lead_email: lead?.email || null,
  });

  return Response.redirect(s.signedUrl, 302);
}
