import {
  buildSmsHref,
  isDrinkOrLiquidItem,
  normalizeServiceJobType,
  SERVICE_JOB_CONFIG,
} from '@/lib/service-job';

describe('service-job helpers', () => {
  it('normalizes known job types and defaults unknown values to food_delivery', () => {
    expect(normalizeServiceJobType('food_delivery')).toBe('food_delivery');
    expect(normalizeServiceJobType('parcel_delivery')).toBe('parcel_delivery');
    expect(normalizeServiceJobType('passenger_ride')).toBe('passenger_ride');
    expect(normalizeServiceJobType('unknown')).toBe('food_delivery');
    expect(normalizeServiceJobType(null)).toBe('food_delivery');
  });

  it('requires proof photos for food and parcels, and allows photo-free completion for passenger rides', () => {
    expect(SERVICE_JOB_CONFIG.food_delivery.requiresPickupPhoto).toBe(true);
    expect(SERVICE_JOB_CONFIG.food_delivery.requiresDropoffPhoto).toBe(true);
    expect(SERVICE_JOB_CONFIG.parcel_delivery.requiresPickupPhoto).toBe(true);
    expect(SERVICE_JOB_CONFIG.parcel_delivery.requiresDropoffPhoto).toBe(true);
    expect(SERVICE_JOB_CONFIG.passenger_ride.requiresPickupPhoto).toBe(false);
    expect(SERVICE_JOB_CONFIG.passenger_ride.requiresDropoffPhoto).toBe(false);
  });

  it('detects drinks and liquid soup items for driver bag alerts', () => {
    expect(isDrinkOrLiquidItem('Vietnamese Iced Coffee')).toBe(true);
    expect(isDrinkOrLiquidItem('Pho Tai Beef Noodle Soup')).toBe(true);
    expect(isDrinkOrLiquidItem('Mango Smoothie', 'Beverages')).toBe(true);
    expect(isDrinkOrLiquidItem('Grilled Pork Banh Mi', 'Sandwiches')).toBe(false);
  });

  it('formats native sms: preset links cleanly', () => {
    expect(buildSmsHref('+1 (905) 555-0199', 'I am outside!')).toBe(
      'sms:+19055550199?body=I%20am%20outside!'
    );
  });
});
