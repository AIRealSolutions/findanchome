'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Building2, ExternalLink, Hammer, Home, Landmark, LineChart, Pencil, Plus, Send, Trash2, Users, Wrench,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatDate, formatMoney, type Client, type ClientTransaction } from '@/lib/clients';
import {
  HOME_STATUSES, IMPROVEMENT_CATEGORIES, PROVIDER_CATEGORIES, SELL_OUTLOOKS, VALUE_SOURCES, WATCH_BODIES, WATCH_IMPACTS,
  WATCH_STATUSES, equityChange, govLinksFor, labelOf, loadHomeDetails, nextValueUpdate,
  type ClientHome, type HomeImprovement, type HomeProvider, type HomeValue, type HomeWatchItem, type SellOutlook,
} from '@/lib/client-homes';

const inputCls = 'w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const btn = 'px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium disabled:opacity-50';
const btn2 = 'px-4 py-2 border border-gray-300 rounded-lg text-sm';
const linkBtn = 'inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800';

type Tab = 'value' | 'providers' | 'improvements' | 'gov';
type Draft = Record<string, string | boolean>;

const num = (s: string | boolean | undefined) => {
  const n = Number(String(s ?? '').replace(/[$,\s]/g, ''));
  return String(s ?? '').trim() === '' || !Number.isFinite(n) ? null : n;
};
const str = (s: string | boolean | undefined) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const today = () => new Date().toISOString().slice(0, 10);

function F({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`text-sm ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="block text-gray-500 mb-1">{label}</span>
      {children}
    </label>
  );
}

function Txt({ d, k, set, ...rest }: { d: Draft; k: string; set: (k: string, v: string | boolean) => void } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <input value={String(d[k] ?? '')} onChange={(e) => set(k, e.target.value)} className={inputCls} {...rest} />;
}

function Sel({ d, k, set, options }: { d: Draft; k: string; set: (k: string, v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <select value={String(d[k] ?? '')} onChange={(e) => set(k, e.target.value)} className={`${inputCls} bg-white`}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

const asOpts = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));

const homeDraft = (h?: Partial<ClientHome>): Draft => ({
  status: h?.status ?? 'current', is_primary: h?.is_primary ?? false, address: h?.address ?? '', city: h?.city ?? '',
  zip_code: h?.zip_code ?? '', county: h?.county ?? '', jurisdiction: h?.jurisdiction ?? '', parcel_id: h?.parcel_id ?? '',
  mls_number: h?.mls_number ?? '', listing_url: h?.listing_url ?? '', purchase_date: h?.purchase_date ?? '',
  purchase_price: h?.purchase_price != null ? String(h.purchase_price) : '', beds: h?.beds != null ? String(h.beds) : '',
  baths: h?.baths != null ? String(h.baths) : '', sqft: h?.sqft != null ? String(h.sqft) : '',
  lot_acres: h?.lot_acres != null ? String(h.lot_acres) : '', year_built: h?.year_built != null ? String(h.year_built) : '',
  flood_zone: h?.flood_zone ?? '', hoa_name: h?.hoa_name ?? '', value_update_months: String(h?.value_update_months ?? 6),
  notes: h?.notes ?? '',
});

const homeRow = (d: Draft) => ({
  status: d.status, is_primary: !!d.is_primary, address: String(d.address).trim(), city: str(d.city), zip_code: str(d.zip_code),
  county: str(d.county), jurisdiction: str(d.jurisdiction), parcel_id: str(d.parcel_id), mls_number: str(d.mls_number),
  listing_url: str(d.listing_url), purchase_date: str(d.purchase_date), purchase_price: num(d.purchase_price),
  beds: num(d.beds), baths: num(d.baths), sqft: num(d.sqft), lot_acres: num(d.lot_acres), year_built: num(d.year_built),
  flood_zone: str(d.flood_zone), hoa_name: str(d.hoa_name),
  value_update_months: Math.min(24, Math.max(0, num(d.value_update_months) ?? 6)), notes: str(d.notes),
});

/** Homes a client owns, with value updates, service providers, improvements and local government watch. */
export default function ClientHomes({ client, transactions, onChanged }: { client: Client; transactions: ClientTransaction[]; onChanged?: () => void }) {
  const [homes, setHomes] = useState<ClientHome[]>([]);
  const [values, setValues] = useState<HomeValue[]>([]);
  const [providers, setProviders] = useState<HomeProvider[]>([]);
  const [improvements, setImprovements] = useState<HomeImprovement[]>([]);
  const [watch, setWatch] = useState<HomeWatchItem[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; d: Draft } | null>(null);
  const [tab, setTab] = useState<Record<string, Tab>>({});
  const [sub, setSub] = useState<{ home: string; kind: Tab; d: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendResult, setSendResult] = useState<{ valueId: string; message: string; text?: string; subject?: string } | null>(null);

  const load = useCallback(async () => {
    const sb = createClient();
    const { data, error: err } = await sb.from('fanc_client_homes').select('*').eq('client_id', client.id)
      .order('is_primary', { ascending: false }).order('created_at');
    if (err) {
      setState(err.code === '42P01' || /does not exist|schema cache/i.test(err.message) ? 'missing' : 'ok');
      if (!/does not exist|schema cache/i.test(err.message)) setError(err.message);
      return;
    }
    const hs = (data ?? []) as ClientHome[];
    const det = await loadHomeDetails(hs.map((h) => h.id));
    setHomes(hs);
    setValues(det.values);
    setProviders(det.providers);
    setImprovements(det.improvements);
    setWatch(det.watch);
    setState('ok');
  }, [client.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true);
    setError('');
    const { error: err } = await fn();
    setBusy(false);
    if (err) {
      setError(err.message);
      return false;
    }
    await load();
    return true;
  };

  const saveHome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !String(editing.d.address).trim()) return;
    const sb = createClient();
    const row = homeRow(editing.d);
    if (row.is_primary) {
      // Only one primary home per client.
      await sb.from('fanc_client_homes').update({ is_primary: false }).eq('client_id', client.id).neq('id', editing.id ?? '00000000-0000-0000-0000-000000000000');
    }
    const ok = await run(async () => {
      if (editing.id) return sb.from('fanc_client_homes').update(row).eq('id', editing.id);
      const tx = transactions.find((t) => t.property_address && t.property_address.trim().toLowerCase() === row.address.toLowerCase());
      const ins = await sb.from('fanc_client_homes').insert({ ...row, client_id: client.id, transaction_id: tx?.id ?? null }).select('id').single();
      if (!ins.error && row.purchase_price && row.purchase_date) {
        await sb.from('fanc_home_values').insert({ home_id: ins.data.id, as_of: row.purchase_date, value: row.purchase_price, source: 'purchase', notes: 'Purchase price' });
      }
      return ins;
    });
    if (ok) {
      setEditing(null);
      onChanged?.();
    }
  };

  const deleteHome = (h: ClientHome) => {
    if (!confirm(`Remove ${h.address} and its values, providers, improvements and watch items?`)) return;
    run(() => createClient().from('fanc_client_homes').delete().eq('id', h.id));
  };

  const setOutlook = (h: ClientHome, v: SellOutlook) => run(() => createClient().from('fanc_client_homes').update({ sell_outlook: v }).eq('id', h.id));

  const startNew = () => {
    const bought = transactions.find((t) => (t.side === 'buyer' || t.side === 'both') && !homes.some((h) => h.transaction_id === t.id));
    setEditing({
      id: null,
      d: homeDraft({
        is_primary: homes.length === 0,
        address: bought?.property_address ?? client.address_line1 ?? '', city: bought?.city ?? client.city ?? '',
        zip_code: bought?.zip_code ?? client.zip_code ?? '', jurisdiction: bought?.city ?? client.city ?? '',
        purchase_date: bought?.closing_date ?? client.home_anniversary ?? null, purchase_price: bought?.sale_price ?? null,
        mls_number: bought?.mls_number ?? null,
      }),
    });
  };

  const saveSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sub) return;
    const sb = createClient();
    const d = sub.d;
    const base = { home_id: sub.home };
    const ok = await run(() => {
      switch (sub.kind) {
        case 'value':
          return sb.from('fanc_home_values').insert({ ...base, as_of: str(d.as_of) ?? today(), value: num(d.value), low: num(d.low), high: num(d.high), source: d.source, notes: str(d.notes) });
        case 'providers':
          return sb.from('fanc_home_providers').insert({
            ...base, category: d.category, company: String(d.company).trim(), contact_name: str(d.contact_name), phone: str(d.phone),
            email: str(d.email), website: str(d.website), account_number: str(d.account_number), last_service: str(d.last_service),
            next_service: str(d.next_service), notes: str(d.notes), shared_with_client: !!d.shared_with_client,
          });
        case 'improvements':
          return sb.from('fanc_home_improvements').insert({
            ...base, done_on: str(d.done_on), category: d.category, description: String(d.description).trim(), cost: num(d.cost),
            contractor: str(d.contractor), permit_number: str(d.permit_number), warranty_until: str(d.warranty_until), notes: str(d.notes),
          });
        default:
          return sb.from('fanc_home_watch').insert({
            ...base, body: d.body, title: String(d.title).trim(), case_number: str(d.case_number), meeting_date: str(d.meeting_date),
            status: d.status, impact: d.impact, url: str(d.url), summary: str(d.summary), shared_with_client: !!d.shared_with_client,
          });
      }
    });
    if (ok) setSub(null);
  };

  const removeRow = (table: string, id: string, what: string) => {
    if (!confirm(`Delete ${what}?`)) return;
    run(() => createClient().from(table).delete().eq('id', id));
  };
  const toggleShare = (table: string, id: string, v: boolean) => run(() => createClient().from(table).update({ shared_with_client: v }).eq('id', id));

  const sendValue = async (v: HomeValue) => {
    setBusy(true);
    setSendResult(null);
    const { data: { session } } = await createClient().auth.getSession();
    const res = session && await fetch('/api/home-value-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ valueId: v.id }),
    }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : { error: 'Could not reach the server.' };
    setBusy(false);
    setSendResult({ valueId: v.id, message: j.sent ? 'Sent. It now shows on their My Home page.' : (j.message ?? j.error ?? 'Not sent.'), text: j.text, subject: j.subject });
    load();
    onChanged?.();
  };

  const openSub = (home: string, kind: Tab) => {
    const defaults: Record<Tab, Draft> = {
      value: { as_of: today(), value: '', low: '', high: '', source: 'broker_opinion', notes: '' },
      providers: { category: PROVIDER_CATEGORIES[0], company: '', contact_name: '', phone: '', email: '', website: '', account_number: '', last_service: '', next_service: '', notes: '', shared_with_client: true },
      improvements: { done_on: '', category: IMPROVEMENT_CATEGORIES[0], description: '', cost: '', contractor: '', permit_number: '', warranty_until: '', notes: '' },
      gov: { body: 'planning_board', title: '', case_number: '', meeting_date: '', status: 'upcoming', impact: 'watch', url: '', summary: '', shared_with_client: false },
    };
    setSub({ home, kind, d: defaults[kind] });
  };

  if (state === 'missing') {
    return (
      <section className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500 mb-2">Homes</h2>
        <p className="text-sm text-gray-600">Run <code>supabase-migrations/client_homes.sql</code> in Supabase to start tracking this client&apos;s homes.</p>
      </section>
    );
  }

  const setE = (k: string, v: string | boolean) => setEditing((x) => x && { ...x, d: { ...x.d, [k]: v } });
  const setS = (k: string, v: string | boolean) => setSub((x) => x && { ...x, d: { ...x.d, [k]: v } });
  const ymd = today();

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Homes</h2>
        {!editing && <button onClick={startNew} className={linkBtn}><Plus size={14} /> Add home</button>}
      </div>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      {editing && (
        <form onSubmit={saveHome} className="grid sm:grid-cols-2 gap-3 mb-4 p-3 bg-gray-50 rounded-lg">
          <F label="Address *" wide><Txt d={editing.d} k="address" set={setE} required /></F>
          <F label="City"><Txt d={editing.d} k="city" set={setE} /></F>
          <F label="Zip"><Txt d={editing.d} k="zip_code" set={setE} maxLength={10} /></F>
          <F label="County"><Txt d={editing.d} k="county" set={setE} placeholder="e.g. Brunswick" /></F>
          <F label="Zoning jurisdiction (town)"><Txt d={editing.d} k="jurisdiction" set={setE} placeholder="e.g. Oak Island, or county if unincorporated" /></F>
          <F label="Status"><Sel d={editing.d} k="status" set={setE} options={HOME_STATUSES} /></F>
          <label className="flex items-center gap-2 text-sm text-gray-700 self-end pb-2">
            <input type="checkbox" checked={!!editing.d.is_primary} onChange={(e) => setE('is_primary', e.target.checked)} className="rounded" /> Their present (primary) home
          </label>
          <F label="Purchase date"><Txt d={editing.d} k="purchase_date" set={setE} type="date" /></F>
          <F label="Purchase price"><Txt d={editing.d} k="purchase_price" set={setE} inputMode="numeric" placeholder="$" /></F>
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <F label="Beds"><Txt d={editing.d} k="beds" set={setE} inputMode="decimal" /></F>
            <F label="Baths"><Txt d={editing.d} k="baths" set={setE} inputMode="decimal" /></F>
            <F label="Heated sq ft"><Txt d={editing.d} k="sqft" set={setE} inputMode="numeric" /></F>
            <F label="Year built"><Txt d={editing.d} k="year_built" set={setE} inputMode="numeric" /></F>
            <F label="Lot (acres)"><Txt d={editing.d} k="lot_acres" set={setE} inputMode="decimal" /></F>
            <F label="Flood zone"><Txt d={editing.d} k="flood_zone" set={setE} placeholder="AE, X…" /></F>
          </div>
          <F label="Parcel ID"><Txt d={editing.d} k="parcel_id" set={setE} /></F>
          <F label="MLS #"><Txt d={editing.d} k="mls_number" set={setE} /></F>
          <F label="HOA"><Txt d={editing.d} k="hoa_name" set={setE} /></F>
          <F label="Send value update every (months, 0 = off)"><Txt d={editing.d} k="value_update_months" set={setE} type="number" min={0} max={24} /></F>
          <F label="Listing link (Flexmls share, etc.)" wide><Txt d={editing.d} k="listing_url" set={setE} type="url" /></F>
          <F label="Private notes (not shown to client)" wide>
            <textarea value={String(editing.d.notes)} onChange={(e) => setE('notes', e.target.value)} rows={2} className={inputCls} />
          </F>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" disabled={busy} className={btn}>Save home</button>
            <button type="button" onClick={() => setEditing(null)} className={btn2}>Cancel</button>
          </div>
        </form>
      )}

      {state === 'loading' ? <p className="text-sm text-gray-500">Loading…</p> : homes.length === 0 && !editing ? (
        <p className="text-sm text-gray-500">
          No homes tracked yet. Add the home they live in to send value updates and keep their service providers,
          improvements and local planning items in one place.
        </p>
      ) : (
        <div className="space-y-5">
          {homes.map((h) => {
            const t = tab[h.id] ?? 'value';
            const hv = values.filter((v) => v.home_id === h.id);
            const hp = providers.filter((p) => p.home_id === h.id);
            const hi = improvements.filter((i) => i.home_id === h.id);
            const hw = watch.filter((w) => w.home_id === h.id);
            const eq = equityChange(h);
            const due = nextValueUpdate(h);
            const outlook = SELL_OUTLOOKS.find((o) => o.value === h.sell_outlook) ?? SELL_OUTLOOKS[0];
            const invested = hi.reduce((s, i) => s + (i.cost ?? 0), 0);
            const facts = [
              h.beds != null && `${h.beds} bd`, h.baths != null && `${h.baths} ba`, h.sqft && `${h.sqft.toLocaleString()} sq ft`,
              h.year_built && `built ${h.year_built}`, h.lot_acres && `${h.lot_acres} ac`, h.flood_zone && `flood zone ${h.flood_zone}`,
              h.hoa_name && `HOA: ${h.hoa_name}`, h.parcel_id && `parcel ${h.parcel_id}`, h.mls_number && `MLS ${h.mls_number}`,
            ].filter(Boolean);
            const subOpen = sub?.home === h.id && sub.kind === t ? sub : null;
            return (
              <article key={h.id} className="border border-gray-200 rounded-lg">
                <header className="p-4 flex flex-wrap gap-3 items-start">
                  <Home className="text-blue-600 mt-0.5 shrink-0" size={20} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-gray-900">
                      {h.address}
                      {h.is_primary && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 align-middle">Present home</span>}
                      {h.status !== 'current' && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 align-middle">{labelOf(HOME_STATUSES, h.status)}</span>}
                    </div>
                    <div className="text-sm text-gray-600">{[h.city, h.state, h.zip_code].filter(Boolean).join(', ')}{h.county && ` · ${h.county.replace(/\s+county$/i, '')} County`}</div>
                    {facts.length > 0 && <div className="text-xs text-gray-500 mt-1">{facts.join(' · ')}</div>}
                    {h.notes && <div className="text-xs text-gray-500 mt-1 italic whitespace-pre-wrap">{h.notes}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    {h.listing_url && <a href={h.listing_url} target="_blank" rel="noopener noreferrer" className={linkBtn} title="Open listing"><ExternalLink size={14} /> Listing</a>}
                    <button onClick={() => setEditing({ id: h.id, d: homeDraft(h) })} className="p-1 text-gray-500 hover:text-blue-600" title="Edit home"><Pencil size={16} /></button>
                    <button onClick={() => deleteHome(h)} className="p-1 text-gray-500 hover:text-red-600" title="Remove home"><Trash2 size={16} /></button>
                  </div>
                </header>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-100 border-y border-gray-100 text-sm">
                  <div className="bg-white p-3">
                    <div className="text-xs text-gray-500">Purchased</div>
                    <div className="font-medium">{formatMoney(h.purchase_price) || '—'}</div>
                    <div className="text-xs text-gray-500">{formatDate(h.purchase_date)}</div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-xs text-gray-500">Estimated value</div>
                    <div className="font-medium">{formatMoney(h.estimated_value) || '—'}</div>
                    <div className="text-xs text-gray-500">{h.value_as_of && `as of ${formatDate(h.value_as_of)}`}</div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-xs text-gray-500">Change since purchase</div>
                    <div className={`font-medium ${eq && eq.dollars < 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {eq ? `${eq.dollars >= 0 ? '+' : '−'}${formatMoney(Math.abs(eq.dollars))}` : '—'}
                    </div>
                    <div className="text-xs text-gray-500">{eq && `${eq.pct >= 0 ? '+' : ''}${eq.pct.toFixed(0)}%`}</div>
                  </div>
                  <div className="bg-white p-3">
                    <div className="text-xs text-gray-500">Selling outlook</div>
                    <select aria-label="Selling outlook" value={h.sell_outlook} disabled={busy} onChange={(e) => setOutlook(h, e.target.value as SellOutlook)}
                      className={`mt-0.5 text-xs rounded px-1.5 py-1 border-0 ${outlook.tone}`}>
                      {SELL_OUTLOOKS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    {due && <div className={`text-xs mt-1 ${due <= ymd ? 'text-orange-700 font-medium' : 'text-gray-500'}`}>Value update {due <= ymd ? 'due now' : `due ${formatDate(due)}`}</div>}
                  </div>
                </div>

                <nav className="flex gap-1 px-3 pt-3 overflow-x-auto" role="tablist">
                  {([
                    ['value', 'Value', LineChart, hv.length],
                    ['providers', 'Service providers', Users, hp.length],
                    ['improvements', 'Improvements', Hammer, hi.length],
                    ['gov', 'Local government', Landmark, hw.length],
                  ] as const).map(([k, label, Icon, n]) => (
                    <button key={k} role="tab" aria-selected={t === k} onClick={() => setTab({ ...tab, [h.id]: k })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm whitespace-nowrap ${t === k ? 'bg-blue-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>
                      <Icon size={14} /> {label}{n > 0 && <span className="opacity-75">({n})</span>}
                    </button>
                  ))}
                </nav>

                <div className="p-4">
                  {!subOpen && (
                    <div className="flex justify-end mb-2">
                      <button onClick={() => openSub(h.id, t)} className={linkBtn}>
                        <Plus size={14} /> {{ value: 'Add value', providers: 'Add provider', improvements: 'Add improvement', gov: 'Add item to watch' }[t]}
                      </button>
                    </div>
                  )}

                  {subOpen && (
                    <form onSubmit={saveSub} className="grid sm:grid-cols-2 gap-3 mb-4 p-3 bg-gray-50 rounded-lg">
                      {t === 'value' && <>
                        <F label="Value *"><Txt d={subOpen.d} k="value" set={setS} inputMode="numeric" placeholder="$" required /></F>
                        <F label="As of"><Txt d={subOpen.d} k="as_of" set={setS} type="date" /></F>
                        <F label="Low (optional)"><Txt d={subOpen.d} k="low" set={setS} inputMode="numeric" placeholder="$" /></F>
                        <F label="High (optional)"><Txt d={subOpen.d} k="high" set={setS} inputMode="numeric" placeholder="$" /></F>
                        <F label="Source" wide><Sel d={subOpen.d} k="source" set={setS} options={VALUE_SOURCES} /></F>
                        <F label="Note to the client (comps, market trend)" wide>
                          <textarea value={String(subOpen.d.notes)} onChange={(e) => setS('notes', e.target.value)} rows={3} className={inputCls}
                            placeholder="e.g. Three similar homes on NE 60th–65th sold this fall between $395k and $425k." />
                        </F>
                      </>}
                      {t === 'providers' && <>
                        <F label="Type"><Sel d={subOpen.d} k="category" set={setS} options={asOpts(PROVIDER_CATEGORIES)} /></F>
                        <F label="Company *"><Txt d={subOpen.d} k="company" set={setS} required /></F>
                        <F label="Contact name"><Txt d={subOpen.d} k="contact_name" set={setS} /></F>
                        <F label="Phone"><Txt d={subOpen.d} k="phone" set={setS} type="tel" /></F>
                        <F label="Email"><Txt d={subOpen.d} k="email" set={setS} type="email" /></F>
                        <F label="Website"><Txt d={subOpen.d} k="website" set={setS} type="url" /></F>
                        <F label="Account / policy #"><Txt d={subOpen.d} k="account_number" set={setS} /></F>
                        <div className="grid grid-cols-2 gap-3">
                          <F label="Last service"><Txt d={subOpen.d} k="last_service" set={setS} type="date" /></F>
                          <F label="Next service"><Txt d={subOpen.d} k="next_service" set={setS} type="date" /></F>
                        </div>
                        <F label="Notes" wide><Txt d={subOpen.d} k="notes" set={setS} /></F>
                        <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
                          <input type="checkbox" checked={!!subOpen.d.shared_with_client} onChange={(e) => setS('shared_with_client', e.target.checked)} className="rounded" /> Show on their My Home page
                        </label>
                      </>}
                      {t === 'improvements' && <>
                        <F label="What was done *" wide><Txt d={subOpen.d} k="description" set={setS} required placeholder="e.g. New architectural shingle roof" /></F>
                        <F label="Type"><Sel d={subOpen.d} k="category" set={setS} options={asOpts(IMPROVEMENT_CATEGORIES)} /></F>
                        <F label="Completed"><Txt d={subOpen.d} k="done_on" set={setS} type="date" /></F>
                        <F label="Cost"><Txt d={subOpen.d} k="cost" set={setS} inputMode="numeric" placeholder="$" /></F>
                        <F label="Contractor"><Txt d={subOpen.d} k="contractor" set={setS} /></F>
                        <F label="Permit #"><Txt d={subOpen.d} k="permit_number" set={setS} /></F>
                        <F label="Warranty until"><Txt d={subOpen.d} k="warranty_until" set={setS} type="date" /></F>
                        <F label="Notes" wide><Txt d={subOpen.d} k="notes" set={setS} /></F>
                      </>}
                      {t === 'gov' && <>
                        <F label="Board"><Sel d={subOpen.d} k="body" set={setS} options={WATCH_BODIES} /></F>
                        <F label="Meeting date"><Txt d={subOpen.d} k="meeting_date" set={setS} type="date" /></F>
                        <F label="Item *" wide><Txt d={subOpen.d} k="title" set={setS} required placeholder="e.g. Rezoning request, 6300 block E Oak Island Dr" /></F>
                        <F label="Case #"><Txt d={subOpen.d} k="case_number" set={setS} /></F>
                        <F label="Status"><Sel d={subOpen.d} k="status" set={setS} options={WATCH_STATUSES} /></F>
                        <F label="Impact"><Sel d={subOpen.d} k="impact" set={setS} options={WATCH_IMPACTS} /></F>
                        <F label="Agenda / packet link"><Txt d={subOpen.d} k="url" set={setS} type="url" /></F>
                        <F label="Summary (what it means for them)" wide>
                          <textarea value={String(subOpen.d.summary)} onChange={(e) => setS('summary', e.target.value)} rows={3} className={inputCls} />
                        </F>
                        <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
                          <input type="checkbox" checked={!!subOpen.d.shared_with_client} onChange={(e) => setS('shared_with_client', e.target.checked)} className="rounded" /> Show on their My Home page
                        </label>
                      </>}
                      <div className="sm:col-span-2 flex gap-2">
                        <button type="submit" disabled={busy} className={btn}>Save</button>
                        <button type="button" onClick={() => setSub(null)} className={btn2}>Cancel</button>
                      </div>
                    </form>
                  )}

                  {t === 'value' && (hv.length === 0 ? <p className="text-sm text-gray-500">No values yet. Add a broker price opinion or CMA, then send it to {client.first_name}.</p> : (
                    <ul className="divide-y divide-gray-100">
                      {hv.map((v) => (
                        <li key={v.id} className="py-2.5 text-sm">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="font-medium text-gray-900">{formatMoney(v.value)}</span>
                            {v.low && v.high && <span className="text-gray-500">{formatMoney(v.low)}–{formatMoney(v.high)}</span>}
                            <span className="text-gray-600">{labelOf(VALUE_SOURCES, v.source)} · {formatDate(v.as_of)}</span>
                            <span className="flex-1" />
                            {v.source !== 'purchase' && (v.sent_at
                              ? <span className="text-xs text-green-700">Sent {formatDate(v.sent_at)}</span>
                              : <button disabled={busy} onClick={() => sendValue(v)} className={linkBtn}><Send size={14} /> Send to client</button>)}
                            <button onClick={() => removeRow('fanc_home_values', v.id, 'this value')} className="p-1 text-gray-400 hover:text-red-600" title="Delete value"><Trash2 size={14} /></button>
                          </div>
                          {v.notes && v.source !== 'purchase' && <p className="text-gray-500 mt-0.5 whitespace-pre-wrap">{v.notes}</p>}
                          {sendResult?.valueId === v.id && (
                            <div className="mt-2 p-3 bg-blue-50 border border-blue-100 rounded-lg">
                              <p className="text-blue-900">{sendResult.message}</p>
                              {sendResult.text && (
                                <>
                                  <p className="mt-2 text-xs font-medium text-gray-600">Subject: {sendResult.subject}</p>
                                  <textarea readOnly value={sendResult.text} rows={8} className={`${inputCls} mt-1 text-xs bg-white`} onFocus={(e) => e.target.select()} />
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  ))}

                  {t === 'providers' && (hp.length === 0 ? <p className="text-sm text-gray-500">Who services this home? Add their HVAC, pest/termite, insurance, roofer and others so you (and they) always know who to call.</p> : (
                    <ul className="divide-y divide-gray-100">
                      {hp.map((p) => (
                        <li key={p.id} className="py-2.5 text-sm flex gap-3 items-start">
                          <Wrench size={16} className="text-gray-400 mt-0.5 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div><span className="font-medium text-gray-900">{p.company}</span> <span className="text-gray-500">· {p.category}</span></div>
                            <div className="text-gray-600">
                              {[p.contact_name, p.phone && <a key="p" href={`tel:${p.phone}`} className="text-blue-600 hover:underline">{p.phone}</a>,
                                p.email && <a key="e" href={`mailto:${p.email}`} className="text-blue-600 hover:underline">{p.email}</a>,
                                p.website && <a key="w" href={p.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">website</a>,
                                p.account_number && `acct ${p.account_number}`].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}
                            </div>
                            {(p.last_service || p.next_service) && (
                              <div className="text-xs text-gray-500">
                                {p.last_service && `Last service ${formatDate(p.last_service)}`}{p.last_service && p.next_service && ' · '}
                                {p.next_service && <span className={p.next_service <= ymd ? 'text-orange-700 font-medium' : ''}>Next {formatDate(p.next_service)}</span>}
                              </div>
                            )}
                            {p.notes && <div className="text-xs text-gray-500">{p.notes}</div>}
                          </div>
                          <label className="flex items-center gap-1 text-xs text-gray-500 whitespace-nowrap" title="Show on their My Home page">
                            <input type="checkbox" checked={p.shared_with_client} disabled={busy} onChange={(e) => toggleShare('fanc_home_providers', p.id, e.target.checked)} className="rounded" /> Shared
                          </label>
                          <button onClick={() => removeRow('fanc_home_providers', p.id, p.company)} className="p-1 text-gray-400 hover:text-red-600" title="Delete provider"><Trash2 size={14} /></button>
                        </li>
                      ))}
                    </ul>
                  ))}

                  {t === 'improvements' && (hi.length === 0 ? <p className="text-sm text-gray-500">Record roofs, HVAC, renovations and storm upgrades with cost and permit numbers. It helps with insurance, taxes and pricing the home when they sell.</p> : (
                    <>
                      <ul className="divide-y divide-gray-100">
                        {hi.map((i) => (
                          <li key={i.id} className="py-2.5 text-sm flex gap-3 items-start">
                            <Building2 size={16} className="text-gray-400 mt-0.5 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <div><span className="font-medium text-gray-900">{i.description}</span> <span className="text-gray-500">· {i.category}</span></div>
                              <div className="text-gray-600">
                                {[i.done_on && formatDate(i.done_on), i.cost != null && formatMoney(i.cost), i.contractor, i.permit_number && `permit ${i.permit_number}`,
                                  i.warranty_until && `warranty to ${formatDate(i.warranty_until)}`].filter(Boolean).join(' · ')}
                              </div>
                              {i.notes && <div className="text-xs text-gray-500">{i.notes}</div>}
                            </div>
                            <button onClick={() => removeRow('fanc_home_improvements', i.id, i.description)} className="p-1 text-gray-400 hover:text-red-600" title="Delete improvement"><Trash2 size={14} /></button>
                          </li>
                        ))}
                      </ul>
                      {invested > 0 && <p className="mt-2 text-sm text-gray-600">Recorded improvements: <strong>{formatMoney(invested)}</strong></p>}
                    </>
                  ))}

                  {t === 'gov' && (
                    <>
                      {hw.length === 0 ? (
                        <p className="text-sm text-gray-500 mb-3">Track rezonings, variances, ordinance changes and projects near this home from the planning board, board of adjustment and council.</p>
                      ) : (
                        <ul className="divide-y divide-gray-100 mb-3">
                          {hw.map((w) => {
                            const imp = WATCH_IMPACTS.find((x) => x.value === w.impact) ?? WATCH_IMPACTS[0];
                            return (
                              <li key={w.id} className="py-2.5 text-sm flex gap-3 items-start">
                                <Landmark size={16} className="text-gray-400 mt-0.5 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium text-gray-900">{w.title}</span>
                                    <span className={`text-xs px-1.5 py-0.5 rounded ${imp.tone}`}>{imp.label}</span>
                                  </div>
                                  <div className="text-gray-600">
                                    {[labelOf(WATCH_BODIES, w.body), w.meeting_date && formatDate(w.meeting_date), labelOf(WATCH_STATUSES, w.status), w.case_number && `case ${w.case_number}`].filter(Boolean).join(' · ')}
                                    {w.url && <> · <a href={w.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">agenda</a></>}
                                  </div>
                                  {w.summary && <div className="text-gray-500 whitespace-pre-wrap">{w.summary}</div>}
                                </div>
                                <label className="flex items-center gap-1 text-xs text-gray-500 whitespace-nowrap" title="Show on their My Home page">
                                  <input type="checkbox" checked={w.shared_with_client} disabled={busy} onChange={(e) => toggleShare('fanc_home_watch', w.id, e.target.checked)} className="rounded" /> Shared
                                </label>
                                <button onClick={() => removeRow('fanc_home_watch', w.id, w.title)} className="p-1 text-gray-400 hover:text-red-600" title="Delete item"><Trash2 size={14} /></button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <div className="grid sm:grid-cols-3 gap-3">
                        {govLinksFor(h).map((g) => (
                          <div key={g.title} className="text-sm">
                            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{g.title}</div>
                            <ul className="space-y-1">
                              {g.links.map((l) => (
                                <li key={l.url}>
                                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">{l.label} <ExternalLink size={11} /></a>
                                  {l.note && <div className="text-xs text-gray-500">{l.note}</div>}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
