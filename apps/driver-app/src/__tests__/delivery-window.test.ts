import { computeDeliveryWindow, formatTimeWindowRange } from '@/lib/delivery-window';

describe('delivery-window helpers', () => {
  const NOW = Date.parse('2026-06-19T18:00:00Z'); // 2:00 PM EDT in America/Toronto

  it('computes pickup and dropoff windows with on-time countdown', () => {
    const summary = computeDeliveryWindow(
      {
        status: 'en_route_to_pickup',
        estimatedPickupAt: '2026-06-19T18:15:00Z', // 2:15 PM EDT (15m from NOW)
        estimatedDropoffAt: '2026-06-19T18:35:00Z', // 2:35 PM EDT
      },
      NOW
    );

    expect(summary.pickupWindowLabel).toBe('2:10 – 2:20 PM');
    expect(summary.dropoffWindowLabel).toBe('2:30 – 2:45 PM');
    expect(summary.countdownLabel).toBe('15m left');
    expect(summary.tone).toBe('on_time');
    expect(summary.isScheduled).toBe(false);
  });

  it('switches countdown target to dropoff phase once picked up and flags tight/overdue', () => {
    const tight = computeDeliveryWindow(
      {
        status: 'en_route_to_dropoff',
        estimatedPickupAt: '2026-06-19T17:45:00Z',
        estimatedDropoffAt: '2026-06-19T18:04:00Z', // 4m left
      },
      NOW
    );
    expect(tight.tone).toBe('tight');
    expect(tight.countdownLabel).toBe('4m left');

    const overdue = computeDeliveryWindow(
      {
        status: 'arrived_at_dropoff',
        estimatedDropoffAt: '2026-06-19T17:52:00Z', // 8m ago
      },
      NOW
    );
    expect(overdue.tone).toBe('overdue');
    expect(overdue.countdownLabel).toBe('8m overdue');
  });

  it('marks scheduled deliveries and formats AM/PM boundary ranges cleanly', () => {
    const scheduled = computeDeliveryWindow(
      {
        status: 'assigned',
        scheduledFor: '2026-06-19T19:00:00Z', // 3:00 PM EDT
        routeToDropoffSeconds: 20 * 60,
      },
      NOW
    );
    expect(scheduled.isScheduled).toBe(true);
    expect(scheduled.dropoffWindowLabel).toBe('2:55 – 3:10 PM');

    const range = formatTimeWindowRange(
      Date.parse('2026-06-19T15:55:00Z'), // 11:55 AM EDT
      Date.parse('2026-06-19T16:10:00Z') // 12:10 PM EDT
    );
    expect(range).toBe('11:55 AM – 12:10 PM');
  });
});
