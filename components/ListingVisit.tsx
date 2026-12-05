'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleSlash, ImagePlus, Loader2, MapPin, Sparkles, Trash2,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { COUNTY_NAMES } from '@/lib/lifestyles';
import { formatMoney } from '@/lib/clients';
import {
  deletePhoto, locationColumns, ownerDisplayName, photoUrls, preparePhotos, uploadPhotosReturning, type ParcelRecord,
} from '@/lib/field';
import {
  CONDITIONS, OCCUPANCY, PROPERTY_TYPES, REASONS, SELLER_TIMELINES, changeListingStage, inDays, logListingActivity,
  opportunityTitle, type ListingOpportunity, type ListingPhoto,
} from '@/lib/listings';
import {
  ALL_SHOTS, CONSTRUCTIONS, FEATURE_GROUPS, FLOOD_ZONES, FOUNDATIONS, GARAGES, HOA_FREQ, HVAC_TYPES, LOCKBOX, NEXT_STEPS, PRIVATE_SHOTS,
  ROOF_TYPES, SEWER, SHOT_LIST, STORIES, WATER, areaBackground, communityLink, parcelSubdivision, recordFacts, shotKeyOf, visitProgress,
  type VisitData,
} from '@/lib/listing-visit';
import { LocationResearch, type Located } from './FieldCapture';
import { FlagList, PaperworkStep } from './ListingPaperwork';
import { answersOf, paperworkFlags, paperworkProgress, prefill } from '@/lib/listing-paperwork';

const STEPS = ['Arrival', 'The home', 'Photos', 'Features', 'Seller', 'Paperwork', 'Wrap-up'] as const;
type Step = (typeof STEPS)[number];

const input = 'w-full px-3 py-2.5 border border-gray-300 rounded-lg text-base sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white';

/** Opportunity columns the visit edits, as typed text. */
const COLS = [
  'owner_name', 'owner_phone', 'owner_email', 'property_address', 'city', 'county', 'zip_code', 'property_type', 'bedrooms', 'bathrooms', 'sqft',
  'year_built', 'lot_acres', 'condition', 'occupancy', 'reason', 'timeline', 'price_expectation', 'mortgage_balance', 'estimated_value',
] as const;
type Col = (typeof COLS)[number];
type Cols = Record<Col, string>;
const NUMERIC: Partial<Record<Col, [number, number]>> = {
  bedrooms: [0, 99], bathrooms: [0, 99], sqft: [1, 100000], year_built: [1700, 2100], lot_acres: [0, 99999999],
  price_expectation: [1, 9999999999], mortgage_balance: [0, 9999999999], estimated_value: [1, 9999999999],
};
const toNum = (v: string, [min, max]: [number, number]) => {
  const n = Number(v.replace(/[$,\s]/g, ''));
  return v.trim() === '' || !Number.isFinite(n) || n < min || n > max ? null : n;
};
const colsOf = (o: ListingOpportunity): Cols => Object.fromEntries(COLS.map((c) => [c, o[c] == null ? '' : String(o[c])])) as Cols;

function Field({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block text-sm ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="block text-gray-700 font-medium mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-500 mt-1">{hint}</span>}
    </label>
  );
}

function Pick({ value, onChange, options, placeholder = 'Choose…' }: {
  value: string; onChange: (v: string) => void; options: (string | { value: string; label: string })[]; placeholder?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={input}>
      <option value="">{placeholder}</option>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  );
}

function Chips({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => onChange(value === o ? '' : o)} aria-pressed={value === o}
          className={`px-3 py-1.5 rounded-full text-sm border ${value === o ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 text-gray-700 hover:border-blue-400'}`}>{o}</button>
      ))}
    </div>
  );
}

function Card({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="font-semibold text-gray-900">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * The listing visit: a guided walkthrough for the appointment at the home. Everything saves as you go (the
 * details every few seconds, each photo the moment it's taken), so a dropped signal or a closed tab loses nothing.
 */
export default function ListingVisit({ id }: { id: string }) {
  const router = useRouter();
  const { user, profile, loading: authLoading, isAdmin, isBroker } = useAuth();
  const author = { id: user?.id ?? '', name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || user?.email || 'Broker' };

  const [opp, setOpp] = useState<ListingOpportunity | null>(null);
  const [cols, setCols] = useState<Cols | null>(null);
  const [visit, setVisit] = useState<VisitData>({});
  const [loc, setLoc] = useState<Located>({ point: null, source: null, parcel: null, address: null });
  const [locDirty, setLocDirty] = useState(false);
  const [photos, setPhotos] = useState<ListingPhoto[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [step, setStep] = useState<Step>('Arrival');
  const [loadError, setLoadError] = useState('');
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState('');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [uploading, setUploading] = useState<Record<string, number>>({});
  const [photoError, setPhotoError] = useState('');
  const [arming, setArming] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [moveToPresented, setMoveToPresented] = useState(true);
  const [wrapNote, setWrapNote] = useState('');

  // ── Load ──
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const [{ data: o, error }, { data: ph }] = await Promise.all([
        supabase.from('fanc_listing_opportunities').select('*').eq('id', id).maybeSingle(),
        supabase.from('fanc_listing_photos').select('*').eq('opportunity_id', id).order('sort').order('created_at'),
      ]);
      if (cancelled) return;
      if (error || !o) return setLoadError(error?.message || 'This opportunity was not found, or you do not have access to it.');
      const opportunity = o as ListingOpportunity;
      const list = (ph ?? []) as ListingPhoto[];
      setOpp(opportunity);
      setCols(colsOf(opportunity));
      setVisit((opportunity.visit_data as VisitData | null) ?? {});
      setLoc({
        point: opportunity.latitude != null && opportunity.longitude != null ? { lat: Number(opportunity.latitude), lng: Number(opportunity.longitude) } : null,
        source: opportunity.location_source, parcel: (opportunity.parcel_data as unknown as ParcelRecord | null) ?? null, address: null,
      });
      setPhotos(list);
      setUrls(await photoUrls(list));
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, id]);

  // ── Save (debounced autosave) ──
  const latest = useRef({ cols, visit, loc, locDirty });
  useEffect(() => {
    latest.current = { cols, visit, loc, locDirty };
  }, [cols, visit, loc, locDirty]);

  const save = useCallback(async () => {
    const { cols: c, visit: v, loc: l, locDirty: ld } = latest.current;
    if (!c || !opp) return true;
    setSaveState('saving');
    const updates: Record<string, unknown> = {
      owner_name: c.owner_name.trim() || opp.owner_name,
      visit_data: v,
      visited_at: opp.visited_at ?? new Date().toISOString(),
    };
    for (const k of COLS) {
      if (k === 'owner_name') continue;
      const range = NUMERIC[k];
      updates[k] = range ? toNum(c[k], range) : c[k].trim() || null;
    }
    if (typeof updates.owner_email === 'string') updates.owner_email = (updates.owner_email as string).toLowerCase();
    if (ld) Object.assign(updates, locationColumns(l));
    const { error } = await createClient().from('fanc_listing_opportunities').update(updates).eq('id', opp.id);
    if (error) {
      setSaveState('error');
      setSaveError(/visit_data|visited_at|column/i.test(error.message)
        ? 'The visit columns are missing in the database. Run supabase-migrations/listing_visit.sql in Supabase, then try again.'
        : error.message);
      return false;
    }
    if (ld) setLocDirty(false);
    setOpp((p) => (p ? { ...p, visited_at: (updates.visited_at as string) ?? p.visited_at } : p));
    setSaveState('saved');
    setSaveError('');
    setSavedAt(new Date());
    return true;
  }, [opp]);

  // Every edit bumps rev; the latest one saves 1.5 s after typing stops.
  const [rev, setRev] = useState(0);
  const touch = () => {
    setRev((r) => r + 1);
    setSaveState('dirty');
  };
  useEffect(() => {
    if (!rev) return;
    const t = setTimeout(save, 1500);
    return () => clearTimeout(t);
  }, [rev, save]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (saveState === 'dirty' || saveState === 'saving' || Object.keys(uploading).length) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [saveState, uploading]);

  const set = (k: Col, v: string) => {
    setCols((c) => (c ? { ...c, [k]: v } : c));
    touch();
  };
  const sv = <K extends keyof VisitData>(k: K, v: VisitData[K]) => {
    setVisit((x) => ({ ...x, [k]: v }));
    touch();
  };

  const area = useMemo(() => areaBackground({ county: cols?.county ?? null, city: cols?.city ?? null }, visit.subdivision), [cols?.county, cols?.city, visit.subdivision]);
  const progress = useMemo(() => {
    if (!cols) return { done: 0, total: 1, missing: [] as string[] };
    const o: Partial<ListingOpportunity> = {
      property_address: cols.property_address, owner_phone: cols.owner_phone, owner_email: cols.owner_email,
      bedrooms: toNum(cols.bedrooms, [0, 99]), bathrooms: toNum(cols.bathrooms, [0, 99]), sqft: toNum(cols.sqft, [1, 100000]),
      year_built: toNum(cols.year_built, [1700, 2100]), reason: cols.reason, timeline: cols.timeline,
    };
    return visitProgress(o, visit, photos.filter((p) => !PRIVATE_SHOTS.includes(shotKeyOf(p.caption) ?? '')).length);
  }, [cols, visit, photos]);

  // ── Location: fill blanks from the parcel; never overwrite what was typed ──
  const onLocated = (v: Located) => {
    setLoc(v);
    setLocDirty(true);
    touch();
    const p = v.parcel;
    setCols((c) => c && ({
      ...c,
      property_address: c.property_address || v.address?.address || '',
      city: c.city || v.address?.city || '',
      zip_code: c.zip_code || v.address?.zip?.slice(0, 10) || '',
      county: c.county || (v.address?.county ?? '').toLowerCase().replace(/ county$/, '').replace(/\s+/g, '-'),
      owner_name: c.owner_name && c.owner_name !== 'Owner unknown' ? c.owner_name : ownerDisplayName(p?.owner ?? null) || c.owner_name,
      lot_acres: c.lot_acres || (p?.acres ? String(Number(p.acres.toFixed(2))) : ''),
      year_built: c.year_built || (p?.yearBuilt && p.yearBuilt > 1700 ? String(p.yearBuilt) : ''),
    }));
    const sub = parcelSubdivision(p);
    if (sub) setVisit((x) => ({ ...x, subdivision: x.subdivision || sub }));
  };

  // ── Photos: each shot uploads as soon as it's taken ──
  const fileInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const target = useRef<string>('');
  const shoot = (shotKey: string, fromLibrary = false) => {
    target.current = shotKey;
    (fromLibrary ? libraryInput : fileInput).current?.click();
  };
  const onFiles = async (files: FileList | null) => {
    const shotKey = target.current;
    if (!files?.length || !opp) return;
    const label = ALL_SHOTS.find((s) => s.key === shotKey)?.label ?? 'Other';
    setUploading((u) => ({ ...u, [shotKey]: (u[shotKey] ?? 0) + files.length }));
    setPhotoError('');
    const ready = (await preparePhotos(files)).map((p) => ({ ...p, caption: label }));
    const index = ALL_SHOTS.findIndex((s) => s.key === shotKey);
    const existing = photos.filter((p) => shotKeyOf(p.caption) === shotKey).length;
    const { rows, error } = await uploadPhotosReturning(opp.id, ready, index >= 0 ? index * 10 + existing : 1000 + photos.length);
    if (error) setPhotoError(`A photo didn’t upload: ${error}`);
    if (rows.length) {
      const next = [...photos, ...rows].sort((a, b) => a.sort - b.sort);
      setPhotos(next);
      setUrls({ ...urls, ...(await photoUrls(rows)) });
      // The first exterior photo with GPS can place the pin if the visit has none.
      const gps = ready.find((r) => r.point)?.point;
      if (gps && !loc.point) onLocated({ ...loc, point: gps, source: 'photo' });
    }
    setUploading((u) => {
      const n = { ...u };
      delete n[shotKey];
      return n;
    });
  };
  const removePhoto = async (p: ListingPhoto) => {
    if (arming !== p.id) return setArming(p.id);
    setArming(null);
    const err = await deletePhoto(p);
    if (err) setPhotoError(err);
    else setPhotos((list) => list.filter((x) => x.id !== p.id));
  };
  const toggleSkip = (key: string) => {
    const s = visit.skippedShots ?? [];
    sv('skippedShots', s.includes(key) ? s.filter((x) => x !== key) : [...s, key]);
  };

  // ── Finish ──
  const finish = async () => {
    if (!opp) return;
    setFinishing(true);
    if (!(await save())) return setFinishing(false);
    const marketing = photos.filter((p) => !PRIVATE_SHOTS.includes(shotKeyOf(p.caption) ?? '')).length;
    const summary = [
      `Listing visit completed`,
      `${photos.length} photo${photos.length === 1 ? '' : 's'}${marketing !== photos.length ? ` (${marketing} for marketing)` : ''}`,
      `${progress.done}/${progress.total} checklist`,
      visit.nextStep && `next: ${visit.nextStep}${visit.cmaDue ? ` by ${visit.cmaDue}` : ''}`,
    ].filter(Boolean).join(' · ');
    await logListingActivity(opp.id, [{ kind: 'meeting', body: `${summary}${wrapNote.trim() ? `\n${wrapNote.trim()}` : ''}` }], author);
    const followUp = visit.cmaDue ? new Date(`${visit.cmaDue}T09:00`).toISOString() : inDays(1);
    if (moveToPresented && ['new', 'contacted', 'appointment'].includes(opp.stage)) {
      await changeListingStage(opp, 'presented', author, { follow_up_at: followUp, last_contacted_at: new Date().toISOString() }, 'listing visit');
    } else {
      await createClient().from('fanc_listing_opportunities').update({ follow_up_at: followUp, last_contacted_at: new Date().toISOString() }).eq('id', opp.id);
    }
    router.push(`/dashboard/listings/${opp.id}/marketing`);
  };

  if (!authLoading && !isAdmin && !isBroker) return <p className="text-gray-600">Listing visits are for brokers.</p>;
  if (loadError) {
    return (
      <div>
        <Link href="/dashboard/listings" className="inline-flex items-center gap-1 text-sm text-blue-600 mb-4"><ArrowLeft size={16} /> Listing opportunities</Link>
        <p className="text-gray-600">{loadError}</p>
      </div>
    );
  }
  if (!opp || !cols) return <p className="text-gray-500">Loading the visit…</p>;

  const stepIndex = STEPS.indexOf(step);
  // The opportunity as it stands in this visit (typed values and the located parcel), for the paperwork.
  const current: ListingOpportunity = {
    ...opp,
    ...Object.fromEntries(COLS.map((c) => [c, NUMERIC[c] ? toNum(cols[c], NUMERIC[c]!) : cols[c] || null])),
    parcel_data: (loc.parcel as unknown as ListingOpportunity['parcel_data']) ?? opp.parcel_data,
  };
  const answers = answersOf(visit);
  const paperFlags = paperworkFlags(current, visit, answers);
  const paperPct = paperworkProgress(answers);
  const fillPaperwork = () => sv('paperwork', prefill(current, visit, answers));
  const go = (s: Step) => {
    if (s === 'Paperwork' && !Object.keys(answers).length) fillPaperwork();
    setStep(s);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const parcel = loc.parcel;
  const facts = recordFacts(parcel);
  const shotPhotos = (key: string) => photos.filter((p) => shotKeyOf(p.caption) === key);
  const extraPhotos = photos.filter((p) => !shotKeyOf(p.caption));
  const shotsDone = ALL_SHOTS.filter((s) => shotPhotos(s.key).length || visit.skippedShots?.includes(s.key)).length;
  const pct = Math.round((progress.done / progress.total) * 100);

  const Thumb = ({ p }: { p: ListingPhoto }) => (
    <div className="relative">
      {urls[p.path]
        // eslint-disable-next-line @next/next/no-img-element -- private signed URL
        ? <img src={urls[p.path]} alt={p.caption ?? 'Property photo'} className="w-full aspect-[4/3] object-cover rounded-md" />
        : <div className="w-full aspect-[4/3] rounded-md bg-gray-100" />}
      <button type="button" onClick={() => removePhoto(p)} aria-label={arming === p.id ? 'Tap again to delete photo' : 'Delete photo'}
        className={`absolute top-1 right-1 rounded-full text-white ${arming === p.id ? 'px-2 py-0.5 bg-red-600 text-xs font-medium' : 'p-1 bg-black/60'}`}>
        {arming === p.id ? 'Delete?' : <Trash2 size={12} />}
      </button>
    </div>
  );

  return (
    <div className="max-w-3xl pb-28">
      <Link href={`/dashboard/listings/${opp.id}`} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 mb-3"><ArrowLeft size={16} /> Opportunity</Link>

      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-blue-900 text-white p-5 mb-4">
        <p className="text-xs uppercase tracking-widest text-blue-200">Listing visit · Lightkeeper Realty</p>
        <h1 className="text-xl sm:text-2xl font-bold mt-1">{cols.property_address ? [cols.property_address, cols.city].filter(Boolean).join(', ') : opportunityTitle(opp)}</h1>
        <p className="text-sm text-blue-100 mt-0.5">{cols.owner_name}{area.community ? ` · ${area.community.name}` : area.countyName ? ` · ${area.countyName}` : ''}</p>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1 h-2 rounded-full bg-white/20 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Visit checklist">
            <div className="h-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-sm font-medium">{progress.done}/{progress.total}</span>
        </div>
        <p className="mt-2 text-xs text-blue-200" aria-live="polite">
          {saveState === 'saving' ? 'Saving…' : saveState === 'dirty' ? 'Unsaved changes' : saveState === 'error' ? 'Not saved' : savedAt ? `All changes saved ${savedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Changes save automatically'}
          {Object.keys(uploading).length > 0 && ' · uploading photos…'}
        </p>
      </div>
      {saveError && <p className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{saveError}</p>}

      {/* Steps */}
      <nav aria-label="Visit steps" className="-mx-1 mb-4 overflow-x-auto">
        <ol className="flex gap-1 px-1 min-w-max">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => go(s)} aria-current={s === step ? 'step' : undefined}
                className={`px-3 py-2 rounded-full text-sm whitespace-nowrap ${s === step ? 'bg-blue-600 text-white font-medium' : i < stepIndex ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                {i + 1}. {s}{s === 'Photos' ? ` (${photos.length})` : ''}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="space-y-4">
        {/* ───── Arrival ───── */}
        {step === 'Arrival' && (
          <>
            <Card title="Location & owner of record">
              <LocationResearch value={loc} onChange={onLocated} autoLocate={!loc.point && !cols.property_address} />
            </Card>

            {(facts.length > 0 || parcel?.absentee) && (
              <Card title="Public record snapshot">
                {parcel?.absentee && <p className="mb-2 px-2 py-1 rounded bg-amber-100 text-amber-900 text-xs font-medium">Tax bill goes to a different address. Confirm who signs the listing agreement.</p>}
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {facts.map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-gray-50 p-2.5"><dt className="text-xs text-gray-500">{k}</dt><dd className="text-sm font-semibold text-gray-900">{v}</dd></div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-gray-500">Year built and acres fill in below when blank. County records lag; confirm with the owner.</p>
              </Card>
            )}

            <Card title="Area background">
              {area.community ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="font-medium text-gray-900">{area.community.name} · {area.countyName}</p>
                    <p className="text-gray-600">{area.community.tagline}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-2">
                    {area.community.quickFacts.map((f) => (
                      <div key={f.label} className="rounded-lg bg-blue-50 p-2"><dt className="text-xs text-blue-700">{f.label}</dt><dd className="text-gray-900">{f.value}</dd></div>
                    ))}
                  </dl>
                  <ul className="space-y-1.5">
                    {area.community.highlights.slice(0, 3).map((h) => <li key={h.title}><strong className="text-gray-900">{h.title}.</strong> <span className="text-gray-600">{h.text}</span></li>)}
                  </ul>
                  <Link href={communityLink(area.community)} target="_blank" className="inline-block text-blue-600 hover:underline">Full {area.community.name} guide ↗</Link>
                </div>
              ) : (
                <p className="text-sm text-gray-500">{area.countyName ? `${area.countyName}. ` : ''}Set the city to pull in the community guide (schools, commute, highlights).</p>
              )}
              {area.subdivision && (
                <div className="mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm">
                  <p className="font-medium text-emerald-900">{area.subdivision.name}</p>
                  <p className="text-emerald-900/80">{area.subdivision.amenities.join(' · ')}</p>
                </div>
              )}
              {!area.subdivision && area.neighborhoods.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs text-gray-500 mb-1">Is it in one of these? Tap to set the subdivision.</p>
                  <div className="flex flex-wrap gap-2">
                    {area.neighborhoods.map((n) => (
                      <button key={n.slug} type="button" onClick={() => sv('subdivision', n.name)} className="px-2.5 py-1 rounded-full border border-gray-300 text-xs hover:border-blue-400">{n.name}</button>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <Card title="Owner">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Owner’s name" wide><input value={cols.owner_name} onChange={(e) => set('owner_name', e.target.value)} className={input} /></Field>
                <Field label="Phone"><input type="tel" value={cols.owner_phone} onChange={(e) => set('owner_phone', e.target.value)} className={input} /></Field>
                <Field label="Email"><input type="email" value={cols.owner_email} onChange={(e) => set('owner_email', e.target.value)} className={input} /></Field>
              </div>
            </Card>
          </>
        )}

        {/* ───── The home ───── */}
        {step === 'The home' && (
          <>
            <Card title="Address">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Street address" wide><input value={cols.property_address} onChange={(e) => set('property_address', e.target.value)} className={input} /></Field>
                <Field label="City"><input value={cols.city} onChange={(e) => set('city', e.target.value)} className={input} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="County"><Pick value={cols.county} onChange={(v) => set('county', v)} options={Object.entries(COUNTY_NAMES).map(([value, label]) => ({ value, label: label.replace(' County', '') }))} placeholder="Other" /></Field>
                  <Field label="ZIP"><input inputMode="numeric" value={cols.zip_code} onChange={(e) => set('zip_code', e.target.value)} className={input} /></Field>
                </div>
                <Field label="Subdivision" wide><input value={visit.subdivision ?? ''} onChange={(e) => sv('subdivision', e.target.value)} className={input} /></Field>
              </div>
            </Card>
            <Card title="Size & layout">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Field label="Property type"><Pick value={cols.property_type} onChange={(v) => set('property_type', v)} options={PROPERTY_TYPES} /></Field>
                <Field label="Bedrooms"><input inputMode="numeric" value={cols.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} className={input} /></Field>
                <Field label="Full baths"><input inputMode="numeric" value={cols.bathrooms} onChange={(e) => set('bathrooms', e.target.value)} className={input} /></Field>
                <Field label="Half baths"><input inputMode="numeric" value={visit.halfBaths ?? ''} onChange={(e) => sv('halfBaths', e.target.value)} className={input} /></Field>
                <Field label="Heated sq ft"><input inputMode="numeric" value={cols.sqft} onChange={(e) => set('sqft', e.target.value)} className={input} /></Field>
                <Field label="Year built"><input inputMode="numeric" value={cols.year_built} onChange={(e) => set('year_built', e.target.value)} className={input} /></Field>
                <Field label="Acres"><input inputMode="decimal" value={cols.lot_acres} onChange={(e) => set('lot_acres', e.target.value)} className={input} /></Field>
                <Field label="Stories"><Pick value={visit.stories ?? ''} onChange={(v) => sv('stories', v)} options={STORIES} /></Field>
                <Field label="Garage / parking"><Pick value={visit.garage ?? ''} onChange={(v) => sv('garage', v)} options={GARAGES} /></Field>
              </div>
              <div className="mt-4 grid sm:grid-cols-2 gap-3">
                <div><span className="block text-sm text-gray-700 font-medium mb-1">Condition</span><Chips options={CONDITIONS} value={cols.condition} onChange={(v) => set('condition', v)} /></div>
                <div><span className="block text-sm text-gray-700 font-medium mb-1">Occupancy</span><Chips options={OCCUPANCY.map((o) => o.label)} value={OCCUPANCY.find((o) => o.value === cols.occupancy)?.label ?? ''} onChange={(l) => set('occupancy', OCCUPANCY.find((o) => o.label === l)?.value ?? '')} /></div>
              </div>
            </Card>
            <Card title="Construction & systems">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Field label="Exterior"><Pick value={visit.construction ?? ''} onChange={(v) => sv('construction', v)} options={CONSTRUCTIONS} /></Field>
                <Field label="Foundation"><Pick value={visit.foundation ?? ''} onChange={(v) => sv('foundation', v)} options={FOUNDATIONS} /></Field>
                <Field label="Roof"><Pick value={visit.roofType ?? ''} onChange={(v) => sv('roofType', v)} options={ROOF_TYPES} /></Field>
                <Field label="Roof age (yrs)"><input inputMode="numeric" value={visit.roofAge ?? ''} onChange={(e) => sv('roofAge', e.target.value)} className={input} /></Field>
                <Field label="Heating & cooling"><Pick value={visit.hvacType ?? ''} onChange={(v) => sv('hvacType', v)} options={HVAC_TYPES} /></Field>
                <Field label="HVAC age (yrs)"><input inputMode="numeric" value={visit.hvacAge ?? ''} onChange={(e) => sv('hvacAge', e.target.value)} className={input} /></Field>
                <Field label="Water heater age (yrs)"><input inputMode="numeric" value={visit.waterHeaterAge ?? ''} onChange={(e) => sv('waterHeaterAge', e.target.value)} className={input} /></Field>
                <Field label="Water"><Pick value={visit.water ?? ''} onChange={(v) => sv('water', v)} options={WATER} /></Field>
                <Field label="Sewer"><Pick value={visit.sewer ?? ''} onChange={(v) => sv('sewer', v)} options={SEWER} /></Field>
              </div>
            </Card>
            <Card title="HOA, flood & schools">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Field label="HOA name"><input value={visit.hoaName ?? ''} onChange={(e) => sv('hoaName', e.target.value)} placeholder="None" className={input} /></Field>
                <Field label="HOA dues ($)"><input inputMode="decimal" value={visit.hoaDues ?? ''} onChange={(e) => sv('hoaDues', e.target.value)} className={input} /></Field>
                <Field label="Paid"><Pick value={visit.hoaFrequency ?? ''} onChange={(v) => sv('hoaFrequency', v)} options={HOA_FREQ} /></Field>
                <Field label="Flood zone" hint="Check the FEMA map"><Pick value={visit.floodZone ?? ''} onChange={(v) => sv('floodZone', v)} options={FLOOD_ZONES} /></Field>
                <Field label="Schools (verify)" wide><input value={visit.schools ?? ''} onChange={(e) => sv('schools', e.target.value)} placeholder="Elementary / middle / high" className={input} /></Field>
              </div>
              {loc.point && (
                <a href={`https://msc.fema.gov/portal/search?AddressQuery=${encodeURIComponent([cols.property_address, cols.city, 'NC', cols.zip_code].filter(Boolean).join(', '))}`} target="_blank" rel="noopener noreferrer"
                  className="mt-3 inline-block text-sm text-blue-600 hover:underline">FEMA flood map for this address ↗</a>
              )}
            </Card>
          </>
        )}

        {/* ───── Photos ───── */}
        {step === 'Photos' && (
          <>
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-100 text-sm text-blue-900">
              <p className="font-medium">Shot list: {shotsDone} of {ALL_SHOTS.length}</p>
              <p className="text-blue-900/80">Turn on every light, open the blinds, and shoot landscape from a corner at chest height. Each photo saves the moment you take it. The front exterior is the cover photo.</p>
            </div>
            <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
            <input ref={libraryInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
            {SHOT_LIST.map((g) => (
              <Card key={g.group} title={g.group}>
                <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {g.shots.map((s) => {
                    const taken = shotPhotos(s.key);
                    const skipped = visit.skippedShots?.includes(s.key);
                    const busy = uploading[s.key];
                    return (
                      <li key={s.key} className={`rounded-xl border p-2 ${taken.length ? 'border-emerald-300 bg-emerald-50/40' : skipped ? 'border-gray-200 bg-gray-50 opacity-60' : 'border-gray-200'}`}>
                        <div className="flex items-start justify-between gap-1">
                          <p className="text-sm font-medium text-gray-900 leading-tight">
                            {taken.length > 0 && <Check size={14} className="inline text-emerald-600 mr-0.5" />}{s.label}
                            {PRIVATE_SHOTS.includes(s.key) && <span className="block text-[10px] font-normal text-gray-500">Private: not used in ads</span>}
                          </p>
                          {!taken.length && (
                            <button type="button" onClick={() => toggleSkip(s.key)} aria-pressed={skipped} title={skipped ? 'Mark as needed' : 'Not applicable here'}
                              className="text-gray-400 hover:text-gray-700"><CircleSlash size={14} /><span className="sr-only">{skipped ? 'Mark as needed' : 'Not applicable'}</span></button>
                          )}
                        </div>
                        {taken.length > 0 && <div className="mt-2 grid grid-cols-2 gap-1">{taken.map((p) => <Thumb key={p.id} p={p} />)}</div>}
                        {!skipped && (
                          <div className="mt-2 flex gap-1">
                            <button type="button" onClick={() => shoot(s.key)} disabled={!!busy}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-2 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 disabled:opacity-60">
                              {busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />} {taken.length ? 'Another' : 'Shoot'}
                            </button>
                            <button type="button" onClick={() => shoot(s.key, true)} disabled={!!busy} aria-label={`Choose photos for ${s.label}`}
                              className="px-2 py-2 border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-50 disabled:opacity-60"><ImagePlus size={14} /></button>
                          </div>
                        )}
                        {!taken.length && !skipped && s.tip && <p className="mt-1.5 text-[11px] text-gray-500 leading-snug">{s.tip}</p>}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
            <Card title={`Other photos${extraPhotos.length ? ` (${extraPhotos.length})` : ''}`} aside={
              <button type="button" onClick={() => shoot('other', true)} className="inline-flex items-center gap-1 text-sm text-blue-600"><ImagePlus size={16} /> Add</button>
            }>
              {extraPhotos.length ? <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">{extraPhotos.map((p) => <Thumb key={p.id} p={p} />)}</div>
                : <p className="text-sm text-gray-500">Anything not on the list: a view, a special detail, the community pool.</p>}
            </Card>
            {photoError && <p className="text-sm text-red-600">{photoError}</p>}
          </>
        )}

        {/* ───── Features ───── */}
        {step === 'Features' && (
          <>
            {FEATURE_GROUPS.map((g) => (
              <Card key={g.group} title={g.group}>
                <div className="flex flex-wrap gap-2">
                  {g.items.map((f) => {
                    const on = visit.features?.includes(f);
                    return (
                      <button key={f} type="button" aria-pressed={on} onClick={() => sv('features', on ? (visit.features ?? []).filter((x) => x !== f) : [...(visit.features ?? []), f])}
                        className={`px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 text-gray-700 hover:border-emerald-400'}`}>{on && '✓ '}{f}</button>
                    );
                  })}
                </div>
              </Card>
            ))}
            <Card title="In their words">
              <div className="grid gap-3">
                <Field label="Upgrades & improvements (with years)" hint="e.g. Roof 2022, LVP flooring 2023, kitchen remodel 2021"><textarea rows={3} value={visit.upgrades ?? ''} onChange={(e) => sv('upgrades', e.target.value)} className={input} /></Field>
                <Field label="What the owners love most about the home" hint="The best marketing copy comes from here."><textarea rows={3} value={visit.sellerFavorites ?? ''} onChange={(e) => sv('sellerFavorites', e.target.value)} className={input} /></Field>
                <Field label="Neighborhood notes" hint="Sunsets from the dock, walk to the beach access, quiet street…"><textarea rows={2} value={visit.neighborhoodNotes ?? ''} onChange={(e) => sv('neighborhoodNotes', e.target.value)} className={input} /></Field>
              </div>
            </Card>
          </>
        )}

        {/* ───── Seller ───── */}
        {step === 'Seller' && (
          <>
            <Card title="Motivation & price">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Why they’re selling"><Pick value={cols.reason} onChange={(v) => set('reason', v)} options={REASONS} /></Field>
                <Field label="When they want to move"><Pick value={cols.timeline} onChange={(v) => set('timeline', v)} options={SELLER_TIMELINES} /></Field>
                <Field label="Price they hope to get"><input inputMode="numeric" value={cols.price_expectation} onChange={(e) => set('price_expectation', e.target.value)} placeholder="$" className={input} /></Field>
                <Field label="Your value opinion" hint={parcel?.totalValue ? `County tax value: ${formatMoney(parcel.totalValue)}` : undefined}>
                  <input inputMode="numeric" value={cols.estimated_value} onChange={(e) => set('estimated_value', e.target.value)} placeholder="$" className={input} />
                </Field>
                <Field label="Mortgage balance (if they share it)"><input inputMode="numeric" value={cols.mortgage_balance} onChange={(e) => set('mortgage_balance', e.target.value)} placeholder="$" className={input} /></Field>
              </div>
            </Card>
            <Card title="Showings">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2"><span className="block text-sm text-gray-700 font-medium mb-1">Access</span><Chips options={LOCKBOX} value={visit.lockbox ?? ''} onChange={(v) => sv('lockbox', v)} /></div>
                <Field label="Pets"><input value={visit.pets ?? ''} onChange={(e) => sv('pets', e.target.value)} placeholder="e.g. dog, crated during showings" className={input} /></Field>
                <Field label="Showing instructions"><input value={visit.showingInstructions ?? ''} onChange={(e) => sv('showingInstructions', e.target.value)} placeholder="Best times, notice needed, alarm…" className={input} /></Field>
                <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
                  <input type="checkbox" checked={!!visit.signOk} onChange={(e) => sv('signOk', e.target.checked)} className="rounded w-5 h-5" /> Yard sign OK
                </label>
              </div>
            </Card>
            <Card title="What stays, what goes, what to disclose">
              <div className="grid gap-3">
                <Field label="Conveys with the home"><input value={visit.conveys ?? ''} onChange={(e) => sv('conveys', e.target.value)} placeholder="Refrigerator, washer & dryer, generator…" className={input} /></Field>
                <Field label="Excluded"><input value={visit.excluded ?? ''} onChange={(e) => sv('excluded', e.target.value)} placeholder="Dining chandelier, TV mounts…" className={input} /></Field>
                <Field label="Known issues (private)" hint="For the Residential Property Disclosure and pricing. Never used in marketing.">
                  <textarea rows={3} value={visit.knownIssues ?? ''} onChange={(e) => sv('knownIssues', e.target.value)} className={input} />
                </Field>
              </div>
            </Card>
          </>
        )}

        {/* ───── Paperwork ───── */}
        {step === 'Paperwork' && (
          <PaperworkStep opp={current} visit={visit} answers={answers} onChange={(a) => sv('paperwork', a)} onPrefill={fillPaperwork} />
        )}

        {/* ───── Wrap-up ───── */}
        {step === 'Wrap-up' && (
          <>
            <Card title="Visit checklist" aside={<span className="text-sm text-gray-500">{progress.done}/{progress.total}</span>}>
              {progress.missing.length ? (
                <ul className="space-y-1 text-sm">
                  {progress.missing.map((m) => <li key={m} className="flex items-center gap-2 text-amber-800"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> {m}</li>)}
                </ul>
              ) : <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={18} /> Everything on the checklist is in.</p>}
            </Card>
            <Card title="Paperwork" aside={<span className="text-sm text-gray-500">{paperPct.done}/{paperPct.total}</span>}>
              {paperFlags.some((f) => f.level !== 'info')
                ? <FlagList flags={paperFlags.filter((f) => f.level !== 'info')} />
                : <p className="text-sm text-gray-600">No red flags from the answers so far.</p>}
              <div className="mt-3 flex flex-wrap gap-3 text-sm">
                <button type="button" onClick={() => go('Paperwork')} className="text-blue-600 hover:text-blue-800">Open the paperwork step</button>
                <Link href={`/dashboard/listings/${opp.id}/paperwork`} className="text-blue-600 hover:text-blue-800">Paperwork worksheet (print / Transact)</Link>
              </div>
            </Card>
            <Card title="Next step">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2"><Chips options={NEXT_STEPS} value={visit.nextStep ?? ''} onChange={(v) => sv('nextStep', v)} /></div>
                <Field label="Follow up by" hint="Sets the opportunity’s next follow-up"><input type="date" value={visit.cmaDue ?? ''} onChange={(e) => sv('cmaDue', e.target.value)} className={input} /></Field>
                <Field label="Visit notes for the timeline" wide><textarea rows={3} value={wrapNote} onChange={(e) => setWrapNote(e.target.value)} className={input} /></Field>
                {['new', 'contacted', 'appointment'].includes(opp.stage) && (
                  <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
                    <input type="checkbox" checked={moveToPresented} onChange={(e) => setMoveToPresented(e.target.checked)} className="rounded w-5 h-5" /> Move the opportunity to “Presented”
                  </label>
                )}
              </div>
            </Card>
            <button type="button" onClick={finish} disabled={finishing}
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 bg-emerald-600 text-white rounded-xl font-semibold hover:bg-emerald-700 disabled:opacity-60">
              {finishing ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />} Finish visit & open the marketing studio
            </button>
            <Link href={`/dashboard/listings/${opp.id}`} className="block text-center text-sm text-gray-600 hover:text-gray-900">Save and go back to the opportunity</Link>
          </>
        )}
      </div>

      {/* Sticky step controls (thumb reach on a phone) */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-gray-200 px-4 py-3 lg:left-64">
        <div className="max-w-3xl flex items-center gap-2">
          <button type="button" onClick={() => stepIndex > 0 && go(STEPS[stepIndex - 1])} disabled={stepIndex === 0}
            className="inline-flex items-center gap-1 px-4 py-2.5 border border-gray-300 rounded-lg text-sm disabled:opacity-40"><ChevronLeft size={16} /> Back</button>
          <span className="flex-1 text-center text-xs text-gray-500 truncate">
            {loc.point ? <MapPin size={12} className="inline mr-0.5" /> : null}{step}
          </span>
          {stepIndex < STEPS.length - 1 ? (
            <button type="button" onClick={() => { save(); go(STEPS[stepIndex + 1]); }}
              className="inline-flex items-center gap-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">Next <ChevronRight size={16} /></button>
          ) : (
            <Link href={`/dashboard/listings/${opp.id}/marketing`} className="inline-flex items-center gap-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
              <Sparkles size={16} /> Marketing
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
