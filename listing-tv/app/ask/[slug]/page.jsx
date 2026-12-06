import { notFound } from 'next/navigation';
import { getListing, publicListing } from '@/lib/listings';
import { listDocs } from '@/lib/docs';
import Chat from './Chat';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const l = await getListing(slug);
  return { title: l ? `Ask about ${l.address}` : 'Listing' };
}

export default async function AskPage({ params, searchParams }) {
  const { slug } = await params;
  const { embed } = (await searchParams) || {};
  const listing = await getListing(slug);
  if (!listing) notFound();
  const docs = await listDocs(listing.id);
  return <Chat listing={publicListing(listing)} docs={docs} embed={embed === '1'} />;
}
