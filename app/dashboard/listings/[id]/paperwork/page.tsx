'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, ClipboardCopy, Printer } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { opportunityTitle, type ListingOpportunity } from '@/lib/listings';
import type { VisitData } from '@/lib/listing-visit';
import { PAPER_GROUPS, answersOf, displayAnswer, paperworkFlags, paperworkProgress, visible } from '@/lib/listing-paperwork';
import { FlagList, PaperworkSummary } from '@/components/ListingPaperwork';
import { FormsPanel } from '@/components/ListingForms';

/** The listing paperwork worksheet: every answer by form and section, to key into Transact or print for the file. */
export default function ListingPaperworkPage() {
  const { id } = useParams<{ id: string }>();
  const { loading: authLoading } = useAuth();
  const [opp, setOpp] = useState<ListingOpportunity | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    createClient().from('fanc_listing_opportunities').select('*').eq('id', id).maybeSingle().then(({ data, error: e }) => {
      if (cancelled) return;
      if (e || !data) setError(e?.message ?? 'Opportunity not found, or you don’t have access.');
      else setOpp(data as ListingOpportunity);
    });
    return () => { cancelled = true; };
  }, [id, authLoading]);

  if (error) return <p className="text-gray-600">{error}</p>;
  if (!opp) return <p className="text-gray-500">Loading…</p>;

  const visit = (opp.visit_data ?? {}) as VisitData;
  const answers = answersOf(visit);
  const flags = paperworkFlags(opp, visit, answers);
  const p = paperworkProgress(answers);

  const asText = () => [
    `Listing paperwork: ${opportunityTitle(opp)}`,
    ...flags.map((f) => `[${f.level.toUpperCase()}] ${f.text}`),
    ...PAPER_GROUPS.flatMap((g) => [
      '', `== ${g.form}: ${g.title} ==`,
      ...g.questions.filter((q) => visible(q, answers)).map((q) => `${q.ref ? `${q.ref} ` : ''}${q.label}: ${displayAnswer(q, (answers[q.key] ?? '').split('|').join(', ')) || '—'}`),
    ]),
  ].join('\n');

  const copy = async () => {
    await navigator.clipboard.writeText(asText());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl pb-10">
      <style>{`
        @media print {
          @page { margin: 0.5in; size: letter; }
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area { position: absolute; left: 0; top: 0; width: 100%; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <Link href={`/dashboard/listings/${opp.id}`} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800"><ArrowLeft size={16} /> Opportunity</Link>
        <div className="flex gap-2">
          <Link href={`/dashboard/listings/${opp.id}/visit`} className="px-3 py-2 border border-gray-300 rounded-lg text-sm hover:bg-gray-50">Edit in the visit</Link>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 rounded-lg text-sm hover:bg-gray-50"><ClipboardCopy size={16} /> {copied ? 'Copied' : 'Copy as text'}</button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"><Printer size={16} /> Print</button>
        </div>
      </div>

      <div className="mb-4"><FormsPanel opp={opp} answers={answers} /></div>

      <div id="print-area" className="bg-white border border-gray-200 rounded-xl p-6">
        <header className="mb-5">
          <p className="text-xs uppercase tracking-widest text-gray-500">Listing paperwork worksheet · Lightkeeper Realty</p>
          <h1 className="text-xl font-bold text-gray-900 mt-1">{opportunityTitle(opp)}</h1>
          <p className="text-sm text-gray-600">{p.done} of {p.total} items answered{opp.visited_at ? ` · visit ${new Date(opp.visited_at).toLocaleDateString()}` : ''}</p>
          <p className="mt-2 text-xs text-gray-500">
            Notes for the Working With Real Estate Agents Disclosure for Sellers (REC 4.27), the Exclusive Right to Sell Listing Agreement (Form 101),
            the Estate Property Flowchart (10-T) when an owner has died, and tracking the owner’s 140 (Residential Property & Owners’ Association
            Disclosure) and 141 (Mineral and Oil and Gas Rights). The owner completes 140 and 141; brokers may not fill them in. Public-record
            entries must be checked against the deed.
          </p>
        </header>
        {flags.length > 0 && (
          <section className="mb-5 break-inside-avoid">
            <h2 className="text-sm font-semibold text-gray-900 mb-2">Watch for</h2>
            <FlagList flags={flags} />
          </section>
        )}
        <PaperworkSummary answers={answers} />
      </div>
    </div>
  );
}
