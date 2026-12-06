'use client';

import { ExternalLink, Hammer, Landmark, LineChart, Wrench } from 'lucide-react';
import { formatDate, formatMoney } from '@/lib/clients';
import { WATCH_BODIES, WATCH_IMPACTS, WATCH_STATUSES, equityChange, govLinksFor, labelOf, type WatchBody, type WatchImpact, type WatchStatus } from '@/lib/client-homes';
import type { MyTrackedHome } from '@/lib/my-home';

const cardCls = 'bg-white border border-gray-200 rounded-xl p-5';
const h3Cls = 'flex items-center gap-2 text-sm font-semibold text-gray-900 mb-2';

/** The client's side of home tracking on My Home: value, their service providers, improvements and local items. */
export default function MyTrackedHomes({ homes }: { homes: MyTrackedHome[] }) {
  return (
    <>
      {homes.map((h) => {
        const eq = equityChange(h);
        const latest = h.values.find((v) => v.source !== 'purchase');
        const facts = [h.beds != null && `${h.beds} bed`, h.baths != null && `${h.baths} bath`, h.sqft && `${h.sqft.toLocaleString()} sq ft`,
          h.year_built && `built ${h.year_built}`, h.flood_zone && `flood zone ${h.flood_zone}`, h.parcel_id && `parcel ${h.parcel_id}`].filter(Boolean);
        return (
          <section key={h.id} className={cardCls}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500 mb-1">{h.is_primary ? 'Your home at a glance' : h.address}</h2>
            <p className="text-gray-900 font-medium">{[h.address, h.city, h.zip_code].filter(Boolean).join(', ')}</p>
            {facts.length > 0 && <p className="text-xs text-gray-500">{facts.join(' · ')}</p>}

            {latest && (
              <div className="mt-4 p-4 rounded-lg bg-blue-50 border border-blue-100">
                <div className="flex items-center gap-2 text-sm text-blue-900"><LineChart size={16} /> Estimated value as of {formatDate(latest.as_of)}</div>
                <div className="text-2xl font-bold text-gray-900 mt-1">{formatMoney(latest.value)}</div>
                {latest.low && latest.high && <div className="text-sm text-gray-600">Likely range {formatMoney(latest.low)} – {formatMoney(latest.high)}</div>}
                {eq && <div className={`text-sm mt-1 ${eq.dollars >= 0 ? 'text-green-700' : 'text-red-700'}`}>{eq.dollars >= 0 ? 'Up' : 'Down'} {formatMoney(Math.abs(eq.dollars))} ({Math.abs(eq.pct).toFixed(0)}%) since you bought</div>}
                {latest.notes && <p className="text-sm text-gray-700 mt-2 whitespace-pre-wrap">{latest.notes}</p>}
                <p className="text-xs text-gray-500 mt-2">A broker&apos;s opinion of value from recent nearby sales, not an appraisal.</p>
              </div>
            )}

            {h.providers.length > 0 && (
              <div className="mt-5">
                <h3 className={h3Cls}><Wrench size={16} className="text-blue-600" /> Your service providers</h3>
                <ul className="divide-y divide-gray-100 text-sm">
                  {h.providers.map((p, i) => (
                    <li key={i} className="py-2">
                      <span className="font-medium text-gray-900">{p.company}</span> <span className="text-gray-500">· {p.category}</span>
                      <div className="text-gray-600">
                        {p.contact_name && <span>{p.contact_name} · </span>}
                        {p.phone && <a href={`tel:${p.phone}`} className="text-blue-600 hover:underline">{p.phone}</a>}
                        {p.email && <> · <a href={`mailto:${p.email}`} className="text-blue-600 hover:underline">{p.email}</a></>}
                        {p.website && <> · <a href={p.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">website</a></>}
                      </div>
                      {p.next_service && <div className="text-xs text-gray-500">Next service {formatDate(p.next_service)}</div>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {h.improvements.length > 0 && (
              <div className="mt-5">
                <h3 className={h3Cls}><Hammer size={16} className="text-blue-600" /> Improvements on record</h3>
                <ul className="divide-y divide-gray-100 text-sm">
                  {h.improvements.map((i, k) => (
                    <li key={k} className="py-2">
                      <span className="font-medium text-gray-900">{i.description}</span>
                      <div className="text-gray-600">{[i.done_on && formatDate(i.done_on), i.cost != null && formatMoney(i.cost), i.contractor, i.permit_number && `permit ${i.permit_number}`, i.warranty_until && `warranty to ${formatDate(i.warranty_until)}`].filter(Boolean).join(' · ')}</div>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-gray-500 mt-1">Keep receipts. Improvements can matter for insurance, your tax basis and pricing when you sell.</p>
              </div>
            )}

            <div className="mt-5">
              <h3 className={h3Cls}><Landmark size={16} className="text-blue-600" /> Local government near you</h3>
              {h.watch.length > 0 && (
                <ul className="divide-y divide-gray-100 text-sm mb-3">
                  {h.watch.map((w, k) => {
                    const imp = WATCH_IMPACTS.find((x) => x.value === (w.impact as WatchImpact)) ?? WATCH_IMPACTS[0];
                    return (
                      <li key={k} className="py-2">
                        <span className="font-medium text-gray-900">{w.title}</span>
                        <span className={`ml-2 text-xs px-1.5 py-0.5 rounded ${imp.tone}`}>{imp.label}</span>
                        <div className="text-gray-600">
                          {[labelOf(WATCH_BODIES, w.body as WatchBody), w.meeting_date && formatDate(w.meeting_date), labelOf(WATCH_STATUSES, w.status as WatchStatus)].filter(Boolean).join(' · ')}
                          {w.url && <> · <a href={w.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">agenda</a></>}
                        </div>
                        {w.summary && <p className="text-gray-600 whitespace-pre-wrap">{w.summary}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
              <ul className="space-y-1 text-sm">
                {govLinksFor(h).flatMap((g) => g.links).map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">{l.label} <ExternalLink size={11} /></a>
                    {l.note && <span className="text-gray-500"> — {l.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}
    </>
  );
}
