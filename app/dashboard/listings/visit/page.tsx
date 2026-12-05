'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarClock, ClipboardCheck, Loader2, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { locationColumns, ownerDisplayName } from '@/lib/field';
import { formatDateTime } from '@/lib/leads';
import {
  LISTING_SOURCES, listingStageMeta, logListingActivity, opportunityTitle, type ListingOpportunity, type ListingSource,
} from '@/lib/listings';
import { parcelSubdivision } from '@/lib/listing-visit';
import { LocationResearch, type Located } from '@/components/FieldCapture';

type Upcoming = Pick<ListingOpportunity, 'id' | 'owner_name' | 'property_address' | 'city' | 'stage' | 'appointment_at' | 'visited_at'>;

/**
 * Start a listing visit at the door: pin the home (the phone's location or the address), pull the owner of
 * record and county data, then walk through it. Or pick up a visit for an opportunity already in the pipeline.
 */
export default function StartVisitPage() {
  const router = useRouter();
  const { user, profile, isAdmin, isBroker, loading } = useAuth();
  const [loc, setLoc] = useState<Located>({ point: null, source: null, parcel: null, address: null });
  const [owner, setOwner] = useState('');
  const [ownerEdited, setOwnerEdited] = useState(false);
  const [phone, setPhone] = useState('');
  const [source, setSource] = useState<ListingSource>('sphere');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [upcoming, setUpcoming] = useState<Upcoming[]>([]);
  const [q, setQ] = useState('');
  const author = { id: user?.id ?? '', name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || user?.email || 'Broker' };

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    createClient().from('fanc_listing_opportunities')
      .select('id, owner_name, property_address, city, stage, appointment_at, visited_at')
      .eq('review_status', 'approved').in('stage', ['new', 'contacted', 'appointment', 'presented', 'nurture'])
      .order('appointment_at', { ascending: true, nullsFirst: false }).order('updated_at', { ascending: false }).limit(60)
      .then(({ data }) => !cancelled && setUpcoming((data ?? []) as Upcoming[]));
    return () => {
      cancelled = true;
    };
  }, [loading]);

  if (!loading && !isAdmin && !isBroker) return <p className="text-gray-600">Listing visits are for brokers.</p>;

  const onLocated = (v: Located) => {
    setLoc(v);
    if (!ownerEdited && v.parcel?.owner) setOwner(ownerDisplayName(v.parcel.owner));
  };

  const start = async () => {
    if (!loc.point && !loc.address?.address) return setError('Find the home first: use your location or type the address.');
    setBusy(true);
    setError('');
    const p = loc.parcel;
    const sub = parcelSubdivision(p);
    const now = new Date().toISOString();
    const { data, error: err } = await createClient().from('fanc_listing_opportunities').insert({
      owner_name: owner.trim() || 'Owner unknown',
      owner_phone: phone.trim() || null,
      created_by_name: author.name,
      assigned_to: author.id || null,
      source,
      stage: 'appointment',
      appointment_at: now,
      property_address: loc.address?.address ?? null,
      city: loc.address?.city ?? null,
      zip_code: loc.address?.zip?.slice(0, 10) ?? null,
      county: loc.address?.county?.toLowerCase().replace(/ county$/, '').replace(/\s+/g, '-') ?? null,
      lot_acres: p?.acres ? Number(p.acres.toFixed(2)) : null,
      year_built: p?.yearBuilt && p.yearBuilt > 1700 ? p.yearBuilt : null,
      visited_at: now,
      visit_data: sub ? { subdivision: sub } : {},
      ...locationColumns(loc),
    }).select('id').single();
    if (err) {
      setBusy(false);
      return setError(/visit_data|visited_at/.test(err.message) ? 'Run supabase-migrations/listing_visit.sql in Supabase first, then try again.' : err.message);
    }
    await logListingActivity(data.id, [{ kind: 'meeting', body: `Listing visit started at the property${p?.owner ? `; owner of record ${p.owner}` : ''}` }], author);
    router.replace(`/dashboard/listings/${data.id}/visit`);
  };

  const needle = q.trim().toLowerCase();
  const list = upcoming.filter((o) => !needle || [o.owner_name, o.property_address, o.city].some((v) => v?.toLowerCase().includes(needle)));

  return (
    <div className="max-w-2xl">
      <Link href="/dashboard/listings" className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 mb-4"><ArrowLeft size={16} /> Listing opportunities</Link>
      <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2"><ClipboardCheck className="text-blue-600" /> Listing visit</h1>
      <p className="mt-1 mb-6 text-gray-600">At the home for a listing appointment? Pin it, see the public record and the area, then walk through room by room. Everything saves as you go.</p>

      <div className="space-y-5">
        <section className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="font-semibold text-gray-900 mb-3">1. Find the home</h2>
          <LocationResearch value={loc} onChange={onLocated} autoLocate />
        </section>

        <section className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <h2 className="font-semibold text-gray-900">2. Who you’re meeting</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Owner’s name</span>
              <input value={owner} onChange={(e) => { setOwner(e.target.value); setOwnerEdited(true); }} placeholder="From the owner lookup" className="w-full px-3 py-2.5 border border-gray-300 rounded-lg" /></label>
            <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Phone</span>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2.5 border border-gray-300 rounded-lg" /></label>
            <label className="block text-sm sm:col-span-2"><span className="block text-gray-700 font-medium mb-1">How the appointment came about</span>
              <select value={source} onChange={(e) => setSource(e.target.value as ListingSource)} className="w-full px-3 py-2.5 border border-gray-300 rounded-lg bg-white">
                {LISTING_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.icon} {s.label}</option>)}
              </select></label>
          </div>
        </section>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <button onClick={start} disabled={busy} className="w-full inline-flex items-center justify-center gap-2 py-3.5 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 disabled:opacity-60">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <ClipboardCheck size={18} />} Start the walkthrough
        </button>

        <section className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="font-semibold text-gray-900 mb-1">Or continue with an opportunity you already have</h2>
          <div className="relative my-3">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Owner or address" aria-label="Search opportunities" className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm" />
          </div>
          {list.length ? (
            <ul className="divide-y divide-gray-100">
              {list.slice(0, 12).map((o) => (
                <li key={o.id}>
                  <Link href={`/dashboard/listings/${o.id}/visit`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-gray-50 -mx-2 px-2 rounded-lg">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-gray-900 truncate">{opportunityTitle(o)}</span>
                      <span className="block text-xs text-gray-500">{o.owner_name} · {listingStageMeta(o.stage).short}{o.visited_at ? ' · visited' : ''}</span>
                    </span>
                    {o.appointment_at && <span className="shrink-0 inline-flex items-center gap-1 text-xs text-purple-700"><CalendarClock size={14} /> {formatDateTime(o.appointment_at)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-gray-500">No open opportunities{needle ? ' match' : ''}.</p>}
        </section>
      </div>
    </div>
  );
}
