import { timingSafeEqual, randomUUID } from 'crypto';
import { db } from '@/lib/listings';
import { DOC_BUCKET, DOC_TYPES } from '@/lib/docs';

export const dynamic = 'force-dynamic';

function authed(req) {
  const want = process.env.ADMIN_PASSWORD || '';
  const got = req.headers.get('x-admin-key') || '';
  if (!want || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const deny = () => Response.json({ error: 'Unauthorized' }, { status: 401 });
const EDITABLE = ['title', 'doc_type', 'description', 'shareable', 'require_contact', 'sort'];

// GET ?property_id=… → all documents for a listing (admin view, includes private ones)
export async function GET(req) {
  if (!authed(req)) return deny();
  const pid = new URL(req.url).searchParams.get('property_id');
  const { data, error } = await db.from('fanc_listing_documents').select('*').eq('property_id', pid).order('sort').order('created_at');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const ids = (data || []).map((d) => d.id);
  let counts = {};
  if (ids.length) {
    const { data: ev } = await db.from('fanc_tv_document_events').select('document_id').in('document_id', ids);
    for (const e of ev || []) counts[e.document_id] = (counts[e.document_id] || 0) + 1;
  }
  return Response.json({ docs: (data || []).map((d) => ({ ...d, views: counts[d.id] || 0 })) });
}

// POST { action: 'sign-upload', property_id, file_name }       → { signedUrl, path }   (browser uploads directly to Supabase)
// POST { action: 'create', property_id, path, title, doc_type, … } → saves the record
export async function POST(req) {
  if (!authed(req)) return deny();
  const b = await req.json();
  const { data: p } = await db.from('fanc_properties').select('id, brokerage_id').eq('id', b.property_id).maybeSingle();
  if (!p) return Response.json({ error: 'Property not found' }, { status: 404 });

  if (b.action === 'sign-upload') {
    const ext = (String(b.file_name || '').match(/\.([a-z0-9]{1,6})$/i)?.[1] || 'pdf').toLowerCase();
    const path = `${p.id}/${randomUUID()}.${ext}`;
    const { data, error } = await db.storage.from(DOC_BUCKET).createSignedUploadUrl(path);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ signedUrl: data.signedUrl, path });
  }

  if (b.action === 'create') {
    if (!b.path?.startsWith(p.id + '/')) return Response.json({ error: 'Bad path' }, { status: 400 });
    const row = {
      property_id: p.id,
      brokerage_id: p.brokerage_id,
      path: b.path,
      file_name: String(b.file_name || '').slice(0, 200),
      mime_type: String(b.mime_type || '').slice(0, 100),
      size_bytes: Number(b.size_bytes) || null,
      title: String(b.title || b.file_name || 'Document').slice(0, 200),
      doc_type: DOC_TYPES[b.doc_type] ? b.doc_type : 'other',
      description: b.description || null,
      shareable: b.shareable !== false,
      require_contact: b.require_contact !== false,
    };
    const { data, error } = await db.from('fanc_listing_documents').insert(row).select().single();
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ doc: data });
  }
  return Response.json({ error: 'Unknown action' }, { status: 400 });
}

// PATCH { id, ...fields }
export async function PATCH(req) {
  if (!authed(req)) return deny();
  const b = await req.json();
  const row = {};
  for (const k of EDITABLE) if (k in b) row[k] = b[k];
  if (row.doc_type && !DOC_TYPES[row.doc_type]) row.doc_type = 'other';
  const { data, error } = await db.from('fanc_listing_documents').update(row).eq('id', b.id).select().single();
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ doc: data });
}

// DELETE ?id=…  → removes the file and the record
export async function DELETE(req) {
  if (!authed(req)) return deny();
  const id = new URL(req.url).searchParams.get('id');
  const { data: d } = await db.from('fanc_listing_documents').select('id, path').eq('id', id).maybeSingle();
  if (!d) return Response.json({ error: 'Not found' }, { status: 404 });
  await db.storage.from(DOC_BUCKET).remove([d.path]);
  const { error } = await db.from('fanc_listing_documents').delete().eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 400 });
  return Response.json({ ok: true });
}
