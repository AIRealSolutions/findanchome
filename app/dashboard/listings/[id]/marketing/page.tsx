'use client';

import { useParams } from 'next/navigation';
import MarketingStudio from '@/components/MarketingStudio';

export default function ListingMarketingPage() {
  const { id } = useParams<{ id: string }>();
  return <MarketingStudio id={id} />;
}
