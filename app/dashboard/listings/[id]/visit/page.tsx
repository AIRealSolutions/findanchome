'use client';

import { useParams } from 'next/navigation';
import ListingVisit from '@/components/ListingVisit';

export default function ListingVisitPage() {
  const { id } = useParams<{ id: string }>();
  return <ListingVisit id={id} />;
}
