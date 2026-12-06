// Homes our clients own: the house, value updates, service providers, improvements and local government items
// (planning board, board of adjustment, council). Rows live in fanc_client_homes and its child tables
// (supabase-migrations/client_homes.sql); brokers manage them on the client page, clients see the shared parts
// on My Home.

import { createClient } from './supabase/client';

export type HomeStatus = 'current' | 'second_home' | 'investment' | 'previous';
export type SellOutlook = 'not_now' | 'someday' | 'within_2y' | 'within_1y' | 'ready';
export type ValueSource = 'purchase' | 'broker_opinion' | 'cma' | 'appraisal' | 'tax_value' | 'online_estimate';
export type WatchBody = 'town_council' | 'planning_board' | 'board_of_adjustment' | 'county_commissioners' | 'county_planning' | 'hoa' | 'state' | 'other';
export type WatchStatus = 'upcoming' | 'heard' | 'approved' | 'denied' | 'continued' | 'info';
export type WatchImpact = 'info' | 'watch' | 'high';

export interface ClientHome {
  id: string;
  client_id: string;
  transaction_id: string | null;
  created_at: string;
  updated_at: string;
  status: HomeStatus;
  is_primary: boolean;
  address: string;
  city: string | null;
  state: string;
  zip_code: string | null;
  county: string | null;
  jurisdiction: string | null;
  parcel_id: string | null;
  mls_number: string | null;
  listing_url: string | null;
  purchase_date: string | null;
  purchase_price: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  lot_acres: number | null;
  year_built: number | null;
  flood_zone: string | null;
  hoa_name: string | null;
  estimated_value: number | null;
  value_as_of: string | null;
  value_update_months: number;
  last_value_sent_at: string | null;
  sell_outlook: SellOutlook;
  notes: string | null;
}

export interface HomeValue {
  id: string;
  home_id: string;
  as_of: string;
  value: number;
  low: number | null;
  high: number | null;
  source: ValueSource;
  notes: string | null;
  sent_at: string | null;
}

export interface HomeProvider {
  id: string;
  home_id: string;
  category: string;
  company: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  account_number: string | null;
  last_service: string | null;
  next_service: string | null;
  notes: string | null;
  shared_with_client: boolean;
}

export interface HomeImprovement {
  id: string;
  home_id: string;
  done_on: string | null;
  category: string;
  description: string;
  cost: number | null;
  contractor: string | null;
  permit_number: string | null;
  warranty_until: string | null;
  notes: string | null;
}

export interface HomeWatchItem {
  id: string;
  home_id: string;
  created_at: string;
  body: WatchBody;
  title: string;
  case_number: string | null;
  meeting_date: string | null;
  status: WatchStatus;
  impact: WatchImpact;
  url: string | null;
  summary: string | null;
  shared_with_client: boolean;
}

export const HOME_STATUSES: { value: HomeStatus; label: string }[] = [
  { value: 'current', label: 'Lives here now' },
  { value: 'second_home', label: 'Second / vacation home' },
  { value: 'investment', label: 'Rental / investment' },
  { value: 'previous', label: 'No longer owns' },
];

export const SELL_OUTLOOKS: { value: SellOutlook; label: string; tone: string }[] = [
  { value: 'not_now', label: 'Not planning to sell', tone: 'bg-gray-100 text-gray-700' },
  { value: 'someday', label: 'Someday', tone: 'bg-sky-100 text-sky-800' },
  { value: 'within_2y', label: 'Within 2 years', tone: 'bg-amber-100 text-amber-800' },
  { value: 'within_1y', label: 'Within a year', tone: 'bg-orange-100 text-orange-800' },
  { value: 'ready', label: 'Ready to list', tone: 'bg-green-100 text-green-800' },
];

export const VALUE_SOURCES: { value: ValueSource; label: string }[] = [
  { value: 'broker_opinion', label: 'Broker price opinion' },
  { value: 'cma', label: 'Comparative market analysis' },
  { value: 'appraisal', label: 'Appraisal' },
  { value: 'tax_value', label: 'County tax value' },
  { value: 'online_estimate', label: 'Online estimate' },
  { value: 'purchase', label: 'Purchase price' },
];

export const PROVIDER_CATEGORIES = [
  'HVAC', 'Plumbing', 'Electrical', 'Roofing', 'Pest / termite bond', 'Septic', 'Well / water', 'Pool / spa',
  'Lawn / landscaping', 'Irrigation', 'Pressure washing', 'Gutters', 'Handyman', 'General contractor', 'Cleaning',
  'Dock / bulkhead', 'Generator', 'Security / alarm', 'Appliance repair', 'Homeowners insurance', 'Flood insurance',
  'Wind / hail insurance', 'Home warranty', 'Mortgage lender', 'HOA / management', 'Utilities', 'Other',
];

export const IMPROVEMENT_CATEGORIES = [
  'Roof', 'HVAC', 'Water heater', 'Windows / doors', 'Kitchen', 'Bathroom', 'Flooring', 'Paint', 'Electrical',
  'Plumbing', 'Addition', 'Deck / porch', 'Elevation / flood proofing', 'Storm protection', 'Fence', 'Driveway',
  'Landscaping', 'Pool', 'Solar', 'Other',
];

export const WATCH_BODIES: { value: WatchBody; label: string }[] = [
  { value: 'planning_board', label: 'Planning Board' },
  { value: 'board_of_adjustment', label: 'Board of Adjustment' },
  { value: 'town_council', label: 'Town Council' },
  { value: 'county_planning', label: 'County Planning' },
  { value: 'county_commissioners', label: 'County Commissioners' },
  { value: 'hoa', label: 'HOA' },
  { value: 'state', label: 'NC General Assembly / State' },
  { value: 'other', label: 'Other' },
];

export const WATCH_STATUSES: { value: WatchStatus; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'continued', label: 'Continued' },
  { value: 'heard', label: 'Heard' },
  { value: 'approved', label: 'Approved' },
  { value: 'denied', label: 'Denied' },
  { value: 'info', label: 'For information' },
];

export const WATCH_IMPACTS: { value: WatchImpact; label: string; tone: string }[] = [
  { value: 'info', label: 'FYI', tone: 'bg-gray-100 text-gray-700' },
  { value: 'watch', label: 'Watch', tone: 'bg-amber-100 text-amber-800' },
  { value: 'high', label: 'Could affect the home', tone: 'bg-red-100 text-red-800' },
];

export const labelOf = <T extends string>(list: { value: T; label: string }[], v: T) => list.find((x) => x.value === v)?.label ?? v;

// ───────────────────────── Local government links (Southeastern NC) ─────────────────────────

export interface GovLink { label: string; url: string; note?: string }

/** Town-level boards and codes, keyed by jurisdiction (town) name. */
export const TOWN_LINKS: Record<string, GovLink[]> = {
  'Oak Island': [
    { label: 'Meeting agendas, minutes & video', url: 'https://www.oakislandnc.gov/Government/Clerk/Meetings-Information', note: 'Town Council, Planning Board and Board of Adjustment agendas and packets' },
    { label: 'Boards & committees', url: 'https://www.oakislandnc.gov/Government/Clerk/Boards-Committees', note: 'Planning Board and Board of Adjustment members, schedules and archived packets' },
    { label: 'Town of Oak Island', url: 'https://www.oakislandnc.gov', note: 'Permits, zoning (UDO), beach and storm information' },
  ],
  Southport: [
    { label: 'Planning & Zoning Board notices', url: 'https://cityofsouthport.com/category/boa-committees/planning-zoning-board', note: 'Meeting schedule, notices and agendas' },
    { label: 'Zoning Board of Adjustment notices', url: 'https://cityofsouthport.com/category/boa-committees/zoning-board-of-adjustments', note: 'Variances and conditional use permits' },
    { label: 'City of Southport', url: 'https://cityofsouthport.com', note: 'Development services, permits and city news' },
  ],
  Leland: [
    { label: '2026 planning meetings & deadlines (PDF)', url: 'https://www.townofleland.com/sites/default/files/uploads/page-menu-files/town-of-leland-planning-meetings-and-deadline-2026.pdf', note: 'Planning Board, Town Council and Board of Adjustment dates' },
    { label: 'Town of Leland', url: 'https://www.townofleland.com', note: 'Agendas, planning and zoning, permits' },
  ],
};

/** County-level tax, GIS and emergency links, keyed by county name. */
export const COUNTY_LINKS: Record<string, GovLink[]> = {
  Brunswick: [
    { label: 'Brunswick County GIS / parcel viewer', url: 'https://gis.brunswickcountync.gov', note: 'Search by address or parcel ID for tax value, lot lines and zoning' },
    { label: 'Brunswick County tax bills', url: 'http://tax.brunsco.net' },
    { label: 'Brunswick County government', url: 'https://www.brunswickcountync.gov', note: 'County Commissioners, Planning Board, emergency services' },
  ],
  'New Hanover': [{ label: 'New Hanover County government', url: 'https://www.nhcgov.com' }],
  Pender: [{ label: 'Pender County government', url: 'https://www.pendercountync.gov' }],
  Onslow: [{ label: 'Onslow County government', url: 'https://www.onslowcountync.gov' }],
  Columbus: [{ label: 'Columbus County government', url: 'https://www.columbusco.org' }],
};

export const STATE_LINKS: GovLink[] = [
  { label: 'NC Flood Risk Information System', url: 'https://fris.nc.gov', note: 'Flood zone and base flood elevation for the parcel' },
  { label: 'FEMA Flood Map Service Center', url: 'https://msc.fema.gov' },
  { label: 'NC Issues — General Assembly watch', url: 'https://ncissues.com', note: 'State bills that affect homeowners' },
];

export function govLinksFor(home: Pick<ClientHome, 'county' | 'jurisdiction' | 'city'>): { title: string; links: GovLink[] }[] {
  const town = home.jurisdiction || home.city || '';
  const county = (home.county ?? '').replace(/\s+county$/i, '').trim();
  const groups: { title: string; links: GovLink[] }[] = [];
  if (TOWN_LINKS[town]) groups.push({ title: town, links: TOWN_LINKS[town] });
  if (COUNTY_LINKS[county]) groups.push({ title: `${county} County`, links: COUNTY_LINKS[county] });
  groups.push({ title: 'Flood & state', links: STATE_LINKS });
  return groups;
}

// ───────────────────────── Helpers ─────────────────────────

/** When the next value update is due ('' when there's no schedule). */
export function nextValueUpdate(home: ClientHome): string {
  if (!home.value_update_months) return '';
  const base = home.last_value_sent_at?.slice(0, 10) ?? home.purchase_date ?? home.created_at.slice(0, 10);
  const [y, m, d] = base.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1 + home.value_update_months, d));
  // Never sent: due now if the schedule has already passed.
  return next.toISOString().slice(0, 10);
}

/** Gain since purchase, in dollars and percent. */
export function equityChange(home: Pick<ClientHome, 'estimated_value' | 'purchase_price'>) {
  if (!home.estimated_value || !home.purchase_price) return null;
  const dollars = home.estimated_value - home.purchase_price;
  return { dollars, pct: (dollars / home.purchase_price) * 100 };
}

export async function loadHomeDetails(homeIds: string[]) {
  const sb = createClient();
  if (!homeIds.length) return { values: [], providers: [], improvements: [], watch: [] };
  const [v, p, i, w] = await Promise.all([
    sb.from('fanc_home_values').select('*').in('home_id', homeIds).order('as_of', { ascending: false }),
    sb.from('fanc_home_providers').select('*').in('home_id', homeIds).order('category'),
    sb.from('fanc_home_improvements').select('*').in('home_id', homeIds).order('done_on', { ascending: false, nullsFirst: false }),
    sb.from('fanc_home_watch').select('*').in('home_id', homeIds).order('meeting_date', { ascending: false, nullsFirst: false }),
  ]);
  return {
    values: (v.data ?? []) as HomeValue[],
    providers: (p.data ?? []) as HomeProvider[],
    improvements: (i.data ?? []) as HomeImprovement[],
    watch: (w.data ?? []) as HomeWatchItem[],
  };
}
