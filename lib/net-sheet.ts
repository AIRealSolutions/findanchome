// Seller estimated net sheet (NC REALTORS® Form 110): three price scenarios, the form's expense lines, and the
// estimated proceeds. Kept in the listing's paperwork answers as JSON under `net_sheet`. Lines the visit already
// knows (mortgage payoff, firm compensation, buyer-agent credit, warranty, NC excise stamps) are calculated unless the
// broker types a figure. A negative estimate means a likely short sale (Form 104).

import type { ListingOpportunity } from './listings';
import type { Answers } from './listing-paperwork';

export type Col = 0 | 1 | 2;
export const COLS: Col[] = [0, 1, 2];

export interface NetSheet {
  prices: string[];
  settlement?: string;
  dd: string[];
  values: Record<string, string[]>;
  labels: Record<string, string>;
}

export interface NetLine {
  key: string;
  label: string;
  /** Top of the row on Form 110, in points from the top of the page. */
  top: number;
  /** "Other" rows: the broker names the expense. */
  other?: boolean;
  hint?: string;
}

export const NET_SECTIONS: { title: string; lines: NetLine[] }[] = [
  {
    title: 'Pre-marketing expenses',
    lines: [
      { key: 'appraisal', label: 'Appraisal', top: 184 },
      { key: 'inspections', label: 'Inspections (home, pest, radon, well, septic…)', top: 196 },
      { key: 'repairs', label: 'Repairs or upfits (paint, carpet, fixtures…)', top: 208 },
      { key: 'pre_other1', label: 'Other', top: 220, other: true },
      { key: 'pre_other2', label: 'Other', top: 232, other: true },
    ],
  },
  {
    title: 'Mortgages and liens',
    lines: [
      { key: 'mort1', label: '1st mortgage payoff', top: 256, hint: 'From the mortgage balance on the opportunity' },
      { key: 'mort2', label: '2nd mortgage payoff', top: 268 },
      { key: 'heloc', label: 'Home equity loan', top: 280 },
      { key: 'hoa_assess', label: 'HOA assessment(s)', top: 292 },
      { key: 'fixture_liens', label: 'Fixture liens (solar, windows, HVAC, generator…)', top: 304 },
      { key: 'lien_other1', label: 'Other lien', top: 316, other: true },
      { key: 'lien_other2', label: 'Other lien', top: 328, other: true },
    ],
  },
  {
    title: 'Closing expenses',
    lines: [
      { key: 'attorney', label: 'Attorney fee / document preparation', top: 352 },
      { key: 'listing_comp', label: 'Listing firm compensation', top: 364, hint: 'From the fee in the listing agreement' },
      { key: 'admin_fee', label: 'Listing firm compliance / admin fee', top: 376 },
      { key: 'buyer_comp', label: 'Buyer agent compensation', top: 388, hint: 'From the buyer-agent credit in the listing agreement' },
      { key: 'concessions', label: 'Seller-paid concessions', top: 400 },
      { key: 'warranty', label: 'Home warranty', top: 412, hint: 'From the warranty limit, if the seller is buying one' },
      { key: 'misc', label: 'Miscellaneous fees (copies, express, wire…)', top: 424 },
      { key: 'hoa_dues', label: 'Pro-rated HOA dues', top: 436 },
      { key: 'hoa_fees', label: 'HOA fees (certification, transfer…)', top: 448 },
      { key: 'taxes', label: 'Pro-rated taxes', top: 460 },
      { key: 'recording', label: 'Recording fees', top: 472 },
      { key: 'insp_repairs', label: 'Repairs from home inspection', top: 484 },
      { key: 'stamps', label: 'Revenue stamps ($1 per $500)', top: 496, hint: 'NC excise tax, calculated from the price' },
      { key: 'close_other1', label: 'Other', top: 508, other: true },
      { key: 'close_other2', label: 'Other', top: 520, other: true },
      { key: 'close_other3', label: 'Other', top: 532, other: true },
    ],
  },
];
export const NET_LINES = NET_SECTIONS.flatMap((s) => s.lines);

export const emptyNetSheet = (): NetSheet => ({ prices: ['', '', ''], dd: ['', '', ''], values: {}, labels: {} });

export function readNetSheet(a: Answers): NetSheet {
  try {
    const n = JSON.parse(a.net_sheet || '') as Partial<NetSheet>;
    return { ...emptyNetSheet(), ...n, prices: n.prices ?? ['', '', ''], dd: n.dd ?? ['', '', ''], values: n.values ?? {}, labels: n.labels ?? {} };
  } catch {
    return emptyNetSheet();
  }
}

export const num = (v: string | number | null | undefined) => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const firstMoney = (s?: string) => num(s?.match(/\$?\s*(\d[\d,]*(?:\.\d+)?)/)?.[1]);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The price each column starts from when none is typed: the listing price, then 97% and 95% of it. */
export function autoPrice(o: Pick<ListingOpportunity, 'estimated_value' | 'price_expectation'>, a: Answers, col: Col) {
  const base = num(a.list_price) ?? o.estimated_value ?? o.price_expectation;
  if (!base) return null;
  return col === 0 ? base : Math.round((base * (col === 1 ? 0.97 : 0.95)) / 1000) * 1000;
}

/** A line's calculated figure for a price, or null when the visit doesn't know it. */
export function autoValue(key: string, price: number | null, o: Pick<ListingOpportunity, 'mortgage_balance'>, a: Answers): number | null {
  switch (key) {
    case 'mort1': return o.mortgage_balance ?? null;
    case 'listing_comp': {
      const pct = num(a.fee_pct);
      const flat = num(a.fee_flat);
      if (pct == null && flat == null) return null;
      return round2((pct && price ? (price * pct) / 100 : 0) + (flat ?? 0));
    }
    case 'buyer_comp': {
      if (a.buyer_agent_comp !== 'yes' || a.buyer_agent_how !== 'credit') return null;
      const pct = num(a.buyer_agent_amount?.match(/([\d.]+)\s*%/)?.[1]);
      if (pct != null) return price ? round2((price * pct) / 100) : null;
      return firstMoney(a.buyer_agent_amount);
    }
    case 'warranty': return a.home_warranty === 'yes' ? firstMoney(a.warranty_limit) : null;
    case 'stamps': return price ? Math.ceil(price / 500) : null;
    default: return null;
  }
}

export interface NetColumn {
  price: number | null;
  priceAuto: boolean;
  lines: Record<string, { value: number | null; auto: boolean }>;
  total: number;
  dd: number;
  net: number | null;
}

export function computeNet(ns: NetSheet, o: Pick<ListingOpportunity, 'mortgage_balance' | 'estimated_value' | 'price_expectation'>, a: Answers): NetColumn[] {
  return COLS.map((c) => {
    const typedPrice = num(ns.prices[c]);
    const price = typedPrice ?? autoPrice(o, a, c);
    const lines: NetColumn['lines'] = {};
    let total = 0;
    for (const l of NET_LINES) {
      const typed = num(ns.values[l.key]?.[c]);
      const value = typed ?? autoValue(l.key, price, o, a);
      lines[l.key] = { value, auto: typed == null && value != null };
      total += value ?? 0;
    }
    const dd = num(ns.dd[c]) ?? 0;
    return { price, priceAuto: typedPrice == null && price != null, lines, total: round2(total), dd, net: price == null ? null : round2(price - total - dd) };
  });
}

export const fmtMoney = (n: number | null | undefined) =>
  n == null ? '' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
