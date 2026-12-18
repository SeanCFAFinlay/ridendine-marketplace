// ============================================================
// Delivery Window & SLA Countdown Formatting (America/Toronto)
// ============================================================

export const DRIVER_TZ = 'America/Toronto';

export type WindowSlaTone = 'on_time' | 'tight' | 'overdue' | 'neutral';

export interface DeliveryWindowSummary {
  /** Formatted pickup window, e.g. "6:10 – 6:20 PM" */
  pickupWindowLabel: string;
  /** Formatted dropoff / delivery window, e.g. "6:30 – 6:45 PM" */
  dropoffWindowLabel: string;
  /** Target timestamp (ms) for the active phase (pickup vs dropoff) */
  activeTargetMs: number | null;
  /** Human-readable countdown badge, e.g. "14 min left", "4 min overdue" */
  countdownLabel: string;
  /** Visual urgency tone */
  tone: WindowSlaTone;
  /** Whether this job has a scheduled delivery window */
  isScheduled: boolean;
}

export interface DeliveryWindowInput {
  status?: string | null;
  createdAt?: string | null;
  estimatedPickupAt?: string | null;
  etaPickupAt?: string | null;
  estimatedReadyAt?: string | null;
  estimatedDropoffAt?: string | null;
  etaDropoffAt?: string | null;
  scheduledFor?: string | null;
  routeToPickupSeconds?: number | null;
  routeToDropoffSeconds?: number | null;
}

function parseMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function formatClock(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DRIVER_TZ,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(new Date(ms))
      .replace(/a\.m\./i, 'AM')
      .replace(/p\.m\./i, 'PM');
  } catch {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
}

export function formatTimeWindowRange(startMs: number, endMs: number): string {
  const startLabel = formatClock(startMs);
  const endLabel = formatClock(endMs);
  if (startLabel === endLabel) return startLabel;
  // Compact when both share AM or PM: "6:10 – 6:20 PM"
  const startMatch = startLabel.match(/^(.*)\s(AM|PM)$/i);
  const endMatch = endLabel.match(/^(.*)\s(AM|PM)$/i);
  if (startMatch && endMatch && startMatch[2]!.toUpperCase() === endMatch[2]!.toUpperCase()) {
    return `${startMatch[1]} – ${endMatch[1]} ${endMatch[2]!.toUpperCase()}`;
  }
  return `${startLabel} – ${endLabel}`;
}

/**
 * Compute Pickup Window, Delivery Window, and live On-Time / Overdue countdown
 * from delivery + order timestamps (falling back gracefully when an estimate
 * hasn't been stamped yet by the routing engine).
 */
export function computeDeliveryWindow(
  input: DeliveryWindowInput,
  nowMs: number = Date.now()
): DeliveryWindowSummary {
  const createdMs = parseMs(input.createdAt) ?? nowMs;
  const scheduledMs = parseMs(input.scheduledFor);
  const pickupSec =
    typeof input.routeToPickupSeconds === 'number' && input.routeToPickupSeconds > 0
      ? input.routeToPickupSeconds
      : 10 * 60;
  const dropoffSec =
    typeof input.routeToDropoffSeconds === 'number' && input.routeToDropoffSeconds > 0
      ? input.routeToDropoffSeconds
      : 15 * 60;

  // Pickup target: prefer ETA -> estimated_pickup_at -> order estimated_ready_at -> derived fallback
  const pickupTargetMs =
    parseMs(input.etaPickupAt) ??
    parseMs(input.estimatedPickupAt) ??
    parseMs(input.estimatedReadyAt) ??
    (scheduledMs ? scheduledMs - dropoffSec * 1000 : createdMs + pickupSec * 1000);

  // Dropoff target: prefer scheduled_for -> eta_dropoff_at -> estimated_dropoff_at -> pickup + dropoff route
  const dropoffTargetMs =
    scheduledMs ??
    parseMs(input.etaDropoffAt) ??
    parseMs(input.estimatedDropoffAt) ??
    pickupTargetMs + dropoffSec * 1000 + 5 * 60_000;

  const pickupWindowLabel = formatTimeWindowRange(pickupTargetMs - 5 * 60_000, pickupTargetMs + 5 * 60_000);
  const dropoffWindowLabel = formatTimeWindowRange(dropoffTargetMs - 5 * 60_000, dropoffTargetMs + 10 * 60_000);

  const status = (input.status ?? '').toLowerCase();
  const isPickupPhase =
    !status ||
    status === 'assigned' ||
    status === 'accepted' ||
    status === 'en_route_to_pickup' ||
    status === 'arrived_at_pickup';

  const activeTargetMs = isPickupPhase ? pickupTargetMs : dropoffTargetMs;
  const diffMinutes = Math.round((activeTargetMs - nowMs) / 60_000);

  let countdownLabel: string;
  let tone: WindowSlaTone;

  if (diffMinutes < 0) {
    const overdueMins = Math.abs(diffMinutes);
    countdownLabel = `${overdueMins}m overdue`;
    tone = 'overdue';
  } else if (diffMinutes === 0) {
    countdownLabel = 'Due now';
    tone = 'tight';
  } else if (diffMinutes <= 5) {
    countdownLabel = `${diffMinutes}m left`;
    tone = 'tight';
  } else {
    countdownLabel = `${diffMinutes}m left`;
    tone = 'on_time';
  }

  return {
    pickupWindowLabel,
    dropoffWindowLabel,
    activeTargetMs,
    countdownLabel,
    tone,
    isScheduled: Boolean(scheduledMs),
  };
}

export function formatShiftEndClock(shiftStartedAt: string | null | undefined, plannedHours: number | null): string | null {
  if (!plannedHours || plannedHours <= 0) return null;
  const startMs = parseMs(shiftStartedAt) ?? Date.now();
  return formatClock(startMs + plannedHours * 3_600_000);
}
