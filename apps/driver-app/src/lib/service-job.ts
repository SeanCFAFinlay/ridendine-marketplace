// ============================================================
// Multi-Service Job Metadata (Food Delivery • Parcels • Rides)
// ============================================================

export type ServiceJobType = 'food_delivery' | 'parcel_delivery' | 'passenger_ride';

export const ALL_SERVICE_JOB_TYPES: ServiceJobType[] = [
  'food_delivery',
  'parcel_delivery',
  'passenger_ride',
];

export interface ServiceJobConfig {
  type: ServiceJobType;
  badge: string;
  badgeClasses: string;
  activeHeading: string;
  pickupTitle: string;
  pickupLocationLabel: string;
  pickupContactLabel: string;
  dropoffTitle: string;
  dropoffLocationLabel: string;
  dropoffContactLabel: string;
  requiresPickupPhoto: boolean;
  requiresDropoffPhoto: boolean;
  arrivedPickupStepLabel: string;
  confirmPickupLabel: string;
  enRouteDropoffLabel: string;
  arrivedDropoffStepLabel: string;
  completeActionLabel: string;
  pickupSmsPresets: string[];
  dropoffSmsPresets: string[];
}

export const SERVICE_JOB_CONFIG: Record<ServiceJobType, ServiceJobConfig> = {
  food_delivery: {
    type: 'food_delivery',
    badge: 'Food Delivery',
    badgeClasses: 'bg-primarySoft text-primary',
    activeHeading: 'Active Delivery',
    pickupTitle: 'Pickup',
    pickupLocationLabel: 'Restaurant Location',
    pickupContactLabel: 'Call Restaurant',
    dropoffTitle: 'Dropoff',
    dropoffLocationLabel: 'Customer',
    dropoffContactLabel: 'Call Customer',
    requiresPickupPhoto: true,
    requiresDropoffPhoto: true,
    arrivedPickupStepLabel: 'At Restaurant',
    confirmPickupLabel: 'Confirm Pickup',
    enRouteDropoffLabel: 'Start Navigation to Customer',
    arrivedDropoffStepLabel: 'At Customer',
    completeActionLabel: 'Complete Delivery',
    pickupSmsPresets: [
      'On my way to pick up the order.',
      'I have arrived at the restaurant for pickup.',
    ],
    dropoffSmsPresets: [
      'Hi! I picked up your RideNDine order and am on my way!',
      'I have arrived outside with your order.',
      'Your order is at the door — enjoy!',
    ],
  },
  parcel_delivery: {
    type: 'parcel_delivery',
    badge: 'Parcel / Courier',
    badgeClasses: 'bg-infoSoft text-info',
    activeHeading: 'Active Parcel Delivery',
    pickupTitle: 'Parcel Pickup',
    pickupLocationLabel: 'Sender Location',
    pickupContactLabel: 'Call Sender',
    dropoffTitle: 'Parcel Dropoff',
    dropoffLocationLabel: 'Recipient',
    dropoffContactLabel: 'Call Recipient',
    requiresPickupPhoto: true,
    requiresDropoffPhoto: true,
    arrivedPickupStepLabel: 'At Sender',
    confirmPickupLabel: 'Confirm Parcel Pickup',
    enRouteDropoffLabel: 'Start Navigation to Recipient',
    arrivedDropoffStepLabel: 'At Recipient',
    completeActionLabel: 'Complete Parcel Dropoff',
    pickupSmsPresets: [
      'On my way to pick up your parcel.',
      'I have arrived for parcel pickup.',
    ],
    dropoffSmsPresets: [
      'Your RideNDine parcel is picked up and on the way!',
      'I have arrived outside with your parcel.',
      'Parcel delivered safely — proof photo uploaded.',
    ],
  },
  passenger_ride: {
    type: 'passenger_ride',
    badge: 'Passenger Ride',
    badgeClasses: 'bg-successSoft text-success',
    activeHeading: 'Active Passenger Ride',
    pickupTitle: 'Passenger Pickup',
    pickupLocationLabel: 'Rider Pickup Point',
    pickupContactLabel: 'Call Passenger',
    dropoffTitle: 'Ride Destination',
    dropoffLocationLabel: 'Passenger Destination',
    dropoffContactLabel: 'Call Passenger',
    requiresPickupPhoto: false,
    requiresDropoffPhoto: false,
    arrivedPickupStepLabel: 'At Pickup Point',
    confirmPickupLabel: 'Passenger On Board',
    enRouteDropoffLabel: 'Start Ride to Destination',
    arrivedDropoffStepLabel: 'At Destination',
    completeActionLabel: 'Complete Ride',
    pickupSmsPresets: [
      'On my way to pick you up!',
      'I have arrived at your pickup spot.',
    ],
    dropoffSmsPresets: [
      'We are almost at your destination.',
      'Arrived at your destination — thank you for riding with RideNDine!',
    ],
  },
};

export function normalizeServiceJobType(value: unknown): ServiceJobType {
  if (value === 'parcel_delivery' || value === 'passenger_ride' || value === 'food_delivery') {
    return value;
  }
  return 'food_delivery';
}

const DRINK_OR_LIQUID_PATTERN =
  /\b(drink|drinks|beverage|soda|coke|pepsi|sprite|pop|water|juice|tea|boba|bubble|coffee|latte|espresso|milkshake|shake|smoothie|lemonade|beer|wine|soup|broth|pho|ramen|noodle soup|iced)\b/i;

export function isDrinkOrLiquidItem(name: string, category?: string | null): boolean {
  return DRINK_OR_LIQUID_PATTERN.test(name) || (category ? DRINK_OR_LIQUID_PATTERN.test(category) : false);
}

export function buildSmsHref(phone: string, body: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return `sms:${cleaned}?body=${encodeURIComponent(body)}`;
}
