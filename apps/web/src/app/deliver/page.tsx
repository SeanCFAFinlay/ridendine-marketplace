import type { Metadata } from 'next';
import { ServiceBookingClient } from '@/components/app/service-booking-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Send a Parcel — RideNDine Courier',
  description: 'Fast same-hour parcel and errand delivery across Hamilton with timestamped GPS proof-of-delivery photos.',
};

export default function DeliverParcelPage() {
  return <ServiceBookingClient mode="parcel" />;
}
