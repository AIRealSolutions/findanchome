'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Download, FileText, Loader2, Printer, Upload } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import type { ListingOpportunity } from '@/lib/listings';
import type { Answers } from '@/lib/listing-paperwork';
import {
  FIRM_FIELDS, FORMS_BUCKET, LISTING_FORMS, firmWithDefaults, formsFor, guessForm, sha256Hex, stampPdf,
  type FirmInfo, type FormDef, type StoredForm,
} from '@/lib/listing-forms';

const input = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-base sm:text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const MIGRATION = 'The forms library isn’t set up in the database yet: run supabase-migrations/listing_forms.sql in Supabase.';
const isMissingTable = (m?: string) => !!m && /fanc_listing_form|schema cache|does not exist/i.test(m);

/** The brokerage's uploaded forms and the signed-in agent's firm details. */
function useFormsLibrary() {
  const { user } = useAuth();
  const [stored, setStored] = useState<StoredForm[] | null>(null);
  const [firm, setFirm] = useState<Partial<FirmInfo> | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    const supabase = createClient();
    const [{ data: f, error: e1 }, { data: s, error: e2 }] = await Promise.all([
      supabase.from('fanc_listing_forms').select('*'),
      supabase.from('fanc_listing_form_settings').select('*').eq('user_id', user.id).maybeSingle(),
    ]);
    const err = e1 ?? e2;
    setError(err ? (isMissingTable(err.message) ? MIGRATION : err.message) : '');
    setStored((f ?? []) as StoredForm[]);
    setFirm((s ?? null) as Partial<FirmInfo> | null);
  }, [user]);

  useEffect(() => {
    // Loads once the user is known; the state updates happen after the awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return { stored, firm, setFirm, error, reload: load };
}

async function downloadBlank(path: string) {
  const { data, error } = await createClient().storage.from(FORMS_BUCKET).download(path);
  if (error || !data) throw new Error(error?.message || 'Couldn’t download the form.');
  return data.arrayBuffer();
}

/** Opens a PDF in the tab reserved on click (keeps popup blockers happy); falls back to a download. */
function showPdf(tab: Window | null, bytes: Uint8Array | ArrayBuffer, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  if (tab && !tab.closed) tab.location.href = url;
  else {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}

const slug = (s: string) => s.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * The forms for one listing: each blank, each pre-filled from the paperwork answers, and the whole packet as one PDF
 * for a print review at the kitchen table.
 */
export function FormsPanel({ opp, answers }: { opp: ListingOpportunity; answers: Answers }) {
  const { isAdmin } = useAuth();
  const { stored, firm, error } = useFormsLibrary();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const fileOf = (f: FormDef) => stored?.find((s) => s.form_key === f.key);
  const base = slug(opp.property_address || opp.owner_name || 'listing');
  const ctx = { o: opp, a: answers, firm: firmWithDefaults(firm) };
  const { needed, more } = formsFor(ctx);
  const forms = needed.filter((n) => !n.f.noPacket).map((n) => n.f);
  const missingFirm = !firm?.agent_license || !firm?.firm_license;

  const run = async (key: string, work: () => Promise<[Uint8Array | ArrayBuffer, string]>) => {
    const tab = window.open('', '_blank');
    setBusy(key);
    setMsg('');
    try {
      const [bytes, name] = await work();
      showPdf(tab, bytes, name);
    } catch (e) {
      tab?.close();
      setMsg(e instanceof Error ? e.message : 'Something went wrong making the PDF.');
    } finally {
      setBusy('');
    }
  };

  const blank = (f: FormDef) => run(`${f.key}-blank`, async () => [await downloadBlank(fileOf(f)!.path), `${slug(f.code)}-blank.pdf`]);
  const filled = (f: FormDef) => run(`${f.key}-filled`, async () => [await stampPdf(await downloadBlank(fileOf(f)!.path), f.fill!(ctx)), `${slug(f.code)}-${base}.pdf`]);
  const packet = () => run('packet', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.create();
    for (const f of forms) {
      const file = fileOf(f);
      if (!file) continue;
      const raw = await downloadBlank(file.path);
      const doc = await PDFDocument.load(f.fill ? await stampPdf(raw, f.fill(ctx)) : raw, { ignoreEncryption: true });
      for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
    }
    if (!out.getPageCount()) throw new Error('No forms are on file yet.');
    return [await out.save(), `listing-packet-${base}.pdf`];
  });

  const onFile = forms.filter((f) => fileOf(f));

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 className="font-semibold text-gray-900">Forms</h2>
        <button type="button" onClick={packet} disabled={!onFile.length || !!busy}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
          {busy === 'packet' ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Print packet
        </button>
      </div>
      <p className="text-xs text-gray-500 mb-3">Pre-filled from this listing’s paperwork answers. Opens as a PDF to review and print; nothing is signed or sent. Review every entry before the seller signs.</p>
      {error && <p className="mb-3 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">{error}</p>}
      {msg && <p className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{msg}</p>}
      {!error && stored && missingFirm && (
        <p className="mb-3 text-sm text-amber-800">Add your license numbers and firm details in the <Link href="/dashboard/listings/forms" className="underline">forms library</Link> so they print on the forms.</p>
      )}
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">For this listing</h3>
      <ul className="divide-y divide-gray-100">
        {needed.map(({ f, why }) => row(f, why))}
      </ul>
      <details className="mt-2 group">
        <summary className="cursor-pointer text-sm text-blue-700 select-none py-1.5">More forms ({more.length}): short sale, lead-based paint, HOA, vacant land, estate, guides</summary>
        <p className="text-xs text-gray-500 mb-1">Not indicated by this listing’s answers so far, but here if you need them.</p>
        <ul className="divide-y divide-gray-100">{more.map((f) => row(f))}</ul>
      </details>
    </section>
  );

  function row(f: FormDef, why?: string) {
          const file = fileOf(f);
          return (
            <li key={f.key} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-medium text-gray-900">{f.title}</p>
                <p className="text-xs text-gray-500">{f.code} · {f.who}</p>
                {why && <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-amber-800"><AlertTriangle size={12} /> {why}</p>}
              </div>
              {stored === null ? <Loader2 size={16} className="animate-spin text-gray-400" /> : file ? (
                <div className="flex gap-2">
                  <button type="button" onClick={() => blank(f)} disabled={!!busy} className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">
                    {busy === `${f.key}-blank` ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Blank
                  </button>
                  {f.fill && (
                    <button type="button" onClick={() => filled(f)} disabled={!!busy} className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-blue-300 text-blue-800 bg-blue-50 rounded-lg text-sm hover:bg-blue-100 disabled:opacity-50">
                      {busy === `${f.key}-filled` ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Pre-filled
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-xs text-gray-500">{isAdmin ? <Link href="/dashboard/listings/forms" className="text-blue-600 underline">Upload the blank</Link> : 'Not on file: ask an admin to upload it'}</span>
              )}
            </li>
          );
  }
}

/** /dashboard/listings/forms: upload the brokerage's blank forms (admins) and your details for pre-filling. */
export function FormsLibrary() {
  const { user, isAdmin } = useAuth();
  const { stored, firm, setFirm, error, reload } = useFormsLibrary();
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [firmDraft, setFirmDraft] = useState<Partial<FirmInfo> | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef<string>('');
  const draft = firmDraft ?? firm ?? {};

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const supabase = createClient();
    const results: string[] = [];
    let ok = true;
    setBusy('upload');
    setMsg(null);
    for (const file of Array.from(files)) {
      const def = target.current ? LISTING_FORMS.find((f) => f.key === target.current) : guessForm(file.name);
      if (!def) { ok = false; results.push(`${file.name}: couldn’t tell which form this is. Use the Replace button on its row.`); continue; }
      if (file.type && file.type !== 'application/pdf') { ok = false; results.push(`${file.name}: not a PDF.`); continue; }
      const bytes = await file.arrayBuffer();
      const sha = await sha256Hex(bytes);
      const path = `forms/${crypto.randomUUID()}.pdf`;
      const { error: up } = await supabase.storage.from(FORMS_BUCKET).upload(path, file, { contentType: 'application/pdf' });
      if (up) { ok = false; results.push(`${file.name}: ${up.message}`); continue; }
      const existing = stored?.find((s) => s.form_key === def.key);
      const row = { form_key: def.key, path, file_name: file.name.slice(0, 300), sha256: sha, size_bytes: file.size, uploaded_at: new Date().toISOString(), uploaded_by: user?.id };
      if (existing) await supabase.storage.from(FORMS_BUCKET).remove([existing.path]);
      const { error: dbErr } = existing
        ? await supabase.from('fanc_listing_forms').update(row).eq('id', existing.id)
        : await supabase.from('fanc_listing_forms').insert(row);
      if (dbErr) { ok = false; results.push(`${file.name}: ${isMissingTable(dbErr.message) ? MIGRATION : dbErr.message}`); continue; }
      results.push(`${def.code}: ${file.name}${def.measured.includes(sha) ? '' : ' (a different copy than the fill-in positions were measured on: check the pre-filled copy carefully)'}`);
    }
    target.current = '';
    if (picker.current) picker.current.value = '';
    setBusy('');
    setMsg({ ok, text: results.join('\n') });
    reload();
  };

  const saveFirm = async () => {
    if (!user) return;
    setBusy('firm');
    const row = Object.fromEntries(FIRM_FIELDS.map((f) => [f.key, (draft[f.key] ?? '').trim() || null]));
    const { error: e } = await createClient().from('fanc_listing_form_settings').upsert({ user_id: user.id, ...row, updated_at: new Date().toISOString() });
    setBusy('');
    if (e) setMsg({ ok: false, text: isMissingTable(e.message) ? MIGRATION : e.message });
    else {
      setFirm(draft);
      setFirmDraft(null);
      setMsg({ ok: true, text: 'Your details are saved.' });
    }
  };

  const view = async (s: StoredForm) => {
    const tab = window.open('', '_blank');
    try { showPdf(tab, await downloadBlank(s.path), s.file_name || 'form.pdf'); } catch (e) {
      tab?.close();
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Couldn’t open the form.' });
    }
  };

  return (
    <div className="max-w-3xl space-y-4 pb-10">
      <div>
        <Link href="/dashboard/listings" className="text-sm text-blue-600 hover:text-blue-800">← Listing opportunities</Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-1">Listing forms</h1>
        <p className="text-sm text-gray-600">The blank forms for a listing appointment. Each listing’s paperwork step and worksheet print them blank or pre-filled. Files are private to your brokerage’s brokers and admins.</p>
      </div>
      {error && <p className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">{error}</p>}
      {msg && <p className={`p-3 rounded-lg border text-sm whitespace-pre-line ${msg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-800'}`}>{msg.text}</p>}

      <section className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="font-semibold text-gray-900">Blank forms</h2>
          {isAdmin && (
            <button type="button" onClick={() => { target.current = ''; picker.current?.click(); }} disabled={!!busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
              {busy === 'upload' ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />} Upload PDFs
            </button>
          )}
        </div>
        {isAdmin && <p className="text-xs text-gray-500 mb-2">Select several at once: each file is matched to its form by name (e.g. “101 - Exclusive Right to Sell…”). Export them from Transact as blank forms.</p>}
        <input ref={picker} type="file" accept="application/pdf" multiple hidden onChange={(e) => upload(e.target.files)} />
        <ul className="divide-y divide-gray-100">
          {[...LISTING_FORMS].sort((x, y) => ['core', 'situational', 'reference'].indexOf(x.group) - ['core', 'situational', 'reference'].indexOf(y.group)).map((f) => {
            const s = stored?.find((x) => x.form_key === f.key);
            const exact = !!s?.sha256 && f.measured.includes(s.sha256);
            return (
              <li key={f.key} className="py-3 flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[14rem]">
                  <p className="text-sm font-medium text-gray-900">{f.title}</p>
                  <p className="text-xs text-gray-500">{f.code} · {f.revision}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{f.fills ? `Pre-fills: ${f.fills}` : 'Blank only.'}</p>
                  {s ? (
                    <p className={`mt-1 text-xs inline-flex items-center gap-1 ${exact || !f.fill ? 'text-emerald-700' : 'text-amber-800'}`}>
                      {exact || !f.fill ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                      {s.file_name ?? 'On file'} · {new Date(s.uploaded_at).toLocaleDateString()}
                      {!exact && f.fill && ' · different copy than measured: check pre-filled positions'}
                    </p>
                  ) : stored && <p className="mt-1 text-xs text-gray-400">Not uploaded</p>}
                </div>
                <div className="flex gap-2">
                  {s && <button type="button" onClick={() => view(s)} className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm hover:bg-gray-50"><Download size={14} /> Blank</button>}
                  {isAdmin && (
                    <button type="button" disabled={!!busy} onClick={() => { target.current = f.key; picker.current?.click(); }}
                      className="px-2.5 py-1.5 border border-gray-300 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50">{s ? 'Replace' : 'Upload'}</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="bg-white border border-gray-200 rounded-xl p-4">
        <h2 className="font-semibold text-gray-900">Your details on the forms</h2>
        <p className="text-xs text-gray-500 mb-3">Printed in the firm and agent blocks of the listing agreement and the Working With Real Estate Agents Disclosure. Saved for you only.</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {FIRM_FIELDS.map((f) => (
            <label key={f.key} className={`block text-sm ${f.key === 'office_address' || f.key === 'agent_contact' ? 'sm:col-span-2' : ''}`}>
              <span className="block text-gray-700 font-medium mb-1">{f.label}</span>
              <input value={draft[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setFirmDraft({ ...draft, [f.key]: e.target.value })} className={input} />
            </label>
          ))}
        </div>
        <button type="button" onClick={saveFirm} disabled={!firmDraft || busy === 'firm'}
          className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50">
          {busy === 'firm' && <Loader2 size={16} className="animate-spin" />} Save details
        </button>
      </section>
    </div>
  );
}
