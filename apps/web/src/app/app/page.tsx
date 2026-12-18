import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { createServerClient, getActiveStorefronts } from '@ridendine/db';
import { CustomerAppHome, type CustomerAppChefCard } from '@/components/app/customer-app-home';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'RideNDine App — Local Food, Rides & Parcel Delivery',
  description: 'Order home-cooked meals from Hamilton chefs, book a local ride, or send a same-hour parcel with live GPS tracking.',
};

export default async function CustomerAppPage() {
  let chefs: CustomerAppChefCard[] = [];

  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(cookieStore);
    const list = await getActiveStorefronts(supabase as any, { limit: 12 });
    chefs = list as unknown as CustomerAppChefCard[];
  } catch (error) {
    console.error('Failed to load storefronts for Customer App:', error);
  }

  return <CustomerAppHome chefs={chefs} />;
}
