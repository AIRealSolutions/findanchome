import { getListing, publicListing } from '@/lib/listings';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { slug } = await params;
  const listing = await getListing(slug);
  if (!listing) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json(publicListing(listing), {
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
  });
}
