// ==========================================
// DRIVER-APP DELIVERY OFFERS API
// Shows pending delivery offers for drivers
// ==========================================

import type { NextRequest } from 'next/server';
import { createAdminClient } from '@ridendine/db';
import {
  getEngine,
  getDriverActorContext,
  errorResponse,
  successResponse,
} from '@/lib/engine';

export const dynamic = 'force-dynamic';

type OfferOrder = {
  order_number?: string | null;
  tip?: number | string | null;
  estimated_ready_at?: string | null;
  scheduled_for?: string | null;
  storefront?: { name?: string | null } | Array<{ name?: string | null }> | null;
};

type OfferDelivery = {
  id?: string | null;
  job_type?: string | null;
  pickup_address?: string | null;
  pickup_lat?: number | string | null;
  pickup_lng?: number | string | null;
  dropoff_address?: string | null;
  dropoff_lat?: number | string | null;
  dropoff_lng?: number | string | null;
  estimated_pickup_at?: string | null;
  eta_pickup_at?: string | null;
  estimated_dropoff_at?: string | null;
  eta_dropoff_at?: string | null;
  distance_km?: number | string | null;
  route_to_pickup_seconds?: number | string | null;
  route_to_dropoff_seconds?: number | string | null;
  driver_payout?: number | string | null;
  orders?: OfferOrder | OfferOrder[] | null;
};

type AssignmentOfferRow = {
  id?: string | null;
  delivery_id?: string | null;
  expires_at?: string | null;
  delivery?: OfferDelivery | OfferDelivery[] | null;
};

function firstRelated<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function numericOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function mapOfferForDriver(row: AssignmentOfferRow) {
  const delivery = firstRelated(row.delivery);
  const order = firstRelated(delivery?.orders);
  const storefront = firstRelated(order?.storefront);

  return {
    attemptId: row.id ?? '',
    deliveryId: delivery?.id ?? row.delivery_id ?? '',
    jobType:
      delivery?.job_type === 'parcel_delivery' || delivery?.job_type === 'passenger_ride'
        ? delivery.job_type
        : 'food_delivery',
    pickupAddress: delivery?.pickup_address ?? '',
    pickupLat: numericOrNull(delivery?.pickup_lat),
    pickupLng: numericOrNull(delivery?.pickup_lng),
    dropoffAddress: delivery?.dropoff_address ?? '',
    dropoffLat: numericOrNull(delivery?.dropoff_lat),
    dropoffLng: numericOrNull(delivery?.dropoff_lng),
    estimatedPickupAt: delivery?.eta_pickup_at ?? delivery?.estimated_pickup_at ?? order?.estimated_ready_at ?? null,
    estimatedDropoffAt: order?.scheduled_for ?? delivery?.eta_dropoff_at ?? delivery?.estimated_dropoff_at ?? null,
    scheduledFor: order?.scheduled_for ?? null,
    estimatedDistanceKm: numericOrNull(delivery?.distance_km),
    estimatedPickupSeconds: numericOrNull(delivery?.route_to_pickup_seconds),
    estimatedRouteSeconds: numericOrNull(delivery?.route_to_dropoff_seconds),
    estimatedPayout: numericOrNull(delivery?.driver_payout),
    customerTip: numericOrNull(order?.tip),
    orderNumber: order?.order_number ?? null,
    storefrontName: storefront?.name ?? null,
    expiresAt: row.expires_at ?? '',
  };
}

/**
 * GET /api/offers
 * Get pending delivery offers for the current driver
 */
export async function GET() {
  try {
    const driverContext = await getDriverActorContext();
    if (!driverContext) {
      return errorResponse('UNAUTHORIZED', 'Not authenticated or not approved', 401);
    }

    const adminClient = createAdminClient();

    // Get pending offers for this driver
    const { data: offers, error } = await adminClient
      .from('assignment_attempts')
      .select(`
        *,
        delivery:deliveries (
          id,
          job_type,
          pickup_address,
          pickup_lat,
          pickup_lng,
          dropoff_address,
          dropoff_lat,
          dropoff_lng,
          estimated_pickup_at,
          eta_pickup_at,
          estimated_dropoff_at,
          eta_dropoff_at,
          distance_km,
          route_to_pickup_seconds,
          route_to_dropoff_seconds,
          driver_payout,
          orders!inner (
            order_number,
            total,
            tip,
            estimated_ready_at,
            scheduled_for,
            storefront:chef_storefronts (name)
          )
        )
      `)
      .eq('driver_id', driverContext.driverId)
      .eq('response', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('offered_at', { ascending: false });

    if (error) {
      return errorResponse('FETCH_ERROR', error.message);
    }

    return successResponse({
      offers: (offers || []).map((offer) => mapOfferForDriver(offer as AssignmentOfferRow)),
    });
  } catch (error) {
    console.error('Error fetching offers:', error);
    return errorResponse('INTERNAL_ERROR', 'Internal server error', 500);
  }
}

/**
 * POST /api/offers
 * Accept or decline an offer
 */
export async function POST(request: NextRequest) {
  try {
    const driverContext = await getDriverActorContext();
    if (!driverContext) {
      return errorResponse('UNAUTHORIZED', 'Not authenticated or not approved', 401);
    }

    const body = await request.json();
    const { action, attemptId, reason, driverId } = body;

    if (!attemptId) {
      return errorResponse('MISSING_ATTEMPT', 'Attempt ID is required');
    }

    const engine = getEngine();
    const { actor, driverId: sessionDriverId } = driverContext;
    const resolvedDriverId = typeof driverId === 'string' ? driverId : sessionDriverId;
    if (resolvedDriverId !== sessionDriverId) {
      return errorResponse('FORBIDDEN', 'Driver mismatch');
    }

    if (action === 'accept') {
      const result = await engine.dispatch.respondToOffer(
        attemptId,
        'accept',
        resolvedDriverId,
        actor
      );
      if (!result.success) {
        return errorResponse(result.error!.code, result.error!.message);
      }
      return successResponse(result.data);
    }

    if (action === 'decline') {
      const result = await engine.dispatch.respondToOffer(
        attemptId,
        'decline',
        resolvedDriverId,
        actor,
        reason || 'Driver declined'
      );
      if (!result.success) {
        return errorResponse(result.error!.code, result.error!.message);
      }
      return successResponse({ declined: true });
    }

    return errorResponse('INVALID_ACTION', `Unknown action: ${action}`);
  } catch (error) {
    console.error('Error handling offer:', error);
    return errorResponse('INTERNAL_ERROR', 'Internal server error', 500);
  }
}
