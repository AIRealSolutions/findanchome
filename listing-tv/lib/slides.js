// Slide plan shared by the image renderer (/api/frame) used by the Pi Zero W player.
// Mirrors the order in public/display.html so both modes tell the same "commercial".

export function buildSlides(l) {
  const secs = Math.max(5, l.slide_seconds || 9);
  const photos = (l.photos || []).filter((p) => p && p.url);
  const hero = photos[0] || null;
  const out = [];

  out.push({ type: 'hero', secs: secs + 2, photo: hero });

  const info = [];
  if (l.amenities?.length) info.push({ type: 'list', secs: secs + 2, title: 'Home Highlights', items: l.amenities.slice(0, 8), columns: 2, photo: photos[2] || hero });
  if (l.neighborhood?.length) info.push({ type: 'list', secs: secs + 2, title: 'Location & Lifestyle', items: l.neighborhood.slice(0, 5), columns: 1, photo: photos[3] || hero });
  const facts = [];
  if (l.year_built) facts.push(`Built in ${l.year_built}`);
  if (l.lot_size) facts.push(`${l.lot_size} lot`);
  if (l.sqft) facts.push(`${Number(l.sqft).toLocaleString('en-US')} heated sq ft`);
  if (l.beds && l.baths) facts.push(`${l.beds} bedrooms · ${l.baths} baths`);
  if (facts.length >= 2) info.push({ type: 'list', secs: secs + 2, title: 'The Details', items: facts, columns: 1, photo: photos[4] || hero });
  if (l.is_hud) {
    info.push({
      type: 'hud', secs: secs + 3, photo: photos[1] || hero,
      items: [
        'Owner-occupant buyers get first priority to bid',
        `Bids are placed through a HUD-registered broker like ${l.brokerage || 'us'}`,
        'FHA, VA, conventional, cash and 203(k) renovation financing may be options',
        l.bid_deadline || 'Ask about current bid deadlines',
      ],
    });
  }

  photos.slice(1, 7).forEach((p, i) => {
    out.push({ type: 'photo', secs: secs - 2, photo: p });
    if (info.length && i % 2 === 1) out.push(info.shift());
  });
  while (info.length) out.push(info.shift());

  out.push({ type: 'contact', secs: secs + 4 });
  return out;
}
