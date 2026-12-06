'use client';

import { useEffect, useState } from 'react';

const toLines = (a) => (a || []).join('\n');
const fromLines = (s) => (s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const faqsToText = (f) => (f || []).map((x) => `${x.q} | ${x.a}`).join('\n');
const textToFaqs = (s) => fromLines(s).map((line) => { const [q, ...a] = line.split('|'); return { q: q.trim(), a: a.join('|').trim() }; });
const money = (n) => (n ? '$' + Number(n).toLocaleString('en-US') : '');

const DOC_TYPES = [
  ['disclosure', 'Disclosure'], ['survey', 'Survey'], ['plat', 'Plat / map'], ['hoa', 'HOA / covenants'],
  ['inspection', 'Inspection'], ['floor_plan', 'Floor plan'], ['utility', 'Utilities'], ['tax', 'Tax record'],
  ['permit', 'Permit'], ['hud', 'HUD document'], ['other', 'Other'],
];

// Upload and manage the documents buyers can pull up from the Q&A chat.
function DocsManager({ propertyId, adminKey }) {
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [meta, setMeta] = useState({ title: '', doc_type: 'disclosure', require_contact: true });
  const [status, setStatus] = useState('');
  const h = { 'content-type': 'application/json', 'x-admin-key': adminKey };

  async function load() {
    const r = await fetch(`/api/admin/docs?property_id=${propertyId}`, { headers: h });
    const d = await r.json();
    if (r.ok) setDocs(d.docs); else setStatus(d.error || 'Could not load documents');
  }
  useEffect(() => { load(); }, [propertyId]);

  async function upload(e) {
    e.preventDefault();
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { setStatus('Max file size is 50 MB.'); return; }
    try {
      setStatus('Uploading…');
      const s = await fetch('/api/admin/docs', { method: 'POST', headers: h, body: JSON.stringify({ action: 'sign-upload', property_id: propertyId, file_name: file.name }) }).then((r) => r.json());
      if (!s.signedUrl) throw new Error(s.error || 'Could not start upload');
      const up = await fetch(s.signedUrl, { method: 'PUT', headers: { 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'false' }, body: file });
      if (!up.ok) throw new Error(`Upload failed (${up.status})`);
      const c = await fetch('/api/admin/docs', { method: 'POST', headers: h, body: JSON.stringify({
        action: 'create', property_id: propertyId, path: s.path, file_name: file.name, mime_type: file.type, size_bytes: file.size,
        title: meta.title || file.name.replace(/\.[^.]+$/, ''), doc_type: meta.doc_type, require_contact: meta.require_contact,
      }) }).then((r) => r.json());
      if (!c.doc) throw new Error(c.error || 'Could not save');
      setFile(null); setMeta({ ...meta, title: '' }); e.target.reset(); setStatus('Uploaded ✓'); load();
    } catch (err) { setStatus(err.message); }
  }

  async function patch(id, fields) {
    await fetch('/api/admin/docs', { method: 'PATCH', headers: h, body: JSON.stringify({ id, ...fields }) });
    load();
  }
  async function remove(id) {
    if (!window.confirm('Delete this document?')) return;
    await fetch(`/api/admin/docs?id=${id}`, { method: 'DELETE', headers: h });
    load();
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Documents buyers can request in the chat</h3>
      <p style={{ fontSize: 13 }}>Disclosures, survey, plat, HOA covenants, etc. The AI offers them when asked. "Require contact info" means the buyer leaves name + email first (creates a lead in your CRM). Only post documents you have the seller's OK to share.</p>
      <div className="doclist">
        {docs.map((d) => (
          <div className="doc" key={d.id} style={{ marginBottom: 8, flexWrap: 'wrap' }}>
            <div className="doc-txt">
              <b>{d.title}</b>
              <span>{d.file_name} · {d.views} view{d.views === 1 ? '' : 's'}</span>
            </div>
            <select value={d.doc_type} onChange={(e) => patch(d.id, { doc_type: e.target.value })} style={{ width: 'auto' }}>
              {DOC_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
            <label style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={d.require_contact} onChange={(e) => patch(d.id, { require_contact: e.target.checked })} /> Require contact</label>
            <label style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={d.shareable} onChange={(e) => patch(d.id, { shareable: e.target.checked })} /> Visible to buyers</label>
            <button className="btn secondary" onClick={() => remove(d.id)}>Delete</button>
          </div>
        ))}
        {!docs.length && <p style={{ fontSize: 13 }}>No documents yet.</p>}
      </div>
      <form onSubmit={upload} className="row" style={{ alignItems: 'end', marginTop: 10 }}>
        <label>File (PDF or image)<input type="file" accept=".pdf,image/*,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
        <label>Title<input value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="e.g. Residential Property Disclosure" /></label>
        <label>Type<select value={meta.doc_type} onChange={(e) => setMeta({ ...meta, doc_type: e.target.value })}>{DOC_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto' }} checked={meta.require_contact} onChange={(e) => setMeta({ ...meta, require_contact: e.target.checked })} /> Require contact info</label>
        <button className="btn" disabled={!file}>Upload</button>
      </form>
      {status && <p style={{ fontSize: 13 }}>{status}</p>}
    </div>
  );
}

export default function Admin() {
  const [key, setKey] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('listings');
  const [edit, setEdit] = useState(null); // { property, form }
  const [saving, setSaving] = useState(false);

  useEffect(() => { const k = sessionStorage.getItem('adminKey'); if (k) { setKey(k); load(k); } }, []);

  async function load(k = key) {
    setErr('');
    const r = await fetch('/api/admin', { headers: { 'x-admin-key': k } });
    const d = await r.json();
    if (!r.ok) { setErr(d.error || 'Error'); setData(null); return; }
    sessionStorage.setItem('adminKey', k);
    setData(d);
  }

  function open(p) {
    const t = p.tv || {};
    setEdit({
      property: p,
      form: {
        enabled: t.enabled !== false,
        headline: t.headline || '',
        neighborhood: toLines(t.neighborhood),
        faqs: faqsToText(t.faqs),
        ai_notes: t.ai_notes || '',
        bid_deadline: t.bid_deadline || '',
        slide_seconds: t.slide_seconds || 9,
      },
    });
  }
  const set = (k, v) => setEdit((e) => ({ ...e, form: { ...e.form, [k]: v } }));

  async function save() {
    setSaving(true); setErr('');
    const f = edit.form;
    const body = {
      property_id: edit.property.id,
      enabled: f.enabled,
      headline: f.headline,
      neighborhood: fromLines(f.neighborhood),
      faqs: textToFaqs(f.faqs),
      ai_notes: f.ai_notes,
      bid_deadline: f.bid_deadline,
      slide_seconds: Number(f.slide_seconds) || 9,
    };
    const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': key }, body: JSON.stringify(body) });
    const d = await r.json();
    setSaving(false);
    if (!r.ok) { setErr(d.error || 'Save failed'); return; }
    setEdit(null); load();
  }

  if (!data) {
    return (
      <main className="admin">
        <h1>Listing TV — Admin</h1>
        <form className="card" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <label>Admin password<input type="password" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <button className="btn">Sign in</button>
          {err && <p style={{ color: '#b00020' }}>{err}</p>}
        </form>
      </main>
    );
  }

  if (edit) {
    const p = edit.property, f = edit.form;
    const isHud = p.listing_type === 'hud' || (p.hud_case_number || '').trim();
    return (
      <main className="admin">
        <h1>TV settings — {p.address_line1 || p.title}</h1>
        <p style={{ fontSize: 13 }}>Price, photos, beds/baths, amenities and description come from the findanchome.com listing. Edit those there.</p>
        <div className="card">
          <label><input type="checkbox" style={{ width: 'auto' }} checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Show on TV / allow Q&amp;A chat</label>
          <label>TV headline (blank = listing title)<input value={f.headline} onChange={(e) => set('headline', e.target.value)} placeholder={p.title} /></label>
          <label>Seconds per slide<input type="number" value={f.slide_seconds} onChange={(e) => set('slide_seconds', e.target.value)} /></label>
          <label>Location &amp; lifestyle — one per line (up to 5 shown)<textarea value={f.neighborhood} onChange={(e) => set('neighborhood', e.target.value)} /></label>
          {isHud && <label>HUD bid period / deadline text<input value={f.bid_deadline} onChange={(e) => set('bid_deadline', e.target.value)} /></label>}
        </div>
        <div className="card">
          <label>Q&amp;A for the AI — one per line: question | answer<textarea value={f.faqs} onChange={(e) => set('faqs', e.target.value)} /></label>
          <label>Private notes for the AI (never shown on TV): roof/HVAC age, HOA, utilities, flood zone, taxes…
            <textarea value={f.ai_notes} onChange={(e) => set('ai_notes', e.target.value)} />
          </label>
        </div>
        {err && <p style={{ color: '#b00020' }}>{err}</p>}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <button className="btn" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
          <button className="btn secondary" onClick={() => setEdit(null)}>Cancel</button>
        </div>
        <DocsManager propertyId={p.id} adminKey={key} />
      </main>
    );
  }

  return (
    <main className="admin">
      <h1>Listing TV — Admin</h1>
      <div className="tabs">
        {['listings', 'questions'].map((t) => (
          <button key={t} className={`btn secondary ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)} ({data[t].length})
          </button>
        ))}
      </div>
      <p style={{ fontSize: 13 }}>Leads from the QR chat go straight into findanchome.com consultation requests and your CRM clients.</p>

      {tab === 'listings' && data.listings.map((p) => (
        <div className="card" key={p.id}>
          <b>{p.address_line1 || p.title}</b>{p.city ? `, ${p.city}` : ''} · {money(p.price)}{' '}
          <span className="pill">{p.status}</span>{' '}
          {p.tv?.enabled === false && <span className="pill">TV off</span>}
          <div style={{ fontSize: 13, margin: '6px 0' }}>
            TV: <a href={`/display/${p.slug}`} target="_blank">/display/{p.slug}</a> · Chat: <a href={`/ask/${p.slug}`} target="_blank">/ask/{p.slug}</a>
          </div>
          <button className="btn secondary" onClick={() => open(p)}>TV settings &amp; AI notes</button>
        </div>
      ))}
      {tab === 'listings' && !data.listings.length && <div className="card">No active or pending listings in findanchome.com yet.</div>}

      {tab === 'questions' && (
        <div className="card"><table><thead><tr><th>When</th><th>Listing</th><th>Question</th><th>AI answer</th></tr></thead><tbody>
          {data.questions.map((x) => (
            <tr key={x.id}><td>{new Date(x.created_at).toLocaleString()}</td><td>{x.fanc_properties?.address_line1}</td>
              <td>{x.question} {x.needs_followup && <span className="pill">follow up</span>}</td><td>{x.answer}</td></tr>
          ))}
        </tbody></table></div>
      )}
    </main>
  );
}
