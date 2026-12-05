'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, AlertTriangle, Check, ChevronDown, FileText, Info, Wand2 } from 'lucide-react';
import {
  PAPER_GROUPS, displayAnswer, groupProgress, paperworkFlags, visible,
  type Answers, type Flag, type Question,
} from '@/lib/listing-paperwork';
import type { ListingOpportunity } from '@/lib/listings';
import type { VisitData } from '@/lib/listing-visit';
import { FormsPanel } from './ListingForms';
import { NetSheetCard } from './NetSheet';

const input = 'w-full px-3 py-2.5 border border-gray-300 rounded-lg text-base sm:text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';

export function FlagList({ flags }: { flags: Flag[] }) {
  if (!flags.length) return null;
  const style = { stop: 'bg-red-50 border-red-200 text-red-900', warn: 'bg-amber-50 border-amber-200 text-amber-900', info: 'bg-blue-50 border-blue-100 text-blue-900' };
  const Icon = { stop: AlertOctagon, warn: AlertTriangle, info: Info };
  return (
    <ul className="space-y-2">
      {flags.map((f) => {
        const I = Icon[f.level];
        return <li key={f.text} className={`flex gap-2 p-2.5 rounded-lg border text-sm ${style[f.level]}`}><I size={16} className="shrink-0 mt-0.5" /> {f.text}</li>;
      })}
    </ul>
  );
}

function QuestionInput({ q, a, set }: { q: Question; a: Answers; set: (k: string, v: string) => void }) {
  const val = a[q.key] ?? '';
  switch (q.type) {
    case 'yn':
      return (
        <div className="flex gap-2 shrink-0">
          {(['yes', 'no'] as const).map((v) => (
            <button key={v} type="button" onClick={() => set(q.key, val === v ? '' : v)} aria-pressed={val === v}
              className={`min-w-16 px-3 py-1.5 rounded-lg text-sm border ${val === v ? (v === 'yes' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-slate-700 border-slate-700 text-white') : 'border-gray-300 text-gray-700 bg-white'}`}>
              {v === 'yes' ? q.yes ?? 'Yes' : q.no ?? 'No'}
            </button>
          ))}
        </div>
      );
    case 'check':
      return <input type="checkbox" checked={!!val} onChange={(e) => set(q.key, e.target.checked ? 'yes' : '')} className="w-5 h-5 rounded shrink-0" aria-label={q.label} />;
    case 'choice':
      return (
        <div className="flex flex-wrap gap-2">
          {q.options!.map((o) => (
            <button key={o.value} type="button" onClick={() => set(q.key, val === o.value ? '' : o.value)} aria-pressed={val === o.value}
              className={`px-3 py-1.5 rounded-full text-sm border ${val === o.value ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 text-gray-700 bg-white'}`}>{o.label}</button>
          ))}
        </div>
      );
    case 'multi': {
      const on = val ? val.split('|') : [];
      return (
        <div className="flex flex-wrap gap-2">
          {q.options!.map((o) => {
            const sel = on.includes(o.value);
            return (
              <button key={o.value} type="button" aria-pressed={sel} onClick={() => set(q.key, (sel ? on.filter((x) => x !== o.value) : [...on, o.value]).join('|'))}
                className={`px-3 py-1.5 rounded-full text-sm border ${sel ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 text-gray-700 bg-white'}`}>{sel && '✓ '}{o.label}</button>
            );
          })}
        </div>
      );
    }
    case 'long':
      return <textarea rows={2} value={val} onChange={(e) => set(q.key, e.target.value)} placeholder={q.placeholder} className={input} />;
    case 'date':
      return <input type="date" value={val} onChange={(e) => set(q.key, e.target.value)} className={input} />;
    default:
      return <input value={val} inputMode={q.type === 'money' || q.type === 'number' ? 'decimal' : undefined} onChange={(e) => set(q.key, e.target.value)}
        placeholder={q.placeholder ?? (q.type === 'money' ? '$' : undefined)} className={input} />;
  }
}

/**
 * The Paperwork step of the listing visit: Working with Real Estate Agents, every blank of the listing agreement,
 * and delivery of the owner's disclosure statements, with red flags as the answers come in.
 */
export function PaperworkStep({ opp, visit, answers, onChange, onPrefill }: {
  opp: ListingOpportunity; visit: VisitData; answers: Answers; onChange: (a: Answers) => void; onPrefill: () => void;
}) {
  const [open, setOpen] = useState<string>(PAPER_GROUPS[0].key);
  const set = (k: string, v: string) => onChange({ ...answers, [k]: v });
  const flags = paperworkFlags(opp, visit, answers);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-gray-200 text-sm">
        <p className="text-gray-700">Your answers fill in the forms below (print them pre-filled for review) and the worksheet for Transact. Owner of record, PIN, legal description, price and HOA come from the county record and this visit; check them against the deed.</p>
        <div className="flex gap-2">
          <button type="button" onClick={onPrefill} className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 bg-white rounded-lg hover:bg-gray-50"><Wand2 size={16} /> Fill blanks</button>
          <Link href={`/dashboard/listings/${opp.id}/paperwork`} target="_blank" className="inline-flex items-center gap-1.5 px-3 py-2 border border-gray-300 bg-white rounded-lg hover:bg-gray-50"><FileText size={16} /> Worksheet</Link>
        </div>
      </div>

      {flags.length > 0 && (
        <section className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="font-semibold text-gray-900 mb-2">Watch for</h2>
          <FlagList flags={flags} />
        </section>
      )}

      {PAPER_GROUPS.map((g) => {
        const p = groupProgress(g, answers);
        const isOpen = open === g.key;
        const complete = p.done >= p.total;
        return (
          <section key={g.key} className="bg-white border border-gray-200 rounded-xl">
            <button type="button" onClick={() => setOpen(isOpen ? '' : g.key)} aria-expanded={isOpen} className="w-full flex items-center gap-3 p-4 text-left">
              <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-semibold ${complete ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'}`}>
                {complete ? <Check size={14} /> : `${p.done}/${p.total}`}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[11px] uppercase tracking-wide text-gray-500">{g.form}</span>
                <span className="block font-semibold text-gray-900">{g.title}</span>
              </span>
              <ChevronDown size={18} className={`text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && (
              <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
                {g.intro && <p className="text-sm text-gray-600">{g.intro}</p>}
                {g.questions.filter((q) => visible(q, answers)).map((q) => {
                  const inline = q.type === 'yn' || q.type === 'check';
                  return (
                    <div key={q.key} className={inline ? 'flex items-start justify-between gap-3 py-1' : 'py-1'}>
                      <label className={`text-sm ${inline ? 'flex-1' : 'block mb-1'}`}>
                        <span className="font-medium text-gray-800">{q.label}</span>
                        {q.ref && <span className="ml-1.5 text-xs text-gray-400">{q.ref}</span>}
                        {q.hint && <span className="block text-xs text-gray-500 font-normal">{q.hint}</span>}
                      </label>
                      <QuestionInput q={q} a={answers} set={set} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      <NetSheetCard opp={opp} answers={answers} onChange={onChange} />

      <FormsPanel opp={opp} answers={answers} />
    </div>
  );
}

/** Read-only answers by form section, for keying into Transact or printing for the file. */
export function PaperworkSummary({ answers }: { answers: Answers }) {
  return (
    <div className="space-y-5">
      {PAPER_GROUPS.map((g) => {
        const rows = g.questions.filter((q) => visible(q, answers));
        return (
          <section key={g.key} className="break-inside-avoid">
            <h2 className="text-sm font-semibold text-gray-900 border-b border-gray-300 pb-1 mb-1">{g.form}: {g.title}</h2>
            <dl className="text-sm">
              {rows.map((q) => {
                const v = displayAnswer(q, (answers[q.key] ?? '').split('|').join(', '));
                return (
                  <div key={q.key} className="grid grid-cols-[64px_1fr_1fr] gap-2 py-0.5 border-b border-gray-100">
                    <dt className="text-xs text-gray-400">{q.ref}</dt>
                    <dt className="text-gray-600">{q.label}</dt>
                    <dd className={v ? 'text-gray-900 whitespace-pre-wrap' : 'text-gray-300'}>{v || (q.optional ? '' : '— needed')}</dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
