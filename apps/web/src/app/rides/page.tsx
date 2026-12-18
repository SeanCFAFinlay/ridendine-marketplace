import type { Metadata } from 'next';
import { ServiceBookingClient } from '@/components/app/service-booking-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Book a Ride — RideNDine',
  description: 'Request a local RideNDine passenger ride with upfront fare, live GPS tracking, and 4-digit Rider Safety PIN.',
};

export default function RidesPage() {
  return <ServiceBookingClient mode="ride" />;
}
