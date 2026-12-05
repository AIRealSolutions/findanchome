// The listing visit (/dashboard/listings/[id]/visit): what a broker collects walking through a potential listing,
// the area background that fills in around it, and the property brief the marketing studio
// (/dashboard/listings/[id]/marketing) turns into ad copy and mockups.
// Visit details live in fanc_listing_opportunities.visit_data (see supabase-migrations/listing_visit.sql); the
// standard fields (beds, baths, sq ft…) stay in their own columns.

import { communities, communityPath, type Community } from './communities';
import { COUNTY_NAMES, type CountySlug } from './lifestyles';
import { getNeighborhoodsByCounty, getNeighborhoodsNear, type Neighborhood } from './neighborhoods';
import { formatMoney } from './clients';
import type { ListingOpportunity } from './listings';

// ───────────────────────── Visit data ─────────────────────────

export interface VisitData {
  halfBaths?: string;
  stories?: string;
  garage?: string;
  foundation?: string;
  construction?: string;
  roofType?: string;
  roofAge?: string;
  hvacType?: string;
  hvacAge?: string;
  waterHeaterAge?: string;
  water?: string;
  sewer?: string;
  floodZone?: string;
  hoaName?: string;
  hoaDues?: string;
  hoaFrequency?: string;
  schools?: string;
  subdivision?: string;
  features?: string[];
  upgrades?: string;
  sellerFavorites?: string;
  neighborhoodNotes?: string;
  showingInstructions?: string;
  lockbox?: string;
  pets?: string;
  conveys?: string;
  excluded?: string;
  knownIssues?: string;
  signOk?: boolean;
  /** Next steps promised at the visit. */
  cmaDue?: string;
  nextStep?: string;
  /** Shot-list items the broker marked "not applicable" (e.g. no garage). */
  skippedShots?: string[];
  /** Listing paperwork answers, keyed by question (lib/listing-paperwork.ts). */
  paperwork?: Record<string, string>;
}

export const EMPTY_VISIT: VisitData = {};

// ───────────────────────── Shot list ─────────────────────────

/** Photos to take on the walkthrough, in the order a buyer would see the home. */
export const SHOT_LIST: { group: string; shots: { key: string; label: string; tip: string }[] }[] = [
  {
    group: 'Outside',
    shots: [
      { key: 'front', label: 'Front exterior', tip: 'From the street corner at chest height; the cover photo.' },
      { key: 'front-angle', label: 'Front at an angle', tip: 'Shows depth: the side and the yard.' },
      { key: 'back', label: 'Back of the home', tip: 'Deck or patio in the frame.' },
      { key: 'yard', label: 'Backyard', tip: 'Shoot from the back door outward.' },
      { key: 'street', label: 'Street & neighborhood', tip: 'Curb appeal of the block.' },
      { key: 'view', label: 'View / water', tip: 'Water, golf or marsh view if there is one.' },
    ],
  },
  {
    group: 'Living',
    shots: [
      { key: 'entry', label: 'Entry / foyer', tip: 'Door open, lights on.' },
      { key: 'living', label: 'Living room', tip: 'From the corner, wide; lights on, blinds open.' },
      { key: 'dining', label: 'Dining', tip: 'Chairs tucked in.' },
      { key: 'kitchen', label: 'Kitchen', tip: 'Counters cleared; one wide shot, one of the island or range.' },
      { key: 'kitchen-detail', label: 'Kitchen detail', tip: 'Appliances, backsplash, pantry.' },
      { key: 'family', label: 'Family / bonus room', tip: '' },
      { key: 'office', label: 'Office / flex room', tip: '' },
    ],
  },
  {
    group: 'Bedrooms & baths',
    shots: [
      { key: 'primary', label: 'Primary bedroom', tip: 'Bed made; from the door corner.' },
      { key: 'primary-bath', label: 'Primary bath', tip: 'Toilet lid down, towels folded.' },
      { key: 'closet', label: 'Primary closet', tip: '' },
      { key: 'bed2', label: 'Bedroom 2', tip: '' },
      { key: 'bed3', label: 'Bedroom 3', tip: '' },
      { key: 'bath2', label: 'Second bath', tip: '' },
    ],
  },
  {
    group: 'Systems & extras',
    shots: [
      { key: 'laundry', label: 'Laundry', tip: '' },
      { key: 'garage', label: 'Garage', tip: '' },
      { key: 'porch', label: 'Porch / deck / patio', tip: '' },
      { key: 'pool', label: 'Pool / outdoor living', tip: '' },
      { key: 'hvac', label: 'HVAC & water heater labels', tip: 'For your records: the data plate shows the age.' },
      { key: 'panel', label: 'Electrical panel', tip: 'For your records.' },
      { key: 'issues', label: 'Repairs to note', tip: 'For your records, never for marketing.' },
    ],
  },
];
export const ALL_SHOTS = SHOT_LIST.flatMap((g) => g.shots);
/** Shots kept for the broker's file, never used in marketing. */
export const PRIVATE_SHOTS = ['hvac', 'panel', 'issues'];
export const shotLabel = (key: string) => ALL_SHOTS.find((s) => s.key === key)?.label ?? key;
/** Captions store the shot label; map back to its key. */
export const shotKeyOf = (caption: string | null) => ALL_SHOTS.find((s) => s.label === caption)?.key ?? null;

// ───────────────────────── Options ─────────────────────────

export const FEATURE_GROUPS: { group: string; items: string[] }[] = [
  { group: 'Interior', items: ['Open floor plan', 'Hardwood floors', 'LVP flooring', 'Vaulted ceilings', 'Fireplace', 'Crown molding', 'Walk-in closets', 'Main-floor primary', 'Bonus room', 'Home office', 'Split bedroom plan', 'Smart home features'] },
  { group: 'Kitchen & baths', items: ['Granite / quartz counters', 'Stainless appliances', 'Kitchen island', 'Gas range', 'Walk-in pantry', 'Updated kitchen', 'Updated baths', 'Tile shower', 'Soaking tub', 'Double vanity'] },
  { group: 'Outside', items: ['Screened porch', 'Covered front porch', 'Deck', 'Patio', 'Fenced yard', 'Pool', 'Outdoor kitchen', 'Irrigation', 'Storage shed', 'Mature trees', 'Corner lot', 'Cul-de-sac', 'RV / boat parking'] },
  { group: 'Coastal & lifestyle', items: ['Waterfront', 'Water view', 'Boat dock', 'Boat slip', 'Golf course lot', 'Community pool', 'Beach access', 'Near the beach', 'Near the ICW', 'Gated community', 'Clubhouse', 'Walking trails', 'Near Camp Lejeune'] },
  { group: 'Efficiency & systems', items: ['New roof', 'New HVAC', 'Tankless water heater', 'Solar panels', 'Whole-house generator', 'Energy-efficient windows', 'Hurricane shutters', 'Encapsulated crawlspace', 'Natural gas', 'Fiber internet'] },
];

export const STORIES = ['1', '1.5', '2', '3+', 'Split-level'];
export const GARAGES = ['None', 'Carport', '1-car attached', '2-car attached', '3+ car attached', 'Detached garage'];
export const FOUNDATIONS = ['Slab', 'Crawlspace', 'Basement', 'Pilings / raised', 'Other'];
export const CONSTRUCTIONS = ['Vinyl siding', 'Brick', 'Fiber cement', 'Wood', 'Stucco', 'Stone / mixed'];
export const ROOF_TYPES = ['Architectural shingle', '3-tab shingle', 'Metal', 'Tile', 'Flat / membrane'];
export const HVAC_TYPES = ['Heat pump', 'Gas furnace + A/C', 'Mini-split', 'Geothermal', 'Window units', 'None'];
export const WATER = ['City / county water', 'Well', 'Community well'];
export const SEWER = ['City / county sewer', 'Septic', 'Community system'];
export const FLOOD_ZONES = ['X (minimal)', 'Shaded X (moderate)', 'AE', 'VE', 'Unknown'];
export const HOA_FREQ = ['Monthly', 'Quarterly', 'Annually'];
export const LOCKBOX = ['Lockbox OK', 'Call owner first', 'Owner present', 'Tenant-occupied: 24-hour notice', 'Appointment only'];
export const NEXT_STEPS = ['Deliver CMA & pricing', 'Sign listing agreement', 'Schedule photographer', 'Pre-listing repairs / staging', 'Seller is thinking it over', 'Nurture: check back later'];

// ───────────────────────── Area background ─────────────────────────

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function countySlugOf(county: string | null | undefined): CountySlug | null {
  if (!county) return null;
  const s = slug(county.replace(/ county$/i, ''));
  return (Object.keys(COUNTY_NAMES) as CountySlug[]).find((k) => k === s) ?? null;
}

export interface AreaBackground {
  countyName: string | null;
  community: Community | null;
  neighborhoods: Neighborhood[];
  /** The named subdivision, when the broker's or parcel's subdivision matches one we know. */
  subdivision: Neighborhood | null;
}

/** What we know about where the home is, from the community guides behind /explore. */
export function areaBackground(o: { county: string | null; city: string | null }, subdivisionName?: string | null): AreaBackground {
  const county = countySlugOf(o.county);
  const city = o.city ? slug(o.city) : '';
  const community = (city && communities.find((c) => (!county || c.county === county) && (c.slug === city || slug(c.name) === city || city.startsWith(c.slug)))) || null;
  const nearby = community ? getNeighborhoodsNear(community.slug) : county ? getNeighborhoodsByCounty(county).slice(0, 4) : [];
  const sub = subdivisionName ? slug(subdivisionName) : '';
  const subdivision = sub ? (county ? getNeighborhoodsByCounty(county) : nearby).find((n) => sub.includes(n.slug) || n.slug.includes(sub)) ?? null : null;
  return { countyName: county ? COUNTY_NAMES[county] : o.county ? `${o.county} County` : null, community, neighborhoods: nearby.slice(0, 4), subdivision };
}

export const communityLink = (c: Community) => communityPath(c);

// ───────────────────────── Public record facts ─────────────────────────

type ParcelLike = { totalValue?: number | null; landValue?: number | null; buildingValue?: number | null; saleDate?: string | null; salePrice?: number | null; acres?: number | null; yearBuilt?: number | null; parcelId?: string | null; owner?: string | null; raw?: Record<string, unknown> };

/** The subdivision name some counties publish with the parcel. */
export function parcelSubdivision(p: ParcelLike | null) {
  const raw = p?.raw ? Object.fromEntries(Object.entries(p.raw).map(([k, v]) => [k.toLowerCase(), v])) : {};
  const v = raw.subdivisio ?? raw.subdivision ?? raw.subdiv ?? raw.legdecfull ?? null;
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length < 80 ? s.replace(/\b(SEC|SECT|PH|PHASE|LOT|BLK)\b.*$/i, '').trim() || null : null;
}

export function recordFacts(p: ParcelLike | null) {
  if (!p) return [] as [string, string][];
  return ([
    ['Tax value', p.totalValue ? formatMoney(p.totalValue) : ''],
    ['Land value', p.landValue ? formatMoney(p.landValue) : ''],
    ['Last sale', [p.saleDate, p.salePrice ? formatMoney(p.salePrice) : ''].filter(Boolean).join(' · ')],
    ['Year built', p.yearBuilt && p.yearBuilt > 1700 ? String(p.yearBuilt) : ''],
    ['Acres', p.acres ? p.acres.toLocaleString(undefined, { maximumFractionDigits: 2 }) : ''],
    ['Parcel #', p.parcelId ?? ''],
  ] as [string, string][]).filter(([, v]) => v);
}

// ───────────────────────── Completeness ─────────────────────────

export function visitProgress(o: Partial<ListingOpportunity>, v: VisitData, photoCount: number) {
  const checks: [string, boolean][] = [
    ['Address', !!o.property_address],
    ['Owner contact', !!(o.owner_phone || o.owner_email)],
    ['Beds & baths', o.bedrooms != null && o.bathrooms != null],
    ['Square feet', !!o.sqft],
    ['Year built', !!o.year_built],
    ['Systems (roof, HVAC)', !!(v.roofAge || v.hvacAge)],
    ['Features', (v.features?.length ?? 0) >= 3],
    ['Front exterior photo', photoCount > 0],
    ['8+ photos', photoCount >= 8],
    ['Motivation & timeline', !!(o.reason && o.timeline)],
    ['Showing instructions', !!(v.lockbox || v.showingInstructions)],
    ['Next step', !!v.nextStep],
  ];
  return { done: checks.filter(([, ok]) => ok).length, total: checks.length, missing: checks.filter(([, ok]) => !ok).map(([k]) => k) };
}

// ───────────────────────── Property brief (for marketing) ─────────────────────────

/** Specs line, e.g. "3 bd · 2.5 ba · 1,850 sq ft · 0.31 ac". */
export function specsLine(o: Partial<ListingOpportunity>, v: VisitData) {
  const half = Number(v.halfBaths) || 0;
  const full = o.bathrooms ?? 0;
  const baths = o.bathrooms != null || half ? (half === 1 ? `${full}.5 ba` : half ? `${full} full + ${half} half ba` : `${full} ba`) : '';
  return [
    o.bedrooms != null && `${o.bedrooms} bd`, baths, o.sqft && `${o.sqft.toLocaleString()} sq ft`, o.lot_acres != null && `${o.lot_acres} ac`,
  ].filter(Boolean).join(' · ');
}

/**
 * Everything known about the home as plain text, for the AI copywriter. Seller-private details (mortgage,
 * reason for selling, known issues, owner name) are left out on purpose: marketing never mentions them.
 */
export function propertyBrief(o: ListingOpportunity, v: VisitData, area: AreaBackground) {
  const p = (o.parcel_data ?? null) as ParcelLike | null;
  const line = (k: string, val: unknown) => (val === null || val === undefined || val === '' ? '' : `${k}: ${val}`);
  const hoa = v.hoaDues ? `$${v.hoaDues} ${v.hoaFrequency?.toLowerCase() ?? ''}`.trim() : '';
  const lines = [
    '## Property',
    line('Address', [o.property_address, o.city, 'NC', o.zip_code].filter(Boolean).join(', ')),
    line('County', area.countyName),
    line('Subdivision', v.subdivision || area.subdivision?.name),
    line('Type', o.property_type),
    line('Bedrooms', o.bedrooms),
    line('Full baths', o.bathrooms),
    line('Half baths', v.halfBaths),
    line('Heated sq ft', o.sqft),
    line('Stories', v.stories),
    line('Year built', o.year_built),
    line('Lot acres', o.lot_acres),
    line('Garage / parking', v.garage),
    line('Condition', o.condition),
    line('Construction', [v.construction, v.foundation].filter(Boolean).join(', ')),
    line('Roof', [v.roofType, v.roofAge && `${v.roofAge} years old`].filter(Boolean).join(', ')),
    line('HVAC', [v.hvacType, v.hvacAge && `${v.hvacAge} years old`].filter(Boolean).join(', ')),
    line('Water heater age', v.waterHeaterAge && `${v.waterHeaterAge} years`),
    line('Utilities', [v.water, v.sewer].filter(Boolean).join(', ')),
    line('Flood zone', v.floodZone),
    line('HOA', [v.hoaName, hoa].filter(Boolean).join(' · ')),
    line('Schools (verify)', v.schools),
    line('Features', v.features?.join(', ')),
    line('Recent upgrades', v.upgrades),
    line('What the owner loves about it', v.sellerFavorites),
    line('Neighborhood notes from the broker', v.neighborhoodNotes),
    line('Items that convey', v.conveys),
    p?.totalValue ? line('County tax value', formatMoney(p.totalValue)) : '',
  ];
  if (area.community) {
    lines.push('', `## Area: ${area.community.name} (${area.countyName ?? ''})`, area.community.tagline, area.community.summary,
      ...area.community.quickFacts.map((f) => `${f.label}: ${f.value}`),
      ...area.community.highlights.slice(0, 4).map((h) => `${h.title}: ${h.text}`));
  } else if (area.countyName) {
    lines.push('', `## Area: ${area.countyName}, Southeastern North Carolina`);
  }
  if (area.subdivision) {
    lines.push('', `## Subdivision: ${area.subdivision.name}`, area.subdivision.description, `Amenities: ${area.subdivision.amenities.join(', ')}`,
      area.subdivision.golf ? `Golf: ${area.subdivision.golf}` : '');
  }
  return lines.filter((l) => l !== '').join('\n');
}

// ───────────────────────── Marketing kit ─────────────────────────

export type ListingStatus = 'coming_soon' | 'just_listed' | 'open_house' | 'price_improved' | 'under_contract' | 'just_sold';
export const LISTING_STATUSES: { value: ListingStatus; label: string; banner: string }[] = [
  { value: 'coming_soon', label: 'Coming soon', banner: 'COMING SOON' },
  { value: 'just_listed', label: 'Just listed', banner: 'JUST LISTED' },
  { value: 'open_house', label: 'Open house', banner: 'OPEN HOUSE' },
  { value: 'price_improved', label: 'Price improved', banner: 'NEW PRICE' },
  { value: 'under_contract', label: 'Under contract', banner: 'UNDER CONTRACT' },
  { value: 'just_sold', label: 'Just sold', banner: 'JUST SOLD' },
];
export const statusMeta = (s: ListingStatus) => LISTING_STATUSES.find((x) => x.value === s) ?? LISTING_STATUSES[1];

export const AUDIENCES = ['Coastal lifestyle', 'Luxury', 'First-time buyers', 'Military / VA buyers', 'Investors', 'Retirees / downsizers', 'Move-up families', 'HUD / value buyers'];

export interface MarketingCopy {
  headline: string;
  subhead: string;
  highlights: string[];
  mls_remarks: string;
  flyer_body: string;
  print_ad: string;
  facebook_post: string;
  instagram_caption: string;
  hashtags: string[];
  email_subject: string;
  text_message: string;
  compliance_notes: string[];
}

export interface MarketingSettings {
  status: ListingStatus;
  audience: string;
  price: string;
  openHouse: string;
  link: string;
  instructions: string;
  /** Photo ids in the order the mockups use them; the first is the hero. */
  photoOrder: string[];
}

export interface MarketingKit {
  settings: MarketingSettings;
  copy: MarketingCopy | null;
  generatedAt: string | null;
  generatedBy: 'ai' | 'template' | null;
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cityTag = (city: string | null) => (city ? `#${city.replace(/[^a-z]/gi, '')}NC` : '');

/** Usable copy without AI (no API key, or offline): built from the facts alone. */
export function templateCopy(o: ListingOpportunity, v: VisitData, area: AreaBackground, s: MarketingSettings): MarketingCopy {
  const place = o.city || area.community?.name || area.countyName || 'Southeastern NC';
  const type = (o.property_type || 'home').toLowerCase().replace('single-family', 'home');
  const specs = specsLine(o, v);
  const feats = (v.features ?? []).slice(0, 6);
  const highlights = [
    ...feats,
    v.upgrades ? `Updates: ${v.upgrades.split(/[.;\n]/)[0].trim()}` : '',
    v.garage && v.garage !== 'None' ? v.garage : '',
    o.lot_acres ? `${o.lot_acres}-acre lot` : '',
    o.year_built ? `Built in ${o.year_built}` : '',
  ].filter(Boolean).slice(0, 6);
  const n = Number(s.price.replace(/[$,\s]/g, ''));
  const price = s.price.trim() ? (Number.isFinite(n) && n > 0 ? `$${n.toLocaleString()}` : s.price.trim()) : '';
  const banner = statusMeta(s.status).banner;
  const headline = feats.includes('Waterfront') ? `Waterfront living in ${place}` : `Welcome home to ${place}`;
  const body = [
    `This ${[o.bedrooms && `${o.bedrooms}-bedroom`, type].filter(Boolean).join(' ')} in ${place}${area.subdivision ? ` (${area.subdivision.name})` : ''} ${feats.length ? `features ${list(feats.slice(0, 3).map((f) => f.toLowerCase()))}` : 'is ready for its next owner'}.`,
    v.upgrades ? `Recent updates include ${v.upgrades.replace(/\.$/, '')}.` : '',
    v.sellerFavorites ? `The owners' favorite part: ${v.sellerFavorites.replace(/\.$/, '')}.` : '',
    area.community ? area.community.summary : '',
  ].filter(Boolean).join(' ');
  const tags = ['#NCRealEstate', cityTag(o.city), '#LightkeeperRealty', '#FindANCHome', `#${banner.toLowerCase().replace(/(^|\s)(\w)/g, (_m: string, _s: string, c: string) => c.toUpperCase())}`].filter(Boolean);
  return {
    headline,
    subhead: [specs, price].filter(Boolean).join(' · '),
    highlights,
    mls_remarks: body.slice(0, 1000),
    flyer_body: body,
    print_ad: `${banner}: ${[o.property_address, o.city].filter(Boolean).join(', ')}. ${specs}. ${feats.slice(0, 3).join(', ')}. ${price}`.trim(),
    facebook_post: `🏡 ${banner}${o.city ? ` in ${o.city}` : ''}!\n\n${[o.property_address, specs, price].filter(Boolean).join(' · ')}\n\n${body}\n\n${s.openHouse ? `Open house: ${s.openHouse}\n\n` : ''}Message me for details or a private showing.\n${s.link}`.trim(),
    instagram_caption: `${banner} ✨ ${headline}\n${specs}${price ? ` · ${price}` : ''}\n\n${highlights.slice(0, 4).map((h) => `• ${h}`).join('\n')}\n\nDM for a showing. Link in bio.`,
    hashtags: tags,
    email_subject: `${banner}: ${[o.property_address, o.city].filter(Boolean).join(', ')}`,
    text_message: `${banner}: ${[o.property_address, o.city].filter(Boolean).join(', ')} · ${specs}${price ? ` · ${price}` : ''}. Want to see it?`,
    compliance_notes: [],
  };
}
