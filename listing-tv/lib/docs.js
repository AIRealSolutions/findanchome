import { createHmac, timingSafeEqual } from 'crypto';
import { db } from './listings';

export const DOC_BUCKET = process.env.DOCUMENT_BUCKET || 'listing-documents';

export const DOC_TYPES = {
  disclosure: 'Disclosure',
  survey: 'Survey',
  plat: 'Plat / map',
  hoa: 'HOA / covenants',
  inspection: 'Inspection',
  floor_plan: 'Floor plan',
  utility: 'Utilities',
  tax: 'Tax record',
  permit: 'Permit',
  hud: 'HUD document',
  other: 'Document',
};

const PUBLIC_COLS = 'id, title, doc_type, description, file_name, mime_type, size_bytes, require_contact, sort';

// Documents a buyer may see for a property (metadata only — never the storage path).
export async function listDocs(propertyId) {
  if (!db || !propertyId) return [];
  const { data, error } = await db.from('fanc_listing_documents').select(PUBLIC_COLS)
    .eq('property_id', propertyId).eq('shareable', true).order('sort').order('created_at');
  if (error) console.error('listDocs', error);
  return data || [];
}

// ---- lead cookie: proves the buyer left contact info before gated downloads ----
export const LEAD_COOKIE = 'fanc_tv_lead';
const secret = () => process.env.LEAD_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev-only-secret';
const b64 = (s) => Buffer.from(s).toString('base64url');
const sig = (v) => createHmac('sha256', secret()).update(v).digest('base64url');

export function makeLeadToken(email) {
  const v = b64(`${email}|${Date.now()}`);
  return `${v}.${sig(v)}`;
}

export function readLeadToken(token) {
  if (!token || !token.includes('.')) return null;
  const [v, s] = token.split('.');
  const want = sig(v);
  if (s.length !== want.length || !timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  const [email, ts] = Buffer.from(v, 'base64url').toString().split('|');
  if (Date.now() - Number(ts) > 1000 * 60 * 60 * 24 * 90) return null; // 90 days
  return { email };
}

export function leadCookieHeader(token) {
  // Lax works for the iframe embed because tv.findanchome.com and findanchome.com are the same site.
  return `${LEAD_COOKIE}=${token}; Path=/; Max-Age=${60 * 60 * 24 * 90}; HttpOnly; Secure; SameSite=Lax`;
}

export function getCookie(req, name) {
  const raw = req.headers.get('cookie') || '';
  const m = raw.split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
