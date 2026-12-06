import { getListing } from '@/lib/listings';
import { buildSlides } from '@/lib/slides';

export const dynamic = 'force-dynamic';

// Playlist for the image-based player (Raspberry Pi Zero W, which can't run Chromium).
//   JSON:  /api/frames/<slug>
//   Text:  /api/frames/<slug>?format=txt   → "version <v>" then "<seconds> <url>" per line (easy to read in bash)
export async function GET(req, { params }) {
  const { slug } = await params;
  const listing = await getListing(slug);
  if (!listing) return new Response('Not found', { status: 404 });

  const origin = new URL(req.url).origin;
  const v = encodeURIComponent(String(listing.updated_at || 'x'));
  const frames = buildSlides(listing).map((s, i) => ({
    secs: s.secs,
    url: `${origin}/api/frame/${encodeURIComponent(slug)}/${i}?v=${v}`,
  }));
  const headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };

  if (new URL(req.url).searchParams.get('format') === 'txt') {
    const body = [`version ${listing.updated_at || 'x'}`, ...frames.map((f) => `${f.secs} ${f.url}`)].join('\n') + '\n';
    return new Response(body, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return Response.json({ slug, version: listing.updated_at, frames }, { headers });
}
