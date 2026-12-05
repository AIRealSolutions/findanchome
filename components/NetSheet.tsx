'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ListingOpportunity } from '@/lib/listings';
import type { Answers } from '@/lib/listing-paperwork';
import { COLS, NET_SECTIONS, autoPrice, computeNet, fmtMoney, readNetSheet, type NetSheet } from '@/lib/net-sheet';

const cellBase = 'w-full min-w-0 px-2 py-1.5 border border-gray-300 rounded-md text-base sm:text-sm bg-white placeholder:text-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const cellInput = `${cellBase} text-right`;
const grid = 'grid grid-cols-3 sm:grid-cols-[minmax(0,1fr)_repeat(3,7.5rem)] gap-x-2 gap-y-1 items-center';
const SCENARIOS = ['List price', 'Scenario 2', 'Scenario 3'];

/**
 * Seller estimated net sheet (Form 110) at the kitchen table: up to three prices, every expense line, net proceeds.
 * Figures the visit already knows show as grey suggestions; typing a number overrides them.
 */
export function NetSheetCard({ opp, answers, onChange }: { opp: ListingOpportunity; answers: Answers; onChange: (a: Answers) => void }) {
  const [open, setOpen] = useState(false);
  const ns = readNetSheet(answers);
  const cols = computeNet(ns, opp, answers);
  const save = (next: NetSheet) => onChange({ ...answers, net_sheet: JSON.stringify(next) });
  const setCell = (field: 'prices' | 'dd', c: number, v: string) => save({ ...ns, [field]: ns[field].map((x, i) => (i === c ? v : x)) });
  const setLine = (key: string, c: number, v: string) => {
    const row = [...(ns.values[key] ?? ['', '', ''])];
    row[c] = v;
    save({ ...ns, values: { ...ns.values, [key]: row } });
  };

  return (
    <section className="bg-white border border-gray-200 rounded-xl">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-3 p-4 text-left">
        <span className="flex-1 min-w-0">
          <span className="block text-[11px] uppercase tracking-wide text-gray-500">Form 110</span>
          <span className="block font-semibold text-gray-900">Seller estimated net sheet</span>
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
            {cols.map((c, i) => c.price != null && (
              <span key={i} className="text-gray-600">
                {fmtMoney(c.price).replace(/\.00$/, '')} → <strong className={c.net != null && c.net < 0 ? 'text-red-700' : 'text-emerald-700'}>{c.net != null && c.net < 0 ? '−' : ''}${fmtMoney(Math.abs(c.net ?? 0))}</strong>
              </span>
            ))}
            {cols.every((c) => c.price == null) && <span className="text-gray-500">Enter a price to estimate the seller’s proceeds.</span>}
          </span>
        </span>
        <ChevronDown size={18} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="px-4 pb-4 border-t border-gray-100 pt-3 space-y-4 text-sm">
          <p className="text-xs text-gray-500">Estimates only. Grey figures come from this visit (mortgage balance, the fee and buyer-agent credit in the listing agreement, NC excise stamps at $1 per $500); type a figure to replace one. Funds in the seller’s escrow account aren’t included.</p>
          <div className={grid}>
            <span className="col-span-3 sm:col-span-1 font-medium text-gray-800">Sales price</span>
            {COLS.map((c) => (
              <label key={c} className="block">
                <span className="block text-[11px] text-gray-500 text-right">{SCENARIOS[c]}</span>
                <input inputMode="decimal" value={ns.prices[c] ?? ''} onChange={(e) => setCell('prices', c, e.target.value)}
                  placeholder={autoPrice(opp, answers, c) != null ? fmtMoney(autoPrice(opp, answers, c)).replace(/\.00$/, '') : '$'} className={cellInput} aria-label={`${SCENARIOS[c]} sales price`} />
              </label>
            ))}
            <span className="col-span-3 sm:col-span-1 text-gray-700">Settlement date</span>
            <input type="date" value={ns.settlement ?? ''} onChange={(e) => save({ ...ns, settlement: e.target.value })} className={`${cellBase} col-span-3 sm:col-span-1`} />
          </div>

          {NET_SECTIONS.map((sec) => (
            <div key={sec.title}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{sec.title}</h3>
              <div className={grid}>
                {sec.lines.map((l) => (
                  <div key={l.key} className="contents">
                    {l.other ? (
                      <input value={ns.labels[l.key] ?? ''} onChange={(e) => save({ ...ns, labels: { ...ns.labels, [l.key]: e.target.value } })}
                        placeholder={`${l.label}: describe`} className={`${cellBase} col-span-3 sm:col-span-1`} aria-label={`${l.label} description`} />
                    ) : (
                      <span className="col-span-3 sm:col-span-1 text-gray-700 pt-1 sm:pt-0" title={l.hint}>{l.label}</span>
                    )}
                    {COLS.map((c) => {
                      const line = cols[c].lines[l.key];
                      return (
                        <input key={c} inputMode="decimal" value={ns.values[l.key]?.[c] ?? ''} onChange={(e) => setLine(l.key, c, e.target.value)}
                          placeholder={line.auto ? fmtMoney(line.value) : ''} className={cellInput} aria-label={`${l.label}, ${SCENARIOS[c]}`} />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className={`${grid} border-t border-gray-200 pt-3`}>
            <span className="col-span-3 sm:col-span-1 font-medium text-gray-800">Total estimated expenses</span>
            {cols.map((c, i) => <span key={i} className="text-right font-medium">{c.price != null ? fmtMoney(c.total) : ''}</span>)}
            <span className="col-span-3 sm:col-span-1 text-gray-700">Less due diligence fee received</span>
            {COLS.map((c) => <input key={c} inputMode="decimal" value={ns.dd[c] ?? ''} onChange={(e) => setCell('dd', c, e.target.value)} className={cellInput} aria-label={`Due diligence fee, ${SCENARIOS[c]}`} />)}
            <span className="col-span-3 sm:col-span-1 font-semibold text-gray-900">Estimated net to / from seller</span>
            {cols.map((c, i) => (
              <span key={i} className={`text-right font-semibold ${c.net != null && c.net < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                {c.net == null ? '' : `${c.net < 0 ? '−' : ''}${fmtMoney(Math.abs(c.net))}`}
              </span>
            ))}
          </div>
          {cols.some((c) => c.net != null && c.net < 0) && (
            <p className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-900">A negative estimate means the sale may not cover what the seller owes: a likely short sale. See the Short sale section and the Short Sale Addendum (104).</p>
          )}
        </div>
      )}
    </section>
  );
}
