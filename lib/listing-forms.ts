// Listing forms library: the blank forms a broker brings to a listing appointment, and their pre-filled copies.
//
// The blank PDFs are NOT in this repository (it is public, and the NC REALTORS® forms are licensed to members). Each
// brokerage's admin uploads them once at /dashboard/listings/forms into the private "listing-forms" bucket; brokers
// and admins of that brokerage can download them (supabase-migrations/listing_forms.sql).
//
// Pre-filling happens in the browser with pdf-lib: the blank is downloaded, the paperwork answers are written onto its
// blanks at the positions below, and the result opens for print review. Positions were measured on the revisions
// named in `revision` (pdfplumber coordinates: points from the top-left of a US Letter page). A different revision
// may move the blanks: the library compares each upload's SHA-256 with `measured` and warns when it differs.

import type { ListingOpportunity } from './listings';
import type { Answers } from './listing-paperwork';
import { COUNTY_NAMES } from './lifestyles';
import { BROKERAGE } from './site';
import { NET_LINES, computeNet, fmtMoney, readNetSheet } from './net-sheet';

export const FORMS_BUCKET = 'listing-forms';

export interface FirmInfo {
  firm_name: string;
  firm_license: string;
  firm_phone: string;
  office_address: string;
  agent_name: string;
  agent_license: string;
  agent_contact: string;
}

export const FIRM_FIELDS: { key: keyof FirmInfo; label: string; placeholder?: string }[] = [
  { key: 'firm_name', label: 'Firm name', placeholder: BROKERAGE.name },
  { key: 'firm_license', label: 'Firm license number' },
  { key: 'firm_phone', label: 'Firm phone', placeholder: BROKERAGE.phone },
  { key: 'office_address', label: 'Office address' },
  { key: 'agent_name', label: 'Your name (as licensed)', placeholder: BROKERAGE.agent },
  { key: 'agent_license', label: 'Your license number' },
  { key: 'agent_contact', label: 'Your contact (phone, fax, email)', placeholder: BROKERAGE.phone },
];

export const firmWithDefaults = (f: Partial<FirmInfo> | null): FirmInfo => ({
  firm_name: f?.firm_name || BROKERAGE.name,
  firm_license: f?.firm_license || '',
  firm_phone: f?.firm_phone || BROKERAGE.phone,
  office_address: f?.office_address || '',
  agent_name: f?.agent_name || BROKERAGE.agent,
  agent_license: f?.agent_license || '',
  agent_contact: f?.agent_contact || BROKERAGE.phone,
});

/** What a form is filled from. `o` is the opportunity as it stands now (visit edits applied). */
export interface FillContext {
  o: ListingOpportunity;
  a: Answers;
  firm: FirmInfo;
}

// ───────────────────────── Stamps ─────────────────────────

/** A line to write on: page (1-based), left x, usable width, and the text baseline, all from the top of the page. */
export interface Seg { p: number; x: number; w: number; base: number }
export type Stamp =
  | { kind: 'text'; segs: Seg[]; text: string; align?: 'left' | 'center' | 'right' }
  | { kind: 'check'; p: number; x: number; top: number }
  /** White box over text printed on the blank (e.g. the "0.00" totals on Form 110). */
  | { kind: 'cover'; p: number; x: number; top: number; w: number; h: number };

/** A blank printed as underscores (pdfplumber word box). */
const U = (p: number, x0: number, x1: number, bottom: number): Seg => ({ p, x: x0 + 3, w: x1 - x0 - 5, base: bottom - 2.6 });
/** A blank drawn as a line at `y`. */
const L = (p: number, x0: number, x1: number, y: number): Seg => ({ p, x: x0 + 2, w: x1 - x0 - 4, base: y - 1.8 });
/** A "q" checkbox glyph at (x0, top). */
const Q = (p: number, x: number, top: number): Stamp => ({ kind: 'check', p, x, top });

const T = (segs: Seg | Seg[], text: string | null | undefined, center = false): Stamp[] =>
  text && String(text).trim() ? [{ kind: 'text', segs: Array.isArray(segs) ? segs : [segs], text: String(text).trim(), align: center ? 'center' : 'left' }] : [];
const R = (seg: Seg, text: string): Stamp[] => (text ? [{ kind: 'text', segs: [seg], text, align: 'right' }] : []);
const when = (cond: boolean, ...stamps: Stamp[]) => (cond ? stamps : []);
/** Yes / no checkbox pair. */
const YN = (a: Answers, key: string, yes: Stamp, no: Stamp) => (a[key] === 'yes' ? [yes] : a[key] === 'no' ? [no] : []);

export const fmtDate = (iso?: string) => {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : iso;
};
const money = (v?: string | number | null) => {
  if (v == null || v === '') return '';
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v);
};
const countyName = (slug: string | null) => (slug ? (COUNTY_NAMES as Record<string, string>)[slug]?.replace(/ County$/, '') ?? slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');
const splitSellers = (s: string) => s.split(/\s*(?:&|;|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);

// ───────────────────────── Form 101: Exclusive Right to Sell ─────────────────────────

function fill101({ o, a, firm }: FillContext): Stamp[] {
  const fin = (a.financing ?? '').split('|');
  const fee = (k: string) => (a[k] ?? '').trim() !== '';
  const pub = a.marketing_option === 'public';
  const sellers = splitSellers(a.sellers || o.owner_name || '');
  const contact = [o.owner_phone, o.owner_email].filter(Boolean).join(' · ');
  const mailing = a.seller_mailing || [o.property_address, o.city, o.zip_code ? `NC ${o.zip_code}` : 'NC'].filter(Boolean).join(', ');
  const credit = a.buyer_agent_amount ?? '';
  const creditPct = credit.match(/([\d.]+)\s*%/)?.[1] ?? '';
  const creditFlat = !creditPct ? money(credit.replace(/[^\d.,]/g, '')) : '';
  const pf = (p: number, x0: number, x1: number, y: number, wrap: [number, number, number]) => [L(p, x0, x1, y), L(p, wrap[0], wrap[1], wrap[2])];

  return [
    // Parties, term, property (page 1)
    ...T(U(1, 163.8, 518.9, 58.8), a.sellers || o.owner_name),
    ...T(U(1, 54, 534.1, 70.2), firm.firm_name),
    ...T(U(1, 149.1, 284.1, 155.4), fmtDate(a.expiration)),
    ...when(a.existing_agency === 'yes', Q(1, 90, 160.9), ...T(U(1, 102.3, 219.7, 181.8), fmtDate(a.existing_agency_ends))),
    ...T(L(1, 171.9, 540.1, 200.3), o.property_address),
    ...T(L(1, 130.6, 288, 213.5), o.city),
    ...T(L(1, 309.8, 360.1, 213.5), o.zip_code),
    ...T(L(1, 397.3, 540.1, 213.5), countyName(o.county)),
    ...T(U(1, 144.8, 175, 227.8), a.lot),
    ...T(U(1, 238.9, 274, 227.8), a.block),
    ...T(U(1, 389.4, 564.4, 227.8), a.subdivision),
    ...T(U(1, 173.5, 228.5, 241.1), a.plat_book),
    ...T(U(1, 273.4, 333.3, 241.1), a.plat_page),
    ...T(U(1, 376.1, 565.8, 241.1), a.pin),
    ...T(U(1, 182.8, 562.5, 254.3), a.legal_other),
    ...T(U(1, 349.4, 439.3, 267.5), a.deed_book),
    ...T(U(1, 473.4, 564, 267.5), a.deed_page),
    ...when(a.additional_parcels === 'yes', Q(1, 108, 300.2)),
    // Fixtures & personal property (page 2)
    ...T(pf(2, 412.9, 576.1, 63.5, [72, 504.1, 74.9]), a.leased_items),
    ...T(pf(2, 431.7, 576.1, 115.2, [72, 576.1, 126.7]), a.excluded_items),
    ...T(pf(2, 187.6, 576.1, 155.4, [72, 576.1, 166.9]), a.personal_property),
    // Price & marketing
    ...T(L(2, 263.8, 396.1, 186.5), money(a.list_price)),
    ...([['Cash', 233.5], ['FHA', 269.8], ['VA', 306.3], ['USDA', 337.2], ['Conventional', 380.7], ['Loan assumption', 451], ['Seller financing', 540.1]] as const)
      .flatMap(([k, x]) => when(fin.includes(k), Q(2, x, 189.7))),
    ...when(fin.includes('Other'), Q(2, 96.4, 201.3)),
    ...T(L(2, 136, 396.1, 209.5), a.financing_other),
    ...T(L(2, 160.1, 252, 252), fmtDate(a.marketing_date)),
    ...when(pub && a.coming_soon === 'yes', Q(2, 144, 338.1), ...T(U(2, 498.6, 571.2, 359), fmtDate(a.active_date))),
    ...when(pub && a.signs === 'yes', Q(2, 144, 361.1)),
    ...when(pub && a.open_houses === 'yes', Q(2, 144, 384.1)),
    ...when(pub && a.general_advertising === 'yes', Q(2, 144, 395.6)),
    ...when(a.marketing_option === 'limited', ...T(pf(2, 143.3, 576.1, 513.1, [108, 576.1, 524.6]), a.limited_how)),
    ...YN(a, 'lockbox', Q(2, 151.1, 668.1), Q(2, 183.4, 668.1)),
    // Fees (page 3)
    ...when(fee('fee_retainer'), Q(3, 72, 206.8), ...T(U(3, 213, 307.1, 216.1), money(a.fee_retainer))),
    ...when(fee('fee_pct'), Q(3, 72, 220), ...T(U(3, 90, 125.1, 229.3), a.fee_pct, true)),
    ...when(fee('fee_pct_unrep'), Q(3, 72, 233.2), ...T(U(3, 90, 125.1, 242.5), a.fee_pct_unrep, true)),
    ...when(fee('fee_flat'), Q(3, 72, 246.5), ...T(L(3, 146.1, 324, 254.8), money(a.fee_flat))),
    ...when(fee('fee_other'), Q(3, 72, 259.7), ...T(pf(3, 257.2, 576.1, 268, [90, 576.1, 281.2]), a.fee_other)),
    ...YN(a, 'buyer_agent_comp', Q(3, 206.8, 328.1), Q(3, 238.4, 328.1)),
    ...when(a.buyer_agent_comp === 'yes' && a.buyer_agent_how === 'credit', Q(3, 90, 356.9),
      ...T(U(3, 242.4, 267.5, 366.3), creditPct, true), ...T(U(3, 505.1, 565, 366.3), creditFlat)),
    ...when(a.buyer_agent_comp === 'yes' && a.buyer_agent_how === 'policy', Q(3, 90, 392.1)),
    ...T(L(3, 161.2, 576.1, 472.1), a.total_cost),
    ...T(U(3, 360.1, 405.1, 548), a.protection_days, true),
    // Warranty, inspection, deposits (page 4)
    ...YN(a, 'home_warranty', Q(4, 156.3, 37.9), Q(4, 188.8, 37.9)),
    ...when(a.home_warranty === 'yes', ...T(pf(4, 367.5, 576.1, 57.7, [54, 576.1, 69.1]), a.warranty_limit)),
    ...YN(a, 'pre_inspection', Q(4, 222.1, 80.4), Q(4, 253.4, 80.4)),
    ...YN(a, 'trust_account', Q(4, 93.9, 117.3), Q(4, 126.1, 117.3)),
    ...YN(a, 'split_earnest', Q(4, 269.2, 128.8), Q(4, 301.7, 128.8)),
    ...when(a.dd_fee_to === 'seller', Q(4, 247.8, 151.7)),
    ...when(a.dd_fee_to === 'other', Q(4, 296, 151.7), ...T(L(4, 427.5, 576.1, 160), a.dd_fee_other)),
    // §11(b) dual agency and every "Seller Initials" blank are the seller's to initial: left blank.
    // §12 Seller disclosures (pages 4–6)
    ...YN(a, 'relocation', Q(4, 97.8, 672.7), Q(4, 118.3, 672.7)),
    ...YN(a, 'sample_contract', Q(4, 97.8, 684.2), Q(4, 125.1, 684.2)),
    ...YN(a, 'owned_year', Q(4, 97.8, 695.7), Q(4, 125.1, 695.7)),
    ...YN(a, 'owns', Q(5, 98.2, 37.9), Q(5, 131.3, 37.9)),
    ...when(a.private_access === 'yes', ...YN(a, 'access_agreement', Q(5, 152.5, 72.4), Q(5, 175.7, 72.4))),
    ...YN(a, 'mobile_home', Q(5, 127.5, 95.4), Q(5, 160.2, 95.4)),
    ...when(a.mobile_home === 'yes', ...T(pf(5, 310.1, 576.1, 115.2, [72, 540.1, 126.7]), a.mobile_home_info)),
    ...YN(a, 'hoa', Q(5, 127, 129.9), Q(5, 147.5, 129.9)),
    ...when(a.hoa === 'yes', ...T(L(5, 266, 576.1, 149.7), a.hoa_contact), ...T(L(5, 193.7, 576.1, 161.2), a.hoa_web), ...T(L(5, 216.3, 576.1, 172.7), a.hoa_dues)),
    ...YN(a, 'covenants', Q(5, 127.7, 187.5), Q(5, 149.1, 187.5)),
    ...YN(a, 'dispute', Q(5, 128.5, 210.4), Q(5, 150.7, 210.4)),
    ...when(a.dispute === 'yes', ...T(pf(5, 410.2, 576.1, 230.2, [72, 540.1, 241.7]), a.dispute_info)),
    ...YN(a, 'foreign', Q(5, 97.9, 244.9), Q(5, 118.7, 244.9)),
    ...YN(a, 'flood_area', Q(5, 145, 305.9), Q(5, 165.5, 305.9)),
    ...YN(a, 'wetlands', Q(5, 145, 317.3), Q(5, 165.5, 317.3)),
    ...YN(a, 'flood_insurance', Q(5, 115.8, 328.9), Q(5, 148.1, 328.9)),
    ...YN(a, 'eifs', Q(5, 128.9, 343.9), Q(5, 158.2, 343.9)),
    ...YN(a, 'termite_bond', Q(5, 127.6, 366.8), Q(5, 148.8, 366.8)),
    ...when(a.termite_bond === 'yes', ...YN(a, 'termite_transferable', Q(5, 434.5, 366.8), Q(5, 455.7, 366.8)), ...T(L(5, 262.9, 540.1, 386.6), a.termite_vendor)),
    ...YN(a, 'bankruptcy', Q(5, 97.2, 389.8), Q(5, 116.7, 389.8)),
    ...YN(a, 'special_assessment', Q(5, 125.9, 412.9), Q(5, 145.5, 412.9)),
    ...when(a.special_assessment === 'yes', ...T(pf(5, 109.8, 576.1, 432.7, [72, 540.1, 444.1]), a.special_assessment_info)),
    ...YN(a, 'mortgage', Q(5, 127.5, 447.3), Q(5, 148.5, 447.3)),
    ...when(a.mortgage === 'yes', ...T(pf(5, 438.2, 576.1, 467.1, [72, 576.1, 478.6]), a.mortgage_info)),
    ...T(pf(5, 271.1, 576.1, 562.5, [90, 576.1, 574]), a.liens_info),
    ...YN(a, 'lease', Q(5, 127.1, 580.8), Q(5, 147.9, 580.8)),
    ...YN(a, 'fha_appraisal', Q(5, 127.5, 603.7), Q(5, 155.2, 603.7)),
    ...YN(a, 'fuel_tank', Q(5, 127.6, 626.7), Q(5, 160.6, 626.7)),
    ...when(a.fuel_tank === 'yes', ...T(pf(5, 172.8, 576.1, 658.1, [72, 576.1, 669.6]), a.fuel_tank_info)),
    ...YN(a, 'offsite', Q(5, 128.1, 672.7), Q(5, 158.7, 672.7)),
    ...when(a.offsite === 'yes', ...T(pf(5, 177.9, 576.1, 692.5, [72, 576.1, 704]), a.offsite_info)),
    ...YN(a, 'violation', Q(6, 126.9, 37.9), Q(6, 147.4, 37.9)),
    ...when(a.violation === 'yes', ...T(pf(6, 103.5, 576.1, 69.1, [72, 576.1, 80.6]), a.violation_info)),
    ...T(pf(6, 302.8, 576.1, 92.2, [72, 576.1, 103.7]), a.cannot_sell),
    ...T(pf(6, 252.3, 576.1, 115.2, [72, 576.1, 126.7]), a.other_disclosures),
    // Additional terms & signature blocks (page 7). Signatures and dates are left for signing.
    ...T(pf(7, 135.1, 576.1, 46.2, [54, 576.1, 57.7]), a.additional_terms),
    ...(a.entity
      ? [
        ...T(U(7, 233.1, 562.9, 408.4), a.entity),
        ...T(L(7, 117.6, 288, 422.2), a.entity_signer),
        ...T(U(7, 149.6, 559.3, 438.3), contact),
        ...T(U(7, 108.1, 557.7, 453.2), mailing),
      ]
      : [
        ...T(L(7, 98.8, 252, 296.9), sellers[0]),
        ...T(U(7, 149.6, 559.8, 312.9), contact),
        ...T(U(7, 108, 557.6, 327.9), sellers[0] ? mailing : ''),
        ...T(L(7, 98.8, 252, 352.1), sellers.slice(1).join(' & ')),
        ...T(U(7, 108, 557.6, 383.1), sellers[1] ? mailing : ''),
      ]),
    ...T(L(7, 96, 288, 477.4), firm.firm_name),
    ...T(L(7, 358.3, 432.1, 477.4), firm.firm_license),
    ...T(U(7, 471.2, 561.1, 478.5), firm.firm_phone),
    ...T(L(7, 358.3, 432.1, 492.4), firm.agent_license),
    ...T(U(7, 102, 561.5, 508.4), firm.office_address),
    ...T(U(7, 199, 563.7, 523.4), firm.agent_contact),
  ];
}

// ───────────────────────── Working With Real Estate Agents Disclosure (For Sellers) ─────────────────────────

function fillWwrea({ a, firm }: FillContext): Stamp[] {
  const types = (a.wwrea_types ?? '').split('|');
  const box = (k: string, y: number) => when(types.includes(k), ...T(L(1, 43.5, 86, y), 'X', true));
  return [
    ...box('seller_agency', 319.5), ...box('dual', 390.5), ...box('designated', 468), ...box('fsbo', 525),
    ...T(L(1, 36, 245, 704.8), firm.agent_name),
    ...T(L(1, 252, 351, 704.8), firm.agent_license),
    ...T(L(1, 360, 576, 704.8), firm.firm_name),
  ];
}

// ───────────────────────── 140 & 141: owner-completed; only the header ─────────────────────────

const fullAddress = (o: ListingOpportunity) => [o.property_address, o.city, o.zip_code ? `NC ${o.zip_code}` : 'NC'].filter(Boolean).join(', ');
const ownerNames = ({ o, a }: FillContext) => a.entity || a.sellers || o.owner_name;

const fill140 = (c: FillContext): Stamp[] => [...T(L(1, 156, 576, 118.8), fullAddress(c.o)), ...T(L(1, 109.9, 576, 130.8), ownerNames(c))];
const fill141 = (c: FillContext): Stamp[] => [...T(L(1, 113.8, 504, 585.4), fullAddress(c.o)), ...T(L(1, 113.8, 504, 606.2), ownerNames(c))];

// ───────────────────────── 104: Short Sale Addendum to the listing agreement ─────────────────────────

const fill104 = ({ o, a, firm }: FillContext): Stamp[] => [
  ...T(U(1, 110.9, 571.1, 50.3), fullAddress(o)),
  ...T(U(1, 100.3, 570.5, 84.7), a.sellers || o.owner_name),
  ...T(U(1, 78, 570.2, 98.5), firm.firm_name),
  ...T(U(2, 348.6, 573.9, 528.4), firm.firm_name),
  ...T(U(2, 36, 286.1, 604.3), a.entity),
];

// ───────────────────────── 2A9-T: Lead-based paint (seller's part only) ─────────────────────────

const fill2a9 = ({ o, a }: FillContext): Stamp[] => {
  const seg = (base: number): Seg => ({ p: 1, x: 165, w: 408, base });
  return [
    ...T(U(1, 80.6, 575.1, 72.7), fullAddress(o)),
    ...T(U(1, 64.5, 574.5, 95.8), a.entity || a.sellers || o.owner_name),
    ...YN(a, 'lead_known', Q(1, 144, 408.2), Q(1, 144, 442.8)),
    ...when(a.lead_known === 'yes', ...T([seg(428.5), seg(438.3)], a.lead_known_info)),
    ...YN(a, 'lead_records', Q(1, 144, 477.3), Q(1, 144, 523.2)),
    ...when(a.lead_records === 'yes', ...T([seg(509), seg(518.8)], a.lead_records_list)),
  ];
};

// ───────────────────────── 2A12-T: Owners' Association Disclosure Addendum (seller's part) ─────────────────────────

const fill2a12 = ({ o, a }: FillContext): Stamp[] => {
  const dues = a.hoa_dues ?? '';
  const amount = dues.match(/\$?\s*(\d[\d,]*(?:\.\d+)?)/)?.[1] ?? '';
  const per = dues.replace(/\$?\s*\d[\d,]*(?:\.\d+)?/, '').replace(/\b(per|a|an|every)\b/gi, '').replace(/annual(ly)?/i, 'year').replace(/monthly/i, 'month').replace(/quarterly/i, 'quarter').trim();
  return [
    ...T(U(1, 75.5, 575.9, 61.2), fullAddress(o)),
    ...T(U(1, 64.5, 574.5, 107.3), a.entity || a.sellers || o.owner_name),
    ...when(a.hoa === 'yes', Q(1, 45, 280.3),
      ...T(U(1, 154.2, 544.4, 291.3), a.hoa_name),
      ...T(U(1, 152.3, 227.3, 302.8), amount),
      ...T(U(1, 242.6, 315.1, 302.8), per),
      ...T(U(1, 247.7, 520, 314.3), a.hoa_contact),
      ...T(U(1, 224.9, 545.3, 325.7), a.hoa_web)),
    ...when(a.special_assessment === 'yes', ...T([U(1, 36, 576, 659.2), U(1, 36, 573.5, 670.8)], a.special_assessment_info)),
    ...when(a.hoa === 'yes', ...T([{ p: 2, x: 222, w: 352, base: 93.6 }, { p: 2, x: 54, w: 520, base: 106.5 }, { p: 2, x: 54, w: 520, base: 118.5 }], a.hoa_transfer_fees)),
  ];
};

// ───────────────────────── 142: Vacant Land Disclosure (owner-completed; header only) ─────────────────────────

const fill142 = (c: FillContext): Stamp[] => [...T(L(1, 74.7, 576.1, 96.7), ownerNames(c)), ...T(L(1, 88.5, 576.1, 131.3), fullAddress(c.o))];

// ───────────────────────── 110: Seller Estimated Net Sheet ─────────────────────────

const NET_COL_X: [number, number][] = [[285.3, 382.3], [382.8, 481.3], [481.8, 575.6]];
const cell = (col: number, top: number, dollar = false): Seg => {
  const [x0, x1] = NET_COL_X[col];
  return { p: 1, x: x0 + (dollar ? 12 : 4), w: x1 - x0 - (dollar ? 16 : 8), base: top + 8.2 };
};

function fill110(c: FillContext): Stamp[] {
  const ns = readNetSheet(c.a);
  const cols = computeNet(ns, c.o, c.a);
  const used = cols.map((col) => col.price != null);
  const out: Stamp[] = [
    ...T(L(1, 74.6, 576.1, 70.4), ownerNames(c)),
    ...T(L(1, 88.3, 576.1, 87.7), fullAddress(c.o)),
  ];
  for (const l of NET_LINES) if (l.other) out.push(...T({ p: 1, x: 70, w: 212, base: l.top + 8.2 }, ns.labels[l.key]));
  cols.forEach((col, i) => {
    // The blank prints "0.00" in the total and net cells: cover them in every column.
    const zx = [357, 456, 550][i];
    out.push({ kind: 'cover', p: 1, x: zx, top: 545.5, w: NET_COL_X[i][1] - zx - 1, h: 9.6 });
    out.push({ kind: 'cover', p: 1, x: zx, top: 570.5, w: NET_COL_X[i][1] - zx - 1, h: 9.4 });
    if (!used[i]) return;
    out.push(...R(cell(i, 147, true), fmtMoney(col.price)));
    out.push(...R(cell(i, 159), fmtDate(ns.settlement)));
    for (const l of NET_LINES) out.push(...R(cell(i, l.top), fmtMoney(col.lines[l.key].value)));
    out.push(...R(cell(i, 545, true), fmtMoney(col.total)));
    out.push(...R(cell(i, 558, true), col.dd ? fmtMoney(col.dd) : ''));
    out.push(...R(cell(i, 570.5, true), fmtMoney(col.net)));
  });
  return out;
}

// ───────────────────────── Catalog ─────────────────────────

export interface FormDef {
  key: string;
  title: string;
  code: string;
  revision: string;
  /** SHA-256 of copies the positions were measured on (re-exports of the same revision differ in bytes). */
  measured: string[];
  /** core: every listing. situational: when `needed` says so (always available under More forms). reference: broker's guides. */
  group: 'core' | 'situational' | 'reference';
  /** Why this listing needs it, or null. */
  needed?: (c: FillContext) => string | null;
  /** Left out of the print packet (guides for the broker). */
  noPacket?: boolean;
  pages: number;
  /** Recognize an uploaded file by its name. */
  match: RegExp;
  who: string;
  /** What the pre-filled copy fills in. Absent: blank only. */
  fills?: string;
  fill?: (c: FillContext) => Stamp[];
}

const isLand = (o: ListingOpportunity) => /land|lot/i.test(o.property_type ?? '');

export const LISTING_FORMS: FormDef[] = [
  {
    key: 'wwrea-sellers', code: 'REC 4.27', revision: '1/1/2022', pages: 1,
    title: 'Working With Real Estate Agents Disclosure (For Sellers)',
    measured: ['05f544aab6cc5283df783ab071692626240711ced30f78932720c2484d95b603'], group: 'core',
    match: /working.?with.?real.?estate.?agents.?disclosure|wwrea|4\.27/i,
    who: 'Review at first substantial contact; seller signs and keeps a copy.',
    fills: 'Relationship types checked in the paperwork, your name, license number and firm.',
    fill: fillWwrea,
  },
  {
    key: '101', code: 'Form 101', revision: 'Revised 7/2026', pages: 7,
    title: 'Exclusive Right to Sell Listing Agreement',
    measured: ['08b50e4e74b0262f5930434ca41f9fee6e8311c9bca037e3ade5060ec3e451cf', 'ff0d96a2ccde76ddee61e3287b215f660dbc496e34a0bfd4bef1cf33d9562504'], group: 'core',
    match: /\b101\b|exclusive.?right.?to.?sell/i,
    who: 'Seller and firm sign; seller initials each page.',
    fills: 'Every blank and checkbox from the paperwork answers and the seller/firm contact blocks. Initials, dual-agency initials, signatures and dates are left for signing.',
    fill: fill101,
  },
  {
    key: '140', code: 'Form 140', revision: 'REV 7/2026', pages: 6,
    title: 'Residential Property and Owners’ Association Disclosure Statement',
    measured: ['b5cd2232ea596b6daf8a1d2a89c8831612e1aac6843f749b21413102cfee4b3b'], group: 'situational',
    needed: ({ o }) => (isLand(o) ? null : 'Required for residential property'),
    match: /\b140\b|residential.?property.?and.?owners/i,
    who: 'The OWNER completes it. Brokers may not answer it for them.',
    fills: 'Property address and owner name(s) in the header only.',
    fill: fill140,
  },
  {
    key: '141', code: 'Form 141', revision: 'REC 4.25 (1/1/15)', pages: 1,
    title: 'Mineral and Oil and Gas Rights Mandatory Disclosure Statement',
    measured: ['29b45a8ad8945fc1ef6de1697a951efafe3aae6e8291a8c056482fc75a910cde'], group: 'situational',
    needed: ({ o }) => (isLand(o) ? null : 'Required for residential property'),
    match: /\b141\b|mineral.?and.?oil/i,
    who: 'The OWNER completes it. Brokers may not answer it for them.',
    fills: 'Property address and owner name(s) only.',
    fill: fill141,
  },
  {
    key: '10-t', code: 'Form 10-T', revision: 'Adopted 7/2024', pages: 2,
    title: 'Estate Property Flowchart',
    measured: ['a058ebbe6cd01a630e3f35380bc321b375235d49f2e1e1f92129e7fdd15a4827'], group: 'situational', noPacket: true,
    match: /10-?t\b|estate.?property.?flowchart/i,
    who: 'Reference for the broker when an owner has died. Nothing to fill in.',
    needed: ({ a }) => (a.deceased_owner === 'yes' ? 'An owner on the deed has died' : null),
  },
  {
    key: '110', code: 'Form 110', revision: 'Revised 8/2026', pages: 1,
    title: 'Seller Estimated Net Sheet',
    measured: ['e8a717a46b6fd9826c59ec935f2eb66100d71be07d355df39a66a191b654fdac'], group: 'core',
    match: /\b110\b|net.?sheet/i,
    who: 'Estimates only; seller and agent sign.',
    fills: 'Seller, property, up to three price scenarios and every line of the net sheet, with totals and net proceeds.',
    fill: fill110,
  },
  {
    key: '104', code: 'Form 104', revision: 'Revised 7/2014', pages: 2,
    title: 'Short Sale Addendum to Exclusive Right to Sell Listing Agreement',
    measured: ['79dc3b34556acd4bfb5ea7fbe8f2638b2c440201fd782fe99723d23101e78b1e'], group: 'situational',
    match: /\b104\b|short.?sale/i,
    who: 'Signed with the listing agreement when the sale may not cover what is owed.',
    fills: 'Property, seller, firm and entity name. Initials, signatures and dates are left for signing.',
    fill: fill104,
    needed: ({ o, a }) => {
      if (a.short_sale === 'yes') return 'Marked as a short sale';
      const [net] = computeNet(readNetSheet(a), o, a);
      if (a.net_sheet && net.net != null && net.net < 0) return 'Net sheet shows a shortfall';
      if (a.default_notice === 'yes') return 'Default or foreclosure notice: may be a short sale';
      return null;
    },
  },
  {
    key: '2a9-t', code: 'Form 2A9-T', revision: 'Revised 7/2021', pages: 2,
    title: 'Lead-Based Paint or Lead-Based Paint Hazard Addendum',
    measured: ['3d68cca1722a983f48fce015ac814cd7525de504a0f775620ac815702450ef2f'], group: 'situational',
    match: /2a9|lead.?based/i,
    who: 'Seller completes (a)–(b) now; goes with every offer on a pre-1978 home.',
    fills: 'Property, seller, and the seller’s disclosure (a) and (b) from the paperwork answers. Buyer parts, initials and signatures are left blank.',
    fill: fill2a9,
    needed: ({ o, a }) => (o.year_built && o.year_built < 1978 ? `Built ${o.year_built} (before 1978)` : a.pre1978 === 'yes' ? 'Built before 1978' : null),
  },
  {
    key: '2a12-t', code: 'Form 2A12-T', revision: 'Revised 7/2025', pages: 2,
    title: 'Owners’ Association Disclosure Addendum',
    measured: ['57f515ddad54d7df30d4027ee6b7961eef4dcbfa81338c77a3520fb994bde3a4'], group: 'situational',
    match: /2a12|owner.?s.?association.?disclosure/i,
    who: 'Seller’s HOA representations; goes with offers.',
    fills: 'Property, seller, association name, dues, contact and website, special assessments and transfer fees. The services list, buyer parts and signatures are left blank.',
    fill: fill2a12,
    needed: ({ a }) => (a.hoa === 'yes' ? 'Subject to an owners’ association' : null),
  },
  {
    key: '142', code: 'Form 142', revision: 'REV 7/2026', pages: 3,
    title: 'Vacant Land Disclosure Statement',
    measured: ['7ff1264eacf75ea3f11498849c4b3264193d847b35cd4648ac5821d59c67ce6e'], group: 'situational',
    match: /\b142\b|vacant.?land/i,
    who: 'The OWNER completes it, for vacant land (with Form 12-T offers).',
    fills: 'Seller and property only.',
    fill: fill142,
    needed: ({ o }) => (isLand(o) ? 'Vacant land / lot' : null),
  },
  {
    key: '101g', code: 'Form 101G', revision: 'REV 7/2026', pages: 4, group: 'reference', noPacket: true,
    title: 'Guidelines to Exclusive Right to Sell Listing Agreement',
    measured: ['52422c0cda85efdf0c66b62e405362cd855af985b23520d6f49bbdc752745e25'],
    match: /101g|guidelines.?to.?exclusive/i,
    who: 'NC REALTORS® guidance for completing Form 101.',
  },
  {
    key: '170', code: 'Form 170', revision: 'Adopted 7/2024', pages: 1, group: 'reference',
    title: 'Closing Guidelines for Seller',
    measured: ['4b01e6bc1bd0b169b80b53863865f9ed20e4b04b533ae74772cab23b8824c56b'],
    match: /\b170\b|closing.?guidelines/i,
    who: 'Hand-out for the seller: what to do before closing.',
  },
];

/** The forms this listing needs, with the reason for each situational one. */
export function formsFor(c: FillContext) {
  const needed: { f: FormDef; why?: string }[] = [];
  const more: FormDef[] = [];
  for (const f of LISTING_FORMS) {
    if (f.group === 'core') { needed.push({ f }); continue; }
    const why = f.needed?.(c);
    if (why) needed.push({ f, why });
    else more.push(f);
  }
  return { needed, more };
}

export const formByKey = (key: string) => LISTING_FORMS.find((f) => f.key === key);
export const guessForm = (fileName: string) => LISTING_FORMS.find((f) => f.match.test(fileName));

export interface StoredForm {
  id: string;
  form_key: string;
  path: string;
  file_name: string | null;
  sha256: string | null;
  size_bytes: number | null;
  uploaded_at: string;
}

export async function sha256Hex(bytes: ArrayBuffer) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ───────────────────────── Writing onto the PDF ─────────────────────────

/** Standard PDF fonts only cover Windows-1252; replace or drop anything else. */
const winAnsi = (s: string) => s
  .replace(/[‐-‒]/g, '-').replace(/✓|✔/g, 'X').replace(/\s+/g, ' ')
  .replace(/[^\x20-\x7E\xA0-\xFF‘’“”–—•…€]/g, '');

/** Writes the stamps onto a copy of the blank and returns the new PDF. */
export async function stampPdf(blank: ArrayBuffer, stamps: Stamp[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.load(blank, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.05, 0.12, 0.42);
  const pages = doc.getPages();
  const MAX = 9.5;
  const MIN = 6;

  // Greedy word wrap across the segments at one size; null if it doesn't fit.
  const layout = (words: string[], segs: Seg[], size: number): string[] | null => {
    const lines: string[] = [];
    let i = 0;
    for (const seg of segs) {
      let line = '';
      while (i < words.length) {
        const next = line ? `${line} ${words[i]}` : words[i];
        if (font.widthOfTextAtSize(next, size) <= seg.w) { line = next; i++; } else if (!line) return null; else break;
      }
      lines.push(line);
    }
    return i < words.length ? null : lines;
  };

  for (const s of stamps) {
    if (s.kind === 'cover') {
      const page = pages[s.p - 1];
      if (page) page.drawRectangle({ x: s.x, y: page.getHeight() - s.top - s.h, width: s.w, height: s.h, color: rgb(1, 1, 1) });
      continue;
    }
    if (s.kind === 'check') {
      const page = pages[s.p - 1];
      if (!page) continue;
      const H = page.getHeight();
      const x0 = s.x + 1.7, x1 = s.x + 6.8, y0 = H - (s.top + 0.8), y1 = H - (s.top + 5.9);
      page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 1.2, color: ink });
      page.drawLine({ start: { x: x0, y: y1 }, end: { x: x1, y: y0 }, thickness: 1.2, color: ink });
      continue;
    }
    const words = winAnsi(s.text).split(' ').filter(Boolean);
    if (!words.length) continue;
    let size = MAX;
    let lines: string[] | null = null;
    for (; size >= MIN; size -= 0.5) if ((lines = layout(words, s.segs, size))) break;
    if (!lines) {
      // Still too long at the smallest size: fill what fits and point to the worksheet.
      size = MIN;
      const more = ' … (cont. on attached worksheet)';
      lines = [];
      let rest = words;
      for (const [n, seg] of s.segs.entries()) {
        const last = n === s.segs.length - 1;
        let line = '';
        while (rest.length && font.widthOfTextAtSize(`${line} ${rest[0]}${last ? more : ''}`.trim(), size) <= seg.w) {
          line = `${line} ${rest[0]}`.trim();
          rest = rest.slice(1);
        }
        lines.push(last && rest.length ? `${line}${more}` : line);
      }
    }
    lines.forEach((text, n) => {
      const seg = s.segs[n];
      const page = seg && pages[seg.p - 1];
      if (!page || !text) return;
      const tw = font.widthOfTextAtSize(text, size);
      const x = s.align === 'center' ? seg.x + (seg.w - tw) / 2 : s.align === 'right' ? seg.x + seg.w - tw : seg.x;
      page.drawText(text, { x, y: page.getHeight() - seg.base, size, font, color: ink });
    });
  }
  return doc.save();
}
