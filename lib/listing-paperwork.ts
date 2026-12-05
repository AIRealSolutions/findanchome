// Listing paperwork covered at the listing visit (the Paperwork step of /dashboard/listings/[id]/visit and the
// worksheet at /dashboard/listings/[id]/paperwork). Answers are the broker's notes for filling in the forms in
// Transact; they are not the forms themselves.
//   • NC REC "Working With Real Estate Agents Disclosure (For Sellers)" (REC 4.27, 1/1/2022; replaces the old Form 160
//     brochure): reviewed at first substantial contact.
//   • Estate Property Flowchart (Form 10-T): who must be named as seller when an owner has died.
//   • Exclusive Right to Sell Listing Agreement (NC REALTORS® Form 101, rev. 7/2026): every blank, by section.
//   • Residential Property and Owners' Association Disclosure Statement (Form 140) and the Mineral and Oil and Gas
//     Rights Disclosure (Form 141): the OWNER must complete these; brokers may not fill them in for the seller.
//     We only track delivery and the broker's own material-fact notes.
// Stored in fanc_listing_opportunities.visit_data.paperwork (no extra columns).

import type { ListingOpportunity } from './listings';
import type { VisitData } from './listing-visit';
import { computeNet, readNetSheet } from './net-sheet';

export type Answers = Record<string, string>;

export type QType = 'yn' | 'text' | 'long' | 'date' | 'money' | 'number' | 'choice' | 'multi' | 'check';

export interface Question {
  key: string;
  label: string;
  /** Form section reference, e.g. "§12(g)". */
  ref?: string;
  type: QType;
  options?: { value: string; label: string }[];
  /** Custom wording for the yes / no buttons, e.g. "Is" / "Is not". */
  yes?: string;
  no?: string;
  /** Show only when another answer matches. */
  when?: { key: string; is: string | string[] };
  hint?: string;
  placeholder?: string;
  /** Left blank is fine (not counted as missing). */
  optional?: boolean;
}

export interface PaperGroup {
  key: string;
  form: string;
  title: string;
  intro?: string;
  questions: Question[];
}

const yn = (key: string, label: string, ref: string, extra: Partial<Question> = {}): Question => ({ key, label, ref, type: 'yn', ...extra });
const detail = (key: string, label: string, on: string, is: string | string[] = 'yes', extra: Partial<Question> = {}): Question =>
  ({ key, label, type: 'long', when: { key: on, is }, ...extra });

export const FINANCING = ['Cash', 'FHA', 'VA', 'USDA', 'Conventional', 'Loan assumption', 'Seller financing', 'Other'];

export const PAPER_GROUPS: PaperGroup[] = [
  {
    key: 'agency',
    form: 'REC 4.27',
    title: 'Working With Real Estate Agents Disclosure (For Sellers)',
    intro: 'Review it with the seller at first substantial contact, before asking for or receiving their confidential information (motivation, price, terms). The seller signs; give them a copy. It is not a contract.',
    questions: [
      { key: 'wwrea_date', label: 'Date reviewed with the seller', type: 'date' },
      {
        key: 'wwrea_types', label: 'Relationship types that may apply (check all)', type: 'multi', options: [
          { value: 'seller_agency', label: 'Seller’s agency (listing)' }, { value: 'dual', label: 'Dual agency' },
          { value: 'designated', label: 'Designated dual agency' }, { value: 'fsbo', label: 'Buyer agent with FSBO seller' },
        ],
      },
      { key: 'wwrea_ack', label: 'Seller signed and received a copy', type: 'check' },
    ],
  },
  {
    key: 'estate',
    form: 'Form 10-T',
    title: 'Estate property (owner has died)',
    intro: 'A deceased person can’t own or sell real property, so never name “The Estate of…” as the seller. Consult an attorney before taking the listing.',
    questions: [
      yn('deceased_owner', 'Has any owner on the deed died?', '10-T'),
      yn('survivorship', 'Owned as joint tenants with right of survivorship or tenants by the entirety, with a surviving owner?', '(1)–(2)', { when: { key: 'deceased_owner', is: 'yes' } }),
      {
        key: 'will', label: 'Did the owner die with a will?', ref: '(3)', type: 'choice', when: { key: 'survivorship', is: 'no' },
        options: [{ value: 'with', label: 'With a will' }, { value: 'without', label: 'Without a will' }],
      },
      {
        key: 'estate_file', label: 'Is the estate file open or closed?', ref: '(4)/(6)', type: 'choice', when: { key: 'will', is: '*' },
        options: [{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }],
      },
      yn('estate_minor', 'Any heir or beneficiary under 18, or any seller with a guardian?', 'Note 1', { when: { key: 'deceased_owner', is: 'yes' } }),
      yn('estate_trust', 'Left to a trust? (trustee must give a trust certification)', 'Note 7', { when: { key: 'deceased_owner', is: 'yes' }, optional: true }),
      yn('estate_elsewhere', 'Estate administered in another state or county?', 'Note 6', { when: { key: 'deceased_owner', is: 'yes' }, optional: true, hint: 'Requires an ancillary proceeding and an exemplified copy filed in the county where the property is.' }),
      { key: 'estate_attorney', label: 'Estate attorney / closing attorney', type: 'text', when: { key: 'deceased_owner', is: 'yes' }, optional: true },
    ],
  },
  {
    key: 'parties',
    form: 'Form 101',
    title: 'Parties, term & property',
    intro: 'Every owner on the deed signs. Owner of record and the legal description come from the county parcel record: verify against the deed.',
    questions: [
      { key: 'sellers', label: 'Seller name(s), exactly as on the deed', ref: 'Parties', type: 'text', hint: 'Owner of record is filled in from the county; check the deed.' },
      { key: 'entity', label: 'Entity seller (LLC, corporation, trust, estate)', ref: 'Signatures', type: 'text', optional: true, placeholder: 'Leave blank for individuals' },
      { key: 'entity_signer', label: 'Signs for the entity (name & title)', ref: 'Signatures', type: 'text', when: { key: 'entity', is: '*' } },
      { key: 'seller_mailing', label: 'Seller mailing address (if not the property)', ref: 'Signatures', type: 'text', optional: true },
      { key: 'expiration', label: 'Expiration date', ref: '§2', type: 'date' },
      yn('existing_agency', 'Currently listed with another firm?', '§2'),
      { key: 'existing_agency_ends', label: 'That listing expires on', type: 'date', when: { key: 'existing_agency', is: 'yes' } },
      { key: 'lot', label: 'Lot / unit', ref: '§3', type: 'text', optional: true },
      { key: 'block', label: 'Block / section', ref: '§3', type: 'text', optional: true },
      { key: 'subdivision', label: 'Subdivision / condominium', ref: '§3', type: 'text', optional: true },
      { key: 'plat_book', label: 'Plat book / slide', ref: '§3', type: 'text', optional: true },
      { key: 'plat_page', label: 'Plat page(s)', ref: '§3', type: 'text', optional: true },
      { key: 'pin', label: 'PIN / PID', ref: '§3', type: 'text' },
      { key: 'deed_book', label: 'Deed book', ref: '§3', type: 'text', optional: true },
      { key: 'deed_page', label: 'Deed page', ref: '§3', type: 'text', optional: true },
      { key: 'legal_other', label: 'Other description', ref: '§3', type: 'long', optional: true },
      yn('additional_parcels', 'Additional parcels included?', '§3', { hint: 'Attach an exhibit (Form 2A10-T).' }),
    ],
  },
  {
    key: 'fixtures',
    form: 'Form 101',
    title: 'Fixtures & personal property',
    intro: 'Standard fixtures convey (alarm systems, appliances that are built in, fans, light fixtures, blinds, generators that are wired, solar, EV chargers…). Seller must unpair smart devices before closing.',
    questions: [
      { key: 'leased_items', label: 'Leased or not owned (won’t convey): solar, alarm, propane tank, water softener…', ref: '§4(b)', type: 'long', optional: true },
      { key: 'excluded_items', label: 'Other items excluded from the sale', ref: '§4(c)', type: 'long', optional: true },
      { key: 'personal_property', label: 'Personal property that conveys at no value', ref: '§4(d)', type: 'long', optional: true, hint: 'Refrigerator, washer and dryer, furniture…' },
    ],
  },
  {
    key: 'price',
    form: 'Form 101',
    title: 'Price & marketing',
    questions: [
      { key: 'list_price', label: 'Listing price', ref: '§5', type: 'money' },
      { key: 'financing', label: 'Seller will accept', ref: '§5', type: 'multi', options: FINANCING.map((f) => ({ value: f, label: f })) },
      { key: 'financing_other', label: '“Other” financing terms', ref: '§5', type: 'text', optional: true, when: { key: 'financing', is: '*' } },
      { key: 'marketing_date', label: 'Marketing begins', ref: '§6', type: 'date' },
      {
        key: 'marketing_option', label: 'Marketing option (seller initials one)', ref: '§6(a)', type: 'choice', options: [
          { value: 'public', label: 'Public marketing' }, { value: 'limited', label: 'Limited distribution' }, { value: 'office', label: 'Office exclusive' },
        ],
      },
      { key: 'limited_how', label: 'Other ways the seller allows it to be marketed', type: 'long', when: { key: 'marketing_option', is: 'limited' }, optional: true },
      yn('coming_soon', '“Coming soon” advertising?', '§6(a)', { when: { key: 'marketing_option', is: 'public' } }),
      { key: 'active_date', label: 'Goes active on', type: 'date', when: { key: 'coming_soon', is: 'yes' } },
      yn('signs', 'Yard signs', '§6(a)', { when: { key: 'marketing_option', is: 'public' } }),
      yn('open_houses', 'Open houses', '§6(a)', { when: { key: 'marketing_option', is: 'public' } }),
      yn('general_advertising', 'General advertising (internet & other media)', '§6(a)', { when: { key: 'marketing_option', is: 'public' } }),
      yn('lockbox', 'Lock box allowed', '§6(c)', { yes: 'Does', no: 'Does not' }),
    ],
  },
  {
    key: 'fees',
    form: 'Form 101',
    title: 'Fees & compensation',
    intro: 'Say it plainly: compensation is not set by law and is fully negotiable (§7(a)).',
    questions: [
      { key: 'fee_retainer', label: 'Non-refundable retainer ($)', ref: '§7(b)', type: 'money', optional: true },
      { key: 'fee_pct', label: '% of gross sales price', ref: '§7(b)', type: 'number', optional: true },
      { key: 'fee_pct_unrep', label: '% if the buyer is unrepresented', ref: '§7(b)', type: 'number', optional: true },
      { key: 'fee_flat', label: 'Flat fee ($)', ref: '§7(b)', type: 'money', optional: true },
      { key: 'fee_other', label: 'Other fee(s)', ref: '§7(b)', type: 'text', optional: true },
      yn('buyer_agent_comp', 'Offer compensation to a buyer’s agent?', '§7(c)', { yes: 'Does', no: 'Does not', hint: 'Give your advice on the pros and cons first; the form says you did.' }),
      {
        key: 'buyer_agent_how', label: 'How', type: 'choice', when: { key: 'buyer_agent_comp', is: 'yes' }, options: [
          { value: 'credit', label: 'Advertise a credit to the buyer' }, { value: 'policy', label: 'Per firm’s attached policy' },
        ],
      },
      { key: 'buyer_agent_amount', label: '% of price or flat $ for the buyer credit', type: 'text', when: { key: 'buyer_agent_how', is: 'credit' } },
      { key: 'total_cost', label: 'Total cost (optional)', ref: '§7(d)', type: 'text', optional: true },
      { key: 'protection_days', label: 'Protection period (days after expiration)', ref: '§7(e)(iii)', type: 'number' },
    ],
  },
  {
    key: 'terms',
    form: 'Form 101',
    title: 'Warranty, inspection, deposits & dual agency',
    questions: [
      yn('home_warranty', 'Seller will buy a home warranty', '§8', { yes: 'Does', no: 'Does not' }),
      { key: 'warranty_limit', label: 'Vendor and cost not to exceed', type: 'text', when: { key: 'home_warranty', is: 'yes' } },
      yn('pre_inspection', 'Seller will pay for a pre-marketing inspection', '§9', { yes: 'Does', no: 'Does not' }),
      yn('trust_account', 'Firm has a trust account for earnest money', '§10(a)', { yes: 'Does', no: 'Does not' }),
      yn('split_earnest', 'Split forfeited earnest money with the firm', '§10(b)', { yes: 'Does', no: 'Does not' }),
      { key: 'dd_fee_to', label: 'Due diligence fee paid to', ref: '§10(c)', type: 'choice', options: [{ value: 'seller', label: 'Seller' }, { value: 'other', label: 'Someone else' }] },
      { key: 'dd_fee_other', label: 'Paid to (name)', type: 'text', when: { key: 'dd_fee_to', is: 'other' } },
      {
        key: 'dual_agency', label: 'Dual agency (seller initials)', ref: '§11(b)', type: 'choice', options: [
          { value: 'not_allowed', label: 'Firm may NOT act as dual agent' },
          { value: 'same_agent', label: 'Dual agency; same agent may represent both' },
          { value: 'not_same_agent', label: 'Dual agency; NOT the same agent' },
          { value: 'designated', label: 'Designated dual agency' },
        ],
      },
    ],
  },
  {
    key: 'disclosures',
    form: 'Form 101',
    title: 'Seller disclosures & representations (§12)',
    intro: 'Ask each one; anything that changes later, the seller updates.',
    questions: [
      yn('relocation', 'Working with a relocation company', '§12(a)', { yes: 'Is', no: 'Is not' }),
      yn('sample_contract', 'Received sample purchase contract & professional services disclosure', '§12(b)', { yes: 'Has', no: 'Has not' }),
      yn('owned_year', 'Has owned the property at least one year', '§12(c)', { yes: 'Has', no: 'Has not' }),
      yn('owns', 'Seller owns the property', '§12(d)', { yes: 'Does', no: 'Does not', hint: 'If not, get a copy of their purchase contract.' }),
      yn('private_access', 'Access is by private road or easement (not a public right of way)', '§12(e)'),
      yn('access_agreement', 'Road / easement maintenance agreement exists', '§12(e)', { yes: 'Is', no: 'Is not', when: { key: 'private_access', is: 'yes' } }),
      yn('mobile_home', 'Mobile home on the property that will be sold', '§12(f)', { yes: 'Does', no: 'Does not' }),
      detail('mobile_home_info', 'VIN, year, model', 'mobile_home'),
      yn('hoa', 'Subject to an owners’ association', '§12(g)', { yes: 'Is', no: 'Is not' }),
      { key: 'hoa_name', label: 'Association name', type: 'text', when: { key: 'hoa', is: 'yes' } },
      { key: 'hoa_contact', label: 'President / manager name & contact', type: 'text', when: { key: 'hoa', is: 'yes' } },
      { key: 'hoa_web', label: 'Website or other info', type: 'text', when: { key: 'hoa', is: 'yes' }, optional: true },
      { key: 'hoa_dues', label: 'Dues or fees', type: 'text', when: { key: 'hoa', is: 'yes' }, placeholder: 'e.g. $300 per year' },
      { key: 'hoa_transfer_fees', label: 'Transfer, move-in and document fees (for the HOA addendum, 2A12-T)', type: 'text', when: { key: 'hoa', is: 'yes' }, optional: true },
      yn('covenants', 'Subject to restrictive covenants (get a copy)', '§12(h)', { yes: 'Is', no: 'Is not' }),
      yn('dispute', 'Known dispute, violation or litigation', '§12(i)', { yes: 'Is', no: 'Is not' }),
      detail('dispute_info', 'Describe', 'dispute'),
      yn('foreign', 'Seller is a foreign person (FIRPTA)', '§12(j)', { yes: 'Is', no: 'Is not' }),
      yn('flood_area', 'In a designated flood or hazard area', '§12(k)(i)', { yes: 'Is', no: 'Is not' }),
      yn('wetlands', 'Affected by creek buffers, wetlands or other water issues', '§12(k)(ii)', { yes: 'Is', no: 'Is not' }),
      yn('flood_insurance', 'Has flood insurance', '§12(k)(iii)', { yes: 'Does', no: 'Does not' }),
      yn('eifs', 'Ever clad with EIFS / synthetic stucco', '§12(l)', { yes: 'Has', no: 'Has not' }),
      yn('termite_bond', 'Termite bond', '§12(m)', { yes: 'Is', no: 'Is not' }),
      yn('termite_transferable', 'Bond is transferable', '§12(m)', { yes: 'Is', no: 'Is not', when: { key: 'termite_bond', is: 'yes' } }),
      { key: 'termite_vendor', label: 'Termite company', type: 'text', when: { key: 'termite_bond', is: 'yes' } },
      yn('bankruptcy', 'Under bankruptcy protection', '§12(n)', { yes: 'Is', no: 'Is not' }),
      yn('special_assessment', 'Special assessment approved or under consideration', '§12(o)', { yes: 'Is', no: 'Is not' }),
      detail('special_assessment_info', 'Describe', 'special_assessment'),
      yn('mortgage', 'Deed of trust, mortgage, HELOC or forbearance (even $0)', '§12(p)', { yes: 'Is', no: 'Is not' }),
      detail('mortgage_info', 'Each lender: name, contact, balance', 'mortgage'),
      yn('current_payments', 'Current on all payments', '§12(p)(i)', { when: { key: 'mortgage', is: 'yes' } }),
      yn('default_notice', 'In default or received a default / foreclosure notice', '§12(p)(ii)'),
      yn('other_liens', 'Other liens (tax, HOA, mechanic’s)', '§12(p)(iii)'),
      yn('judgments', 'Judgments, or aware of something that could cause one', '§12(p)(iv)'),
      yn('ucc', 'UCC fixture filings (often leased solar)', '§12(p)(v)'),
      { key: 'liens_info', label: 'Details on any of the above', ref: '§12(p)(vi)', type: 'long', optional: true },
      yn('lease', 'Subject to a lease (get the lease & manager contact)', '§12(q)', { yes: 'Is', no: 'Is not' }),
      yn('fha_appraisal', 'FHA appraisal in the last 180 days', '§12(r)', { yes: 'Has', no: 'Has not' }),
      yn('fuel_tank', 'Fuel tank on the property', '§12(s)', { yes: 'Does', no: 'Does not' }),
      detail('fuel_tank_info', 'Owned/leased, above/below ground, fuel, in use, refill schedule, vendor', 'fuel_tank'),
      yn('offsite', 'Includes an off-site septic lot, boat slip, garage, parking or storage', '§12(t)', { yes: 'Will', no: 'Will not' }),
      detail('offsite_info', 'Describe', 'offsite'),
      yn('violation', 'In violation of a law, permit or regulation (building, stormwater, zoning…)', '§12(u)', { yes: 'Is', no: 'Is not' }),
      detail('violation_info', 'Explain', 'violation'),
      { key: 'cannot_sell', label: 'Other reasons the seller may not be able to sell', ref: '§12(v)', type: 'long', optional: true },
      { key: 'other_disclosures', label: 'Other seller disclosures or representations', ref: '§12(w)', type: 'long', optional: true },
      { key: 'additional_terms', label: 'Additional terms', ref: '§20', type: 'long', optional: true },
    ],
  },
  {
    key: 'short_sale',
    form: 'Form 104',
    title: 'Short sale',
    intro: 'When the price may not cover the mortgages, liens and closing costs. The Short Sale Addendum goes with the listing agreement; offers then use the Short Sale Addendum to the contract (2A14-T). Avoid negotiating with lienholders yourself: that can be the practice of law.',
    questions: [
      yn('short_sale', 'Could the sale fall short of what the seller owes?', 'Form 104', { hint: 'The seller net sheet below shows it: a negative estimate means a likely short sale.' }),
      { key: 'ss_lienholders', label: 'Every lienholder and the amount owed', ref: '§8', type: 'long', when: { key: 'short_sale', is: 'yes' }, hint: 'The listing agreement (§12(p)) must list all of them.' },
      { key: 'ss_attorney', label: 'Seller’s attorney / CPA advising on credit and tax effects', ref: '§3', type: 'text', when: { key: 'short_sale', is: 'yes' }, optional: true },
      { key: 'ss_docs', label: 'Seller told to gather pay stubs, tax returns, bank statements and a hardship letter', ref: '§7', type: 'check', when: { key: 'short_sale', is: 'yes' } },
      { key: 'ss_options', label: 'Seller told about the alternatives (loan modification, refinance, bankruptcy, deed in lieu)', ref: '§2', type: 'check', when: { key: 'short_sale', is: 'yes' } },
    ],
  },
  {
    key: 'lead',
    form: 'Form 2A9-T',
    title: 'Lead-based paint (built before 1978)',
    intro: 'Federal law (42 U.S.C. 4852d): for housing built before 1978 the seller discloses known lead-based paint and any reports, buyers get the EPA pamphlet and a chance to test, and you, as the agent, must make sure that happens.',
    questions: [
      yn('pre1978', 'Was the home built before 1978?', '2A9-T', { hint: 'Filled in from the year built.' }),
      yn('lead_known', 'Seller knows of lead-based paint or hazards', '(a)', { yes: 'Known', no: 'No knowledge', when: { key: 'pre1978', is: 'yes' } }),
      detail('lead_known_info', 'Explain what and where', 'lead_known'),
      yn('lead_records', 'Seller has reports or records on lead-based paint', '(b)', { yes: 'Has records', no: 'No records', when: { key: 'pre1978', is: 'yes' } }),
      detail('lead_records_list', 'List the documents', 'lead_records'),
      { key: 'lead_pamphlet', label: 'Seller knows buyers must get the EPA pamphlet “Protect Your Family From Lead in Your Home”', type: 'check', when: { key: 'pre1978', is: 'yes' } },
    ],
  },
  {
    key: 'owner_forms',
    form: 'Forms 140 & 141',
    title: 'Owner’s disclosure statements',
    intro: 'The OWNER completes the Residential Property & Owners’ Association Disclosure and the Mineral, Oil & Gas Rights Disclosure. Brokers may not fill them in for the seller. Give them out today, review that every question is answered, and disclose any material fact you know regardless of the owner’s answers.',
    questions: [
      { key: 'rpd_given', label: 'Property disclosure (140) given to seller on', type: 'date' },
      { key: 'rpd_returned', label: 'Completed & signed copy received on', type: 'date', optional: true },
      { key: 'rpd_reviewed', label: 'Reviewed: every question has a response, and every “Yes” has an explanation', type: 'check', optional: true },
      { key: 'mog_given', label: 'Mineral, oil & gas disclosure (141) given to seller on', type: 'date' },
      { key: 'mog_returned', label: 'Completed & signed copy received on', type: 'date', optional: true },
      { key: 'docs_requested', label: 'Documents requested from the seller', type: 'multi', optional: true, options: [
        'Deed', 'Survey / plat', 'HOA docs & covenants', 'Septic permit', 'Well test', 'Elevation certificate', 'Flood insurance declarations',
        'Termite bond', 'Lease', 'Utility bills', 'Warranties & manuals', 'Permits for additions', 'Mortgage payoff info',
      ].map((v) => ({ value: v, label: v })) },
    ],
  },
  {
    key: 'material_facts',
    form: 'Broker',
    title: 'Your material-fact checks',
    intro: 'Your own duty, separate from the owner’s disclosure: what you know or reasonably should know. These are common Southeastern NC trouble spots.',
    questions: [
      { key: 'septic_permit_beds', label: 'Bedrooms allowed by the septic permit', type: 'number', optional: true, hint: 'Don’t advertise more bedrooms than the permit allows.' },
      yn('fema_assistance', 'Prior FEMA / SBA flood disaster assistance', 'Flood', { hint: 'If yes, future owners must carry flood insurance.' }),
      yn('flood_damage', 'Past flood or storm-surge damage or claims (e.g. Florence, Matthew)', 'Flood'),
      yn('elevation_cert', 'Elevation certificate available', 'Flood', { optional: true }),
      yn('polybutylene', 'Polybutylene or galvanized supply pipes', 'Plumbing', { optional: true }),
      yn('unpermitted', 'Additions or finished spaces possibly without permits', 'Permits'),
      yn('military_noise', 'Noise from military or industrial sources (flight paths, ranges)', 'Environment', { optional: true }),
      yn('ust', 'Old underground oil tank', 'Environment', { optional: true }),
      { key: 'material_facts', label: 'Material facts you will disclose', type: 'long', optional: true },
    ],
  },
];

export const ALL_QUESTIONS = PAPER_GROUPS.flatMap((g) => g.questions);

export function visible(q: Question, a: Answers) {
  if (!q.when) return true;
  const v = a[q.when.key] ?? '';
  if (q.when.is === '*') return v.trim() !== '';
  return Array.isArray(q.when.is) ? q.when.is.includes(v) : v === q.when.is;
}

export function groupProgress(g: PaperGroup, a: Answers) {
  const req = g.questions.filter((q) => visible(q, a) && !q.optional && q.type !== 'check');
  const checks = g.questions.filter((q) => visible(q, a) && q.type === 'check' && !q.optional);
  const items = [...req, ...checks];
  const done = items.filter((q) => (a[q.key] ?? '').trim() !== '').length;
  // The fee needs at least one of its options.
  if (g.key === 'fees') {
    const hasFee = ['fee_retainer', 'fee_pct', 'fee_pct_unrep', 'fee_flat', 'fee_other'].some((k) => (a[k] ?? '').trim());
    return { done: done + (hasFee ? 1 : 0), total: items.length + 1 };
  }
  return { done, total: items.length };
}

export function paperworkProgress(a: Answers) {
  return PAPER_GROUPS.reduce((acc, g) => {
    const p = groupProgress(g, a);
    return { done: acc.done + p.done, total: acc.total + p.total };
  }, { done: 0, total: 0 });
}

// ───────────────────────── Prefill ─────────────────────────

type Raw = Record<string, unknown>;
const lower = (r: Raw | undefined) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
const firstKey = (r: Raw, re: RegExp) => {
  const k = Object.keys(r).find((x) => re.test(x) && r[x] != null && String(r[x]).trim() !== '' && String(r[x]).trim() !== '0');
  return k ? String(r[k]).trim() : '';
};

/** Lot, block/section and book/page numbers that appear in a county's legal description text. */
export function parseLegal(text: string) {
  const t = ` ${text.toUpperCase().replace(/\s+/g, ' ')} `;
  const grab = (re: RegExp) => t.match(re)?.[1] ?? '';
  return {
    lot: grab(/\bLOTS? ?#?([0-9A-Z-]+(?: ?(?:&|AND|,) ?[0-9A-Z-]+)*)/),
    block: [grab(/\b(?:BLK|BLOCK) ?([0-9A-Z-]+)/), grab(/\b(?:SEC|SECT|SECTION|PH|PHASE) ?([0-9A-Z-]+)/)].filter(Boolean).join(' / '),
    plat_book: grab(/\b(?:PB|MB|PLAT BOOK|MAP BOOK|PC|PLAT CAB(?:INET)?) ?([0-9A-Z-]+)/),
    plat_page: grab(/\b(?:PB|MB|PLAT BOOK|MAP BOOK|PC|PLAT CAB(?:INET)?) ?[0-9A-Z-]+ ?(?:PG|PAGE|P|SL|SLIDE)S? ?([0-9A-Z-]+)/),
    deed_book: grab(/\b(?:DB|BK|DEED BOOK) ?([0-9]+)/),
    deed_page: grab(/\b(?:DB|BK|DEED BOOK) ?[0-9]+ ?(?:PG|PAGE|P)S? ?([0-9]+)/),
  };
}

/**
 * Suggested answers from what the visit already knows: the county parcel record (owner, PIN, legal description),
 * the visit details (HOA, flood zone, lockbox, conveys…) and the opportunity (price, mortgage). Only fills blanks.
 */
export function prefill(o: ListingOpportunity, v: VisitData, current: Answers): Answers {
  const p = (o.parcel_data ?? {}) as { owner?: string | null; owner2?: string | null; parcelId?: string | null; mailingAddress?: string | null; absentee?: boolean | null; saleDate?: string | null; raw?: Raw };
  const raw = lower(p.raw);
  const legalText = firstKey(raw, /^(legdecfull|legal|legaldesc|legal_desc|legdesc)/);
  const parsed = parseLegal(legalText);
  const owners = [p.owner, p.owner2].filter(Boolean).join(' & ');
  const price = o.estimated_value ?? o.price_expectation;
  const sale = p.saleDate ? new Date(p.saleDate) : null;
  const yearAgo = new Date();
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const zone = v.floodZone ?? '';
  const hoaDues = v.hoaDues ? `$${v.hoaDues}${v.hoaFrequency ? ` ${v.hoaFrequency.toLowerCase()}` : ''}` : '';
  const expiry = new Date();
  expiry.setMonth(expiry.getMonth() + 6);
  const suggestions: Answers = {
    sellers: owners,
    seller_mailing: p.absentee && p.mailingAddress ? p.mailingAddress : '',
    pin: p.parcelId || firstKey(raw, /^(pin|parno|nparno|altparno|reid)$/),
    subdivision: v.subdivision || firstKey(raw, /^subdiv/),
    lot: parsed.lot,
    block: parsed.block,
    plat_book: firstKey(raw, /plat.?(bk|book)|^pb$|map.?book/) || parsed.plat_book,
    plat_page: firstKey(raw, /plat.?(pg|page)|map.?page/) || parsed.plat_page,
    deed_book: firstKey(raw, /deed.?(bk|book)|^db$|^book$/) || parsed.deed_book,
    deed_page: firstKey(raw, /deed.?(pg|page)|^dp$|^page$/) || parsed.deed_page,
    legal_other: legalText,
    excluded_items: v.excluded ?? '',
    personal_property: v.conveys ?? '',
    list_price: price ? String(price) : '',
    lockbox: v.lockbox ? (/lockbox ok/i.test(v.lockbox) ? 'yes' : '') : '',
    signs: v.signOk ? 'yes' : '',
    expiration: expiry.toISOString().slice(0, 10),
    protection_days: '90',
    hoa: v.hoaName && !/^none$/i.test(v.hoaName) ? 'yes' : '',
    hoa_name: v.hoaName && !/^none$/i.test(v.hoaName) ? v.hoaName : '',
    pre1978: o.year_built ? (o.year_built < 1978 ? 'yes' : 'no') : '',
    hoa_dues: hoaDues,
    flood_area: /^(AE|VE)/.test(zone) ? 'yes' : /^X/.test(zone) ? 'no' : '',
    owned_year: sale ? (sale <= yearAgo ? 'yes' : 'no') : '',
    mortgage: o.mortgage_balance != null ? (o.mortgage_balance > 0 ? 'yes' : '') : '',
    mortgage_info: o.mortgage_balance ? `Balance about $${o.mortgage_balance.toLocaleString()}; lender: ` : '',
    lease: o.occupancy === 'tenant' ? 'yes' : '',
    private_access: '',
    marketing_option: 'public',
    general_advertising: 'yes',
  };
  const out: Answers = { ...current };
  for (const [k, val] of Object.entries(suggestions)) if (val && !(current[k] ?? '').trim()) out[k] = val;
  return out;
}

// ───────────────────────── Estate property (Form 10-T) ─────────────────────────

/** Who should be named as seller on every agency agreement, disclosure and contract, per the Estate Property Flowchart. */
export function estateSigners(a: Answers): string {
  if (a.deceased_owner !== 'yes') return '';
  if (a.estate_minor === 'yes') return 'An heir or beneficiary is a minor or has a guardian: don’t use the flowchart. Consult an attorney before listing.';
  if (a.survivorship === 'yes') return 'Box (2): the surviving joint tenant / tenant-by-the-entirety spouse now owns the property and can sell it.';
  if (a.survivorship !== 'no' || !a.will || !a.estate_file) return 'Answer the flowchart questions to see who must sign.';
  const spouses = ' Spouses of any owner must also sign the deed and be added to all agency agreements, disclosures and contracts.';
  if (a.estate_file === 'closed') return `Box (7): name the ${a.will === 'with' ? 'beneficiaries in the will' : 'heirs of the deceased owner'} and their spouses as sellers. Do not name the estate administrator.${spouses}`;
  if (a.will === 'with') return `Box (8): name only the beneficiaries in the will, their spouses, and the executor of the estate as sellers.${spouses}`;
  return `Box (5): name only the heirs, the heirs’ spouses, and the administrator of the estate as sellers.${spouses}`;
}

// ───────────────────────── Red flags ─────────────────────────

export interface Flag { level: 'stop' | 'warn' | 'info'; text: string }

/** Answers that change how you list, price or close: catch them at the kitchen table, not at closing. */
export function paperworkFlags(
  o: Pick<ListingOpportunity, 'bedrooms' | 'owner_name' | 'county' | 'year_built' | 'mortgage_balance' | 'estimated_value' | 'price_expectation'>,
  v: VisitData,
  a: Answers,
): Flag[] {
  const f: Flag[] = [];
  const y = (k: string) => a[k] === 'yes';
  const n = (k: string) => a[k] === 'no';
  if (y('default_notice')) f.push({ level: 'stop', text: 'Default or foreclosure notice: get the case number and sale date, and talk short sale / timeline with the seller and their attorney now.' });
  if (y('bankruptcy')) f.push({ level: 'stop', text: 'Seller is in bankruptcy: the sale may need trustee or court approval. Contact the bankruptcy attorney before listing.' });
  if (n('owns')) f.push({ level: 'stop', text: 'Seller does not own the property yet: get their purchase contract and confirm closing before marketing.' });
  if (y('existing_agency')) f.push({ level: 'warn', text: `Listed with another firm until ${a.existing_agency_ends || '…'}: this agreement can only start after that one ends. Don’t interfere with the existing listing.` });
  if (y('foreign')) f.push({ level: 'warn', text: 'Foreign seller (FIRPTA): the closing attorney may have to withhold part of the sale price for the IRS. Plan net proceeds accordingly.' });
  if (y('mobile_home')) f.push({ level: 'warn', text: 'Mobile home: confirm the title is retired (attached to the land) or that the seller has the title; lenders care.' });
  if (y('private_access') && !y('access_agreement')) f.push({ level: 'warn', text: 'Private road with no maintenance agreement: many lenders require one. Disclose it; consider a road maintenance agreement.' });
  if (y('eifs')) f.push({ level: 'warn', text: 'EIFS / synthetic stucco: buyers will want a stucco inspection; consider ordering one up front.' });
  if (y('ucc')) f.push({ level: 'warn', text: 'UCC fixture filing (often leased solar): get the lease or payoff; it must be resolved or assumed at closing.' });
  if (y('other_liens') || y('judgments')) f.push({ level: 'warn', text: 'Liens or judgments: order a payoff / title search early so they don’t delay closing.' });
  if (y('special_assessment')) f.push({ level: 'warn', text: 'Special assessment pending: decide who pays it and disclose it.' });
  if (y('violation') || y('unpermitted')) f.push({ level: 'warn', text: 'Possible code or permit issues: these are material facts. Discuss permits or pricing before going live.' });
  if (y('fema_assistance')) f.push({ level: 'warn', text: 'Prior federal flood assistance: the buyer will be required to keep flood insurance. A material fact for every buyer.' });
  if (y('flood_damage')) f.push({ level: 'warn', text: 'Past flood damage is a material fact even if repaired.' });
  if (y('polybutylene')) f.push({ level: 'info', text: 'Polybutylene / galvanized pipes: some insurers won’t write a policy. Price or replace.' });
  if (y('fuel_tank') && /below|under/i.test(a.fuel_tank_info ?? '')) f.push({ level: 'warn', text: 'Underground fuel tank: buyers and lenders may require testing or removal.' });
  if (y('ust')) f.push({ level: 'warn', text: 'Old underground oil tank: plan for a tank sweep / removal.' });
  if (y('lease')) f.push({ level: 'info', text: 'Tenant-occupied: get the lease, end date and showing-notice terms; tenants’ rights continue after the sale.' });
  if (n('owned_year')) f.push({ level: 'info', text: 'Owned under a year: possible short-term capital gains, and some lenders have seasoning rules on flips.' });
  if (y('hoa')) f.push({ level: 'info', text: 'HOA: request the governing documents, dues, transfer fees and any pending assessments now.' });
  if (y('termite_bond') && n('termite_transferable')) f.push({ level: 'info', text: 'Termite bond is not transferable: the buyer will need their own.' });
  if (y('fha_appraisal')) f.push({ level: 'info', text: 'FHA appraisal in the last 180 days stays with the property for FHA buyers: get a copy and price with it in mind.' });
  if (a.marketing_option && a.marketing_option !== 'public') f.push({ level: 'info', text: 'Office exclusive / limited distribution: explain the reduced exposure and confirm MLS rules (Clear Cooperation) before agreeing.' });
  const permit = Number(a.septic_permit_beds);
  if (permit && o.bedrooms && o.bedrooms > permit) f.push({ level: 'stop', text: `The septic permit allows ${permit} bedroom${permit === 1 ? '' : 's'} but the home is listed with ${o.bedrooms}. Market it as ${permit} bedrooms (plus bonus / office) or get the septic system re-permitted.` });
  const [net] = computeNet(readNetSheet(a), o, a);
  if (y('short_sale')) f.push({ level: 'warn', text: 'Short sale: have the seller sign the Short Sale Addendum (104) with the listing agreement, list every lienholder, and refer credit and tax questions to an attorney or CPA. Inform lienholders of every offer once a short sale request is submitted.' });
  else if (net.net != null && net.net < 0 && a.net_sheet) f.push({ level: 'stop', text: `The net sheet shows about $${Math.abs(net.net).toLocaleString()} short at the listing price: this would be a short sale. Discuss it now and use the Short Sale Addendum (104).` });
  else if (y('default_notice')) f.push({ level: 'warn', text: 'With a default or foreclosure notice, check whether this is a short sale (run the net sheet) and use the Short Sale Addendum (104) if so.' });
  if (o.year_built && o.year_built < 1978 && a.pre1978 === 'no') f.push({ level: 'warn', text: `The home is recorded as built in ${o.year_built}, but the paperwork says it isn’t pre-1978. Check the year: pre-1978 homes need the lead-based paint disclosure (2A9-T).` });
  if (y('pre1978')) f.push({ level: 'info', text: 'Built before 1978: the lead-based paint disclosure (2A9-T) goes with every offer, buyers get the EPA pamphlet, and you must make sure the seller complies (42 U.S.C. 4852d).' });
  const estate = estateSigners(a);
  if (estate) f.push({ level: a.estate_minor === 'yes' ? 'stop' : 'warn', text: `Estate property: ${estate} Never name “The Estate of…”; a power of attorney ends at death.` });
  if (a.deceased_owner !== 'yes' && /\b(ESTATE|HEIRS?|DEC(EASE)?D|ETAL|ET AL)\b/i.test(o.owner_name ?? '') ) f.push({ level: 'warn', text: 'The owner of record looks like an estate or heirs: ask whether any owner has died and use the Estate Property Flowchart (10-T).' });
  if (/\bESTATE OF\b/i.test(a.sellers ?? '')) f.push({ level: 'stop', text: 'Seller is written as “Estate of…”: a deceased person can’t be a seller. Name the individuals per the Estate Property Flowchart.' });
  if (!a.wwrea_date) f.push({ level: 'warn', text: 'Review the Working With Real Estate Agents Disclosure with the seller before discussing price, motivation or terms.' });
  if (v.sewer && /septic/i.test(v.sewer) && !a.septic_permit_beds) f.push({ level: 'info', text: 'On septic: get the permit to confirm the allowed bedroom count.' });
  if (o.county === 'onslow' && !a.military_noise) f.push({ level: 'info', text: 'Onslow County: check whether the home is under a Camp Lejeune / New River flight path or near a range (noise is a disclosure item).' });
  return f;
}

/** The Answers value from visit_data. */
export const answersOf = (v: VisitData): Answers => v.paperwork ?? {};

/** Display text for an answer (the worksheet). */
export function displayAnswer(q: Question, val: string) {
  if (!val) return '';
  if (q.type === 'yn') return val === 'yes' ? q.yes ?? 'Yes' : val === 'no' ? q.no ?? 'No' : val;
  if (q.type === 'choice') return q.options?.find((o) => o.value === val)?.label ?? val;
  if (q.type === 'check') return val ? '✓' : '';
  if (q.type === 'money') {
    const n = Number(val.replace(/[$,\s]/g, ''));
    return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString()}` : val;
  }
  if (q.type === 'number' && q.key.startsWith('fee_pct')) return `${val}%`;
  return val;
}
