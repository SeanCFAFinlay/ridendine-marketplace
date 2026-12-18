import type { NextRequest } from 'next/server';
import {
  createAdminClient,
  updateDriver,
  type Driver,
  type SupabaseClient,
} from '@ridendine/db';
import { driverUpdateSchema } from '@ridendine/validation';
import { getDriverActorContext, errorResponse, successResponse } from '@/lib/engine';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const driverContext = await getDriverActorContext({ requireApproved: false });
    if (!driverContext) {
      return errorResponse('UNAUTHORIZED', 'Not authenticated', 401);
    }

    const adminClient = createAdminClient();
    const { data: driver, error } = await adminClient
      .from('drivers')
      .select('*')
      .eq('id', driverContext.driverId)
      .single();

    if (error || !driver) {
      return errorResponse('NOT_FOUND', 'Driver profile not found', 404);
    }

    return successResponse({ driver });
  } catch (error) {
    console.error('Error fetching driver:', error);
    return errorResponse('INTERNAL_ERROR', 'Internal server error', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const driverContext = await getDriverActorContext({ requireApproved: false });
    if (!driverContext) {
      return errorResponse('UNAUTHORIZED', 'Not authenticated', 401);
    }

    const body = await request.json();
    const parsed = driverUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message || 'Invalid driver payload',
        400
      );
    }
    const { first_name, last_name, phone, profile_image_url } = parsed.data;
    // instant_payouts_enabled and accepted_service_types are not covered by
    // driverUpdateSchema; validate them explicitly here.
    const { instant_payouts_enabled, accepted_service_types } = body;

    const ALLOWED_SERVICE_TYPES = new Set(['food_delivery', 'parcel_delivery', 'passenger_ride']);
    let sanitizedServiceTypes: string[] | undefined;
    if (accepted_service_types !== undefined) {
      if (!Array.isArray(accepted_service_types)) {
        return errorResponse('VALIDATION_ERROR', 'accepted_service_types must be an array', 400);
      }
      const filtered = Array.from(
        new Set(
          accepted_service_types.filter(
            (item): item is string => typeof item === 'string' && ALLOWED_SERVICE_TYPES.has(item)
          )
        )
      );
      if (filtered.length === 0) {
        return errorResponse(
          'VALIDATION_ERROR',
          'At least one accepted service type is required',
          400
        );
      }
      sanitizedServiceTypes = filtered;
    }

    const updates: Partial<Driver> = {};
    if (first_name !== undefined) updates.first_name = first_name;
    if (last_name !== undefined) updates.last_name = last_name;
    if (phone !== undefined) updates.phone = phone;
    if (profile_image_url !== undefined) updates.profile_image_url = profile_image_url;

    const adminClient = createAdminClient();
    const patch = {
      ...updates,
      ...(instant_payouts_enabled !== undefined
        ? { instant_payouts_enabled: Boolean(instant_payouts_enabled) }
        : {}),
      ...(sanitizedServiceTypes !== undefined
        ? { accepted_service_types: sanitizedServiceTypes }
        : {}),
    };

    const updatedDriver = await updateDriver(
      adminClient as unknown as SupabaseClient,
      driverContext.driverId,
      patch as Parameters<typeof updateDriver>[2]
    );

    return successResponse({ driver: updatedDriver });
  } catch (error) {
    console.error('Error updating driver:', error);
    return errorResponse('INTERNAL_ERROR', 'Internal server error', 500);
  }
}
