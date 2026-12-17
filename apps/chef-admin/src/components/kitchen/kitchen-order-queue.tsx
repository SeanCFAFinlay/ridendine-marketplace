'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Clock, Phone, Printer, Truck, Volume2, VolumeX, X } from 'lucide-react';
import { Badge, Button, LiveIndicator } from '@ridendine/ui';
import type { LiveIndicatorStatus } from '@ridendine/ui';
import { KITCHEN_NEXT_TRANSITION, KITCHEN_REJECT_TRANSITION } from '@ridendine/utils';
import type { KitchenTransition } from '@ridendine/utils';
import { playNewOrderChime } from '@/lib/sound';
import { useStorefrontOrdersRealtime } from '@/hooks/use-storefront-orders-realtime';
import { PrepCountdown } from './prep-countdown';
import type { KitchenTicket } from '@/lib/kitchen';

/** Minimal shape the realtime hook delivers for kitchen tickets. */
interface RealtimeOrder {
  id: string;
  order_number?: string | null;
  status: string;
  created_at?: string | null;
  storefront_id?: string | null;
  customer?: { first_name?: string | null; last_name?: string | null } | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function urgencyTarget(ticket: KitchenTicket): number {
  if (ticket.estimatedReadyAt) {
    return new Date(ticket.estimatedReadyAt).getTime();
  }
  if (ticket.prepStartedAt && ticket.estimatedPrepMinutes != null) {
    return new Date(ticket.prepStartedAt).getTime() + ticket.estimatedPrepMinutes * 60_000;
  }
  return Infinity;
}

function sortTickets(tickets: KitchenTicket[]): KitchenTicket[] {
  return [...tickets].sort((a, b) => {
    const aPending = a.status === 'pending' ? 0 : 1;
    const bPending = b.status === 'pending' ? 0 : 1;
    if (aPending !== bPending) return aPending - bPending;
    return urgencyTarget(a) - urgencyTarget(b);
  });
}

// Forward progression of the public order lifecycle. Terminal statuses share
// the top rank so a poll reporting them always wins.
const STATUS_RANK: Record<string, number> = {
  pending: 0,
  accepted: 1,
  preparing: 2,
  ready_for_pickup: 3,
  rejected: 9,
  cancelled: 9,
  expired: 9,
  completed: 9,
  delivered: 9,
};

function rank(status: string): number {
  return STATUS_RANK[status] ?? 0;
}

function isTerminalStatus(status: string): boolean {
  return rank(status) >= 9;
}

/**
 * Merge a freshly hydrated ticket onto whatever is already in the queue,
 * preserving the locally-confirmed status while an action is in flight or a
 * confirmed optimistic transition is still ahead of the hydrated snapshot.
 */
function mergeHydrated(
  prev: KitchenTicket,
  hydrated: KitchenTicket,
  inFlight: boolean,
  confirmedStatus: string | undefined
): KitchenTicket {
  let status = hydrated.status;
  if (inFlight) {
    status = prev.status;
  } else if (
    confirmedStatus &&
    !isTerminalStatus(hydrated.status) &&
    rank(hydrated.status) < rank(confirmedStatus)
  ) {
    status = confirmedStatus;
  }
  return { ...hydrated, status };
}

/**
 * Reconcile the 30s polling snapshot against local state. Reads in-flight and
 * confirmed maps but never mutates them (the caller prunes confirmations).
 */
function reconcileQueue(
  prev: KitchenTicket[],
  incoming: KitchenTicket[],
  inFlightIds: Set<string>,
  confirmedById: Map<string, string>
): KitchenTicket[] {
  const incomingById = new Map(incoming.map((t) => [t.id, t]));
  const merged: KitchenTicket[] = [];

  for (const t of prev) {
    const inc = incomingById.get(t.id);
    if (!inc) {
      // Not in the latest poll yet — keep just-inserted/in-flight tickets the
      // poll has not caught up to; otherwise it has genuinely left the board.
      if (inFlightIds.has(t.id) || confirmedById.has(t.id)) merged.push(t);
      continue;
    }
    if (inFlightIds.has(t.id)) {
      // Action mid-flight: never let a poll overwrite the optimistic state.
      merged.push(t);
      continue;
    }
    const confirmed = confirmedById.get(t.id);
    if (confirmed && !isTerminalStatus(inc.status) && rank(inc.status) < rank(confirmed)) {
      // Stale poll behind our confirmed transition: keep local hydrated fields
      // but hold the confirmed status.
      merged.push({ ...inc, status: confirmed });
      continue;
    }
    merged.push(inc);
  }

  const existingIds = new Set(prev.map((t) => t.id));
  for (const t of incoming) {
    if (!existingIds.has(t.id)) merged.push(t);
  }
  return sortTickets(merged);
}

/** Build a minimal placeholder ticket from a realtime row (fallback only). */
function thinTicketFromRealtime(order: RealtimeOrder): KitchenTicket {
  return {
    id: order.id,
    orderNumber: order.order_number ?? order.id,
    status: order.status,
    createdAt: order.created_at ?? new Date().toISOString(),
    prepStartedAt: null,
    estimatedReadyAt: null,
    estimatedPrepMinutes: null,
    specialInstructions: null,
    customerName: order.customer
      ? `${order.customer.first_name ?? ''} ${order.customer.last_name ?? ''}`.trim() || null
      : null,
    items: [],
    totalQty: 0,
  };
}

// ---------------------------------------------------------------------------
// Column definitions
// ---------------------------------------------------------------------------

type ColumnKey = 'new' | 'preparing' | 'ready';

const COLUMNS: { key: ColumnKey; label: string; statuses: string[]; accent: string; headerBg: string; countBg: string }[] = [
  {
    key: 'new',
    label: 'New Orders',
    statuses: ['pending'],
    accent: 'border-l-warning',
    headerBg: 'bg-warningSoft',
    countBg: 'bg-warning text-white',
  },
  {
    key: 'preparing',
    label: 'Preparing',
    statuses: ['accepted', 'preparing'],
    accent: 'border-l-info',
    headerBg: 'bg-infoSoft',
    countBg: 'bg-info text-white',
  },
  {
    key: 'ready',
    label: 'Ready',
    statuses: ['ready_for_pickup'],
    accent: 'border-l-success',
    headerBg: 'bg-successSoft',
    countBg: 'bg-success text-white',
  },
];

// ---------------------------------------------------------------------------
// 80mm Thermal Receipt Printing Helper (Native Bluetooth ESC/POS + Print Fallback)
// ---------------------------------------------------------------------------

function buildEscPosPlainText(ticket: KitchenTicket): string {
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const lines: string[] = [
    `ORDER #${ticket.orderNumber || ticket.id.slice(-6).toUpperCase()}`,
    `${timeStr} | KITCHEN TICKET`,
    '--------------------------------',
    `Customer: ${ticket.customerName || 'Diner'}`,
    '--------------------------------',
  ];
  for (const item of ticket.items) {
    lines.push(`${item.quantity}x ${item.name}`);
    if (item.specialInstructions) {
      lines.push(`   NOTE: ${item.specialInstructions}`);
    }
  }
  if (ticket.specialInstructions) {
    lines.push('--------------------------------');
    lines.push(`ORDER NOTE: ${ticket.specialInstructions}`);
  }
  lines.push('--------------------------------');
  lines.push('*** RIDENDINE KITCHEN ***');
  return lines.join('\n');
}

export function printThermalTicket(ticket: KitchenTicket) {
  // Prefer zero-tap Bluetooth 80mm ESC/POS thermal printer when paired on Android tablet
  try {
    const bridge = (
      window as unknown as {
        RideNDineAndroid?: { printEscPosTicket?: (text: string) => boolean };
      }
    )?.RideNDineAndroid;
    if (bridge?.printEscPosTicket && bridge.printEscPosTicket(buildEscPosPlainText(ticket))) {
      return;
    }
  } catch {
    // Fall back to system/browser print
  }

  const printWindow = window.open('', '_blank', 'width=380,height=600');
  if (!printWindow) {
    window.print();
    return;
  }
  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const itemsHtml = ticket.items
    .map(
      (item) => `
      <div style="display:flex; justify-content:space-between; margin:4px 0; font-size:14px; font-weight:bold;">
        <span>${item.quantity}x ${item.name}</span>
      </div>
      ${item.specialInstructions ? `<div style="font-size:12px; margin-left:10px; font-style:italic;">Note: ${item.specialInstructions}</div>` : ''}
    `
    )
    .join('');

  printWindow.document.write(`<!DOCTYPE html>
<html>
  <head>
    <title>Ticket #${ticket.orderNumber || ticket.id.slice(-6).toUpperCase()}</title>
    <style>
      @page { size: 80mm auto; margin: 0; }
      body {
        font-family: monospace, sans-serif;
        width: 72mm;
        margin: 2mm auto;
        color: #000;
        background: #fff;
        padding: 2mm;
      }
      .header { text-align: center; border-bottom: 2px dashed #000; padding-bottom: 6px; margin-bottom: 6px; }
      .title { font-size: 20px; font-weight: 900; }
      .meta { font-size: 11px; margin-top: 2px; }
      .customer { font-size: 15px; font-weight: bold; margin: 6px 0; border-bottom: 1px solid #000; padding-bottom: 4px; }
      .items { margin: 8px 0; border-bottom: 2px dashed #000; padding-bottom: 8px; }
      .instructions { font-size: 12px; font-weight: bold; margin-top: 6px; padding: 4px; border: 1px solid #000; }
      .footer { text-align: center; font-size: 10px; margin-top: 8px; }
    </style>
  </head>
  <body>
    <div class="header">
      <div class="title">ORDER #${ticket.orderNumber || ticket.id.slice(-6).toUpperCase()}</div>
      <div class="meta">${timeStr} | KITCHEN TICKET</div>
    </div>
    <div class="customer">Customer: ${ticket.customerName || 'Diner'}</div>
    <div class="items">
      ${itemsHtml}
    </div>
    ${ticket.specialInstructions ? `<div class="instructions">NOTE: ${ticket.specialInstructions}</div>` : ''}
    <div class="footer">*** RIDENDINE 80MM TICKET ***</div>
  </body>
</html>`);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 250);
}

// ---------------------------------------------------------------------------
// Ticket card
// ---------------------------------------------------------------------------

function formatPlacedTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

const PREP_TIME_PRESETS = [15, 20, 30, 45] as const;

const REJECT_REASONS: Array<{ code: string; label: string }> = [
  { code: 'too_busy', label: 'Kitchen Too Busy' },
  { code: 'out_of_stock', label: 'Item Out of Stock' },
  { code: 'kitchen_closing', label: 'Kitchen Closing Soon' },
  { code: 'other', label: 'Other Reason' },
];

function formatDeliveryStatus(status: string | null | undefined): string {
  switch (status) {
    case 'assigned':
    case 'accepted':
      return 'Driver assigned';
    case 'en_route_to_pickup':
    case 'arriving_pickup':
      return 'Driver heading to kitchen';
    case 'arrived_at_pickup':
      return 'Driver at pickup!';
    case 'picked_up':
    case 'in_transit':
      return 'Picked up by driver';
    default:
      return status ? status.replace(/_/g, ' ') : 'Assigning driver...';
  }
}

export type KitchenTextScale = 'normal' | 'large';

interface TicketCardProps {
  ticket: KitchenTicket;
  accent: string;
  isInFlight: boolean;
  textScale: KitchenTextScale;
  onAction: (
    ticket: KitchenTicket,
    action: string,
    nextStatus: string,
    extra?: Record<string, unknown>
  ) => void;
  onRequestReject: (ticket: KitchenTicket) => void;
  onDelayPrep: (ticket: KitchenTicket, addMinutes: number) => void;
}

function TicketCard({
  ticket,
  accent,
  isInFlight,
  textScale,
  onAction,
  onRequestReject,
  onDelayPrep,
}: TicketCardProps) {
  const nextTransition = (KITCHEN_NEXT_TRANSITION as Record<string, KitchenTransition | undefined>)[ticket.status];
  const isLarge = textScale === 'large';
  const [selectedPrepMin, setSelectedPrepMin] = useState<number | null>(null);
  const activePrepChoice = selectedPrepMin ?? ticket.estimatedPrepMinutes ?? 20;

  return (
    <div
      className={`min-w-0 rounded-xl bg-white shadow-sm border border-border border-l-4 ${accent} flex flex-col ${
        isLarge ? 'gap-3 p-4' : 'gap-2.5 p-3'
      }`}
    >
      {/* Order number + countdown */}
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <div className="min-w-0">
          <span
            className={`block font-extrabold tracking-tight text-text leading-tight tabular-nums break-words ${
              isLarge ? 'text-2xl sm:text-3xl' : 'text-lg sm:text-xl'
            }`}
          >
            #{ticket.orderNumber}
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {ticket.customerName && (
              <p
                className={`truncate font-medium text-textMuted ${
                  isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                }`}
              >
                {ticket.customerName}
              </p>
            )}
            {formatPlacedTime(ticket.createdAt) && (
              <span className="text-xs font-medium text-textSubtle tabular-nums">
                • {formatPlacedTime(ticket.createdAt)}
              </span>
            )}
          </div>
        </div>
        <PrepCountdown
          estimatedReadyAt={ticket.estimatedReadyAt}
          prepStartedAt={ticket.prepStartedAt}
          estimatedPrepMinutes={ticket.estimatedPrepMinutes}
          status={ticket.status}
          large
        />
      </div>

      {/* Items */}
      {ticket.items.length > 0 && (
        <ul className="space-y-1.5 border-t border-divider pt-2">
          {ticket.items.map((item, idx) => (
            <li key={idx} className="min-w-0">
              <div className={`flex items-start gap-2 leading-snug ${isLarge ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'}`}>
                <span
                  className={`inline-flex shrink-0 items-center justify-center rounded-md bg-primarySoft px-1.5 py-0.5 font-extrabold text-primary tabular-nums ${
                    isLarge ? 'min-w-[2.5rem] text-base' : 'min-w-[2rem] text-xs sm:text-sm'
                  }`}
                >
                  {item.quantity}x
                </span>
                <span className="min-w-0 flex-1 font-semibold text-text break-words">{item.name}</span>
              </div>
              {item.specialInstructions && (
                <p
                  className={`mt-1 ml-9 rounded-md bg-warningSoft/80 px-2 py-0.5 font-semibold text-warning break-words ${
                    isLarge ? 'text-base' : 'text-xs sm:text-sm'
                  }`}
                >
                  ({item.specialInstructions})
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Special instructions */}
      {ticket.specialInstructions && (
        <p
          className={`rounded-lg border-2 border-warning/40 bg-warningSoft px-3 py-2 font-semibold text-warning break-words ${
            isLarge ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
          }`}
        >
          Note: {ticket.specialInstructions}
        </p>
      )}

      {/* Driver arrival / pickup status strip for ready & preparing orders */}
      {(ticket.status === 'ready_for_pickup' || ticket.driverName || ticket.deliveryStatus) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs sm:text-sm font-semibold ${
            ticket.deliveryStatus === 'arrived_at_pickup'
              ? 'border-success bg-successSoft text-success'
              : 'border-info/30 bg-infoSoft text-info'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Truck className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">
              {ticket.driverName
                ? `${ticket.driverName} — ${formatDeliveryStatus(ticket.deliveryStatus)}`
                : formatDeliveryStatus(ticket.deliveryStatus)}
            </span>
          </div>
          {ticket.driverPhone && (
            <a
              href={`tel:${ticket.driverPhone}`}
              aria-label={`Call driver ${ticket.driverName ?? ''}`.trim()}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md bg-white px-2.5 py-1 text-xs font-bold text-text shadow-xs hover:bg-surfaceMuted"
            >
              <Phone className="h-3.5 w-3.5 text-primary" />
              <span>Call</span>
            </a>
          )}
        </div>
      )}

      {/* 1-tap Prep Time Picker on pending orders before Accept */}
      {ticket.status === 'pending' && (
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surfaceMuted p-1.5">
          <span className="inline-flex items-center gap-1 px-1 text-xs font-semibold text-textMuted">
            <Clock className="h-3.5 w-3.5" />
            Prep:
          </span>
          {PREP_TIME_PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => setSelectedPrepMin(mins)}
              className={`min-h-[32px] rounded-md px-2 py-0.5 text-xs font-bold tabular-nums transition-colors ${
                activePrepChoice === mins
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-white border border-border text-text hover:border-primary'
              }`}
            >
              {mins}m
            </button>
          ))}
        </div>
      )}

      {/* Actions — 44px+ kitchen touch targets */}
      <div className="flex flex-wrap items-stretch gap-1.5 pt-0.5">
        {nextTransition && (
          <Button
            size="md"
            className={`min-h-[44px] flex-1 font-bold ${isLarge ? 'text-lg' : 'text-sm sm:text-base'}`}
            onClick={() =>
              onAction(
                ticket,
                nextTransition.action,
                nextTransition.nextStatus,
                nextTransition.action === 'accept' && selectedPrepMin != null
                  ? { estimatedPrepMinutes: selectedPrepMin }
                  : undefined
              )
            }
            disabled={isInFlight}
          >
            {isInFlight ? '...' : nextTransition.buttonLabel}
          </Button>
        )}
        {(ticket.status === 'accepted' || ticket.status === 'preparing') && (
          <button
            type="button"
            onClick={() => onDelayPrep(ticket, 10)}
            disabled={isInFlight}
            title="Add 10 minutes to prep time"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-warning/40 bg-warningSoft px-2.5 text-xs sm:text-sm font-extrabold text-warning hover:bg-warning/20 disabled:opacity-50 transition-colors"
          >
            +10m
          </button>
        )}
        <Button
          size="md"
          variant="ghost"
          onClick={() => printThermalTicket(ticket)}
          title="Print 80mm Kitchen Thermal Ticket"
          aria-label="Print 80mm Kitchen Thermal Ticket"
          className="min-h-[44px] min-w-[44px] shrink-0 border border-border px-2.5 text-textMuted hover:bg-surfaceMuted hover:text-text"
        >
          <Printer className="h-4 w-4 sm:h-5 sm:w-5" />
        </Button>
        {ticket.status === 'pending' && (
          <Button
            size="md"
            variant="ghost"
            className="min-h-[44px] shrink-0 border border-danger/30 px-3 text-xs sm:text-sm font-semibold text-danger hover:bg-dangerSoft"
            onClick={() => onRequestReject(ticket)}
            disabled={isInFlight}
          >
            Reject
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// KDS column
// ---------------------------------------------------------------------------

interface KDSColumnProps {
  col: typeof COLUMNS[number];
  tickets: KitchenTicket[];
  inFlightIds: React.RefObject<Set<string>>;
  textScale: KitchenTextScale;
  onAction: (
    ticket: KitchenTicket,
    action: string,
    nextStatus: string,
    extra?: Record<string, unknown>
  ) => void;
  onRequestReject: (ticket: KitchenTicket) => void;
  onDelayPrep: (ticket: KitchenTicket, addMinutes: number) => void;
}

function KDSColumn({
  col,
  tickets,
  inFlightIds,
  textScale,
  fillHeight = false,
  onAction,
  onRequestReject,
  onDelayPrep,
}: KDSColumnProps & { fillHeight?: boolean }) {
  const colTickets = tickets.filter((t) => col.statuses.includes(t.status));

  return (
    <div className={`flex min-w-0 flex-col min-h-0 ${fillHeight ? 'h-full' : ''}`}>
      {/* Column header */}
      <div className={`shrink-0 rounded-t-xl px-3.5 py-2 flex items-center justify-between gap-2 ${col.headerBg}`}>
        <span className="font-bold text-sm sm:text-base text-text">{col.label}</span>
        <span className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded-full px-2 text-xs sm:text-sm font-extrabold tabular-nums ${col.countBg}`}>
          {colTickets.length}
        </span>
      </div>

      {/* Ticket list — scrolls independently in full-screen tablet KDS mode */}
      <div
        className={`flex-1 rounded-b-xl border border-t-0 border-divider bg-surfaceMuted p-2.5 space-y-2.5 ${
          fillHeight ? 'overflow-y-auto' : ''
        }`}
      >
        {colTickets.length === 0 ? (
          <p className="py-10 text-center text-sm font-medium text-textSubtle">No orders</p>
        ) : (
          colTickets.map((ticket) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              accent={col.accent}
              isInFlight={inFlightIds.current?.has(ticket.id) ?? false}
              textScale={textScale}
              onAction={onAction}
              onRequestReject={onRequestReject}
              onDelayPrep={onDelayPrep}
            />
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface KitchenOrderQueueProps {
  tickets: KitchenTicket[];
  storefrontId: string;
  textScale?: KitchenTextScale;
  fullWidth?: boolean;
}

export function KitchenOrderQueue({
  tickets,
  storefrontId,
  textScale = 'normal',
  fullWidth = false,
}: KitchenOrderQueueProps) {
  const [queue, setQueue] = useState<KitchenTicket[]>(() => sortTickets(tickets));
  const [newCount, setNewCount] = useState(0);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [rejectingTicket, setRejectingTicket] = useState<KitchenTicket | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<LiveIndicatorStatus>('connecting');
  const [autoPrint, setAutoPrint] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ridendine_kds_auto_print') === 'true';
    }
    return false;
  });
  const autoPrintRef = useRef(autoPrint);
  autoPrintRef.current = autoPrint;
  const printedIds = useRef<Set<string>>(new Set());
  const inFlightIds = useRef<Set<string>>(new Set());
  const notifiedIds = useRef<Set<string>>(new Set());
  const hydratingIds = useRef<Set<string>>(new Set());
  // id -> status we have locally confirmed via a successful action, so a stale
  // poll cannot revert the optimistic transition before the poll catches up.
  const confirmedById = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    // Drop confirmations the poll has now caught up to (or passed / terminal).
    for (const inc of tickets) {
      const confirmed = confirmedById.current.get(inc.id);
      if (confirmed && (isTerminalStatus(inc.status) || rank(inc.status) >= rank(confirmed))) {
        confirmedById.current.delete(inc.id);
      }
    }
    setQueue((prev) =>
      reconcileQueue(prev, tickets, inFlightIds.current, confirmedById.current)
    );
  }, [tickets]);

  // Fetch the fully hydrated ticket (items, customer, prep times) and upsert it.
  // This is the core Stage 3 fix: realtime never adds a ticket with empty items.
  const hydrateAndUpsert = useCallback(
    async (id: string, fallback?: KitchenTicket) => {
      if (hydratingIds.current.has(id)) return;
      hydratingIds.current.add(id);
      try {
        // Two immediate attempts before falling back — covers a transient blip
        // without depending on timers (keeps the fallback path deterministic).
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await fetch(`/api/kitchen/tickets/${id}`);
            if (res.ok) {
              const json = await res.json();
              const hydrated: KitchenTicket | undefined = json?.data?.ticket;
              if (hydrated) {
                if (autoPrintRef.current && !printedIds.current.has(hydrated.id)) {
                  printedIds.current.add(hydrated.id);
                  printThermalTicket(hydrated);
                }
                setQueue((prev) => {
                  const exists = prev.some((t) => t.id === hydrated.id);
                  const next = exists
                    ? prev.map((t) =>
                        t.id === hydrated.id
                          ? mergeHydrated(
                              t,
                              hydrated,
                              inFlightIds.current.has(t.id),
                              confirmedById.current.get(t.id)
                            )
                          : t
                      )
                    : [hydrated, ...prev];
                  return sortTickets(next);
                });
                return;
              }
            }
          } catch {
            // retry once
          }
        }
        // Hydration failed: surface the order with whatever the realtime row
        // carried so it is at least visible; the 30s poll will hydrate it fully.
        if (fallback) {
          setQueue((prev) =>
            prev.some((t) => t.id === id) ? prev : sortTickets([fallback, ...prev])
          );
        }
      } finally {
        hydratingIds.current.delete(id);
      }
    },
    []
  );

  const handleInsert = useCallback(
    (order: RealtimeOrder) => {
      if (!notifiedIds.current.has(order.id)) {
        notifiedIds.current.add(order.id);
        setAlarmMuted(false);
        playNewOrderChime();
        try {
          const bridge = (
            window as unknown as {
              RideNDineAndroid?: { showNewOrderNotification?: (orderNum: string, summary: string) => void };
            }
          )?.RideNDineAndroid;
          bridge?.showNewOrderNotification?.(
            order.order_number ?? order.id.slice(-6).toUpperCase(),
            'New RideNDine order waiting — tap to accept'
          );
        } catch {
          // ignore native bridge error
        }
        setNewCount((c) => c + 1);
      }
      // Always (re)hydrate — covers both the initial INSERT and any duplicate
      // or follow-up event for the same order.
      void hydrateAndUpsert(order.id, thinTicketFromRealtime(order));
    },
    [hydrateAndUpsert]
  );

  const handleUpdate = useCallback(
    (order: RealtimeOrder) => {
      if (inFlightIds.current.has(order.id)) return;
      void hydrateAndUpsert(order.id);
    },
    [hydrateAndUpsert]
  );

  useStorefrontOrdersRealtime<RealtimeOrder>(storefrontId, {
    onInsert: handleInsert,
    onUpdate: handleUpdate,
    onConnectionChange: setRealtimeStatus,
  });

  const handleAction = useCallback(
    async (
      ticket: KitchenTicket,
      action: string,
      nextStatus: string,
      extra?: Record<string, unknown>
    ) => {
      if (inFlightIds.current.has(ticket.id)) return;
      inFlightIds.current.add(ticket.id);
      setQueue((prev) =>
        sortTickets(
          prev.map((t) =>
            t.id === ticket.id
              ? {
                  ...t,
                  status: nextStatus,
                  ...(typeof extra?.estimatedPrepMinutes === 'number'
                    ? { estimatedPrepMinutes: extra.estimatedPrepMinutes }
                    : {}),
                }
              : t
          )
        )
      );
      try {
        const res = await fetch(`/api/orders/${ticket.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, status: nextStatus, ...(extra ?? {}) }),
        });
        if (!res.ok) {
          setQueue((prev) =>
            sortTickets(prev.map((t) => (t.id === ticket.id ? { ...t, status: ticket.status } : t)))
          );
          try {
            const body = await res.json();
            const msg = body?.error?.message || body?.error?.code || `HTTP ${res.status}`;
            setActionError(`Action failed: ${msg}`);
          } catch {
            setActionError(`Action failed: HTTP ${res.status}`);
          }
        } else {
          // Confirm the transition so a stale poll cannot revert it.
          confirmedById.current.set(ticket.id, nextStatus);
          setActionError(null);
        }
      } catch {
        setQueue((prev) =>
          sortTickets(prev.map((t) => (t.id === ticket.id ? { ...t, status: ticket.status } : t)))
        );
        setActionError('Action failed: network error');
      } finally {
        inFlightIds.current.delete(ticket.id);
        setQueue((prev) => sortTickets([...prev]));
      }
    },
    []
  );

  const handleDelayPrep = useCallback(async (ticket: KitchenTicket, addMinutes: number) => {
    if (inFlightIds.current.has(ticket.id)) return;
    const nextMinutes = (ticket.estimatedPrepMinutes ?? 20) + addMinutes;
    const nextReadyIso = ticket.estimatedReadyAt
      ? new Date(new Date(ticket.estimatedReadyAt).getTime() + addMinutes * 60_000).toISOString()
      : null;

    inFlightIds.current.add(ticket.id);
    setQueue((prev) =>
      sortTickets(
        prev.map((t) =>
          t.id === ticket.id
            ? { ...t, estimatedPrepMinutes: nextMinutes, estimatedReadyAt: nextReadyIso }
            : t
        )
      )
    );
    try {
      const res = await fetch(`/api/orders/${ticket.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_prep_time', estimatedPrepMinutes: nextMinutes }),
      });
      if (!res.ok) {
        setQueue((prev) =>
          sortTickets(prev.map((t) => (t.id === ticket.id ? ticket : t)))
        );
        setActionError(`Failed to add +${addMinutes}m prep time`);
      } else {
        setActionError(null);
      }
    } catch {
      setQueue((prev) =>
        sortTickets(prev.map((t) => (t.id === ticket.id ? ticket : t)))
      );
      setActionError('Network error updating prep time');
    } finally {
      inFlightIds.current.delete(ticket.id);
    }
  }, []);

  const [mobileColumn, setMobileColumn] = useState<'all' | ColumnKey>('all');
  const totalActive = queue.length;
  const pendingCount = queue.filter((t) => t.status === 'pending').length;

  // Repeating loud kitchen alarm every 10s while unaccepted orders wait
  useEffect(() => {
    if (pendingCount === 0 || alarmMuted) return;
    const id = setInterval(() => {
      playNewOrderChime();
    }, 10_000);
    return () => clearInterval(id);
  }, [pendingCount, alarmMuted]);

  return (
    <div className={`flex flex-col ${fullWidth ? 'h-full min-h-0 gap-2' : 'gap-4'}`}>
      {/* Repeating unaccepted order alarm banner */}
      {pendingCount > 0 && (
        <div
          role="alert"
          className={`flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-primary bg-primarySoft shadow-sm ${
            fullWidth ? 'px-3 py-1.5' : 'px-4 py-3'
          }`}
        >
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 sm:h-5 sm:w-5 shrink-0 animate-bounce text-primary" />
            <span className="text-sm sm:text-base font-extrabold text-primary">
              {pendingCount} New Order{pendingCount === 1 ? '' : 's'} Waiting — Tap Accept
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAlarmMuted((m) => !m)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-primary/30 bg-white px-3 py-1 text-xs sm:text-sm font-bold text-primary hover:bg-primarySoft transition-colors"
          >
            {alarmMuted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>{alarmMuted ? 'Unmute Alarm' : 'Mute Alarm'}</span>
          </button>
        </div>
      )}

      {/* Action error banner */}
      {actionError && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg bg-dangerSoft px-4 py-2 text-sm text-danger">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="ml-2 font-bold">x</button>
        </div>
      )}

      {/* Header — compact single-line toolbar in Tablet KDS Mode */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={fullWidth ? 'text-base font-bold text-text' : 'text-xl font-bold text-text'}>
            Live Orders
          </h2>
          {newCount > 0 && (
            <Badge
              tone="danger"
              aria-label={`${newCount} new orders since page load. Click to dismiss.`}
              className="cursor-pointer px-2.5 py-0.5 text-xs font-bold"
              onClick={() => setNewCount(0)}
            >
              {newCount} new
            </Badge>
          )}
          {totalActive > 0 && (
            <span className="rounded-full bg-surfaceMuted px-2.5 py-0.5 text-xs sm:text-sm font-semibold text-textMuted tabular-nums">
              {totalActive} active
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => playNewOrderChime()}
            title="Test order chime sound"
            className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface font-semibold text-textMuted hover:border-primary hover:text-text transition-colors ${
              fullWidth ? 'min-h-[36px] px-2.5 py-1 text-xs' : 'min-h-[44px] px-3 py-2 text-sm'
            }`}
          >
            <Volume2 className="h-4 w-4 text-primary" />
            <span className="hidden sm:inline">Test Sound</span>
          </button>
          <label
            className={`flex items-center gap-1.5 rounded-lg border border-border bg-surface font-medium text-textSubtle hover:border-primary cursor-pointer select-none transition-colors ${
              fullWidth ? 'min-h-[36px] px-2.5 py-1 text-xs' : 'min-h-[44px] px-3 py-2 text-sm'
            }`}
          >
            <input
              type="checkbox"
              checked={autoPrint}
              onChange={(e) => {
                const val = e.target.checked;
                setAutoPrint(val);
                if (typeof window !== 'undefined') {
                  localStorage.setItem('ridendine_kds_auto_print', String(val));
                }
              }}
              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
            />
            <Printer className="h-4 w-4 text-textMuted" />
            <span className="hidden sm:inline">Auto-Print 80mm</span>
            <span className="sm:hidden">Print</span>
          </label>
          <LiveIndicator status={realtimeStatus} />
        </div>
      </div>

      {/* Stage filter tabs — only shown when columns aren't already all side-by-side */}
      <div
        className={`flex shrink-0 items-center gap-1.5 overflow-x-auto pb-0.5 ${
          fullWidth ? 'min-[820px]:hidden' : 'xl:hidden'
        }`}
      >
        <button
          type="button"
          onClick={() => setMobileColumn('all')}
          className={`min-h-[40px] rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
            mobileColumn === 'all'
              ? 'bg-primary text-white shadow-sm'
              : 'bg-surface border border-border text-textMuted hover:text-text'
          }`}
        >
          All ({queue.length})
        </button>
        {COLUMNS.map((col) => {
          const count = queue.filter((t) => col.statuses.includes(t.status)).length;
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileColumn(col.key)}
              className={`min-h-[40px] rounded-full px-3.5 py-1.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                mobileColumn === col.key
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-surface border border-border text-textMuted hover:text-text'
              }`}
            >
              {col.label} ({count})
            </button>
          );
        })}
      </div>

      {/* KDS board — always shows the 3 columns full-height in Tablet Mode */}
      {queue.length === 0 && !fullWidth ? (
        <div className="rounded-xl border border-divider bg-surfaceMuted py-12 text-center sm:py-16">
          <p className="text-lg font-semibold text-textMuted">No active orders right now</p>
          <p className="mt-1.5 text-sm text-textSubtle">New orders will appear here automatically</p>
        </div>
      ) : (
        <div
          className={
            mobileColumn !== 'all'
              ? fullWidth
                ? 'grid min-h-0 flex-1 grid-cols-1 gap-3 min-[820px]:grid-cols-3'
                : 'grid grid-cols-1 gap-4 xl:grid-cols-3'
              : fullWidth
                ? 'grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 min-[820px]:grid-cols-3 lg:grid-cols-3'
                : 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'
          }
        >
          {COLUMNS.map((col) => {
            const isVisibleOnMobile = mobileColumn === 'all' || mobileColumn === col.key;
            const visibilityClass = isVisibleOnMobile
              ? `block min-w-0 ${fullWidth ? 'min-h-0 h-full' : ''}`
              : fullWidth
                ? 'hidden min-w-0 min-h-0 h-full min-[820px]:block'
                : 'hidden min-w-0 xl:block';
            return (
              <div key={col.key} className={visibilityClass}>
                <KDSColumn
                  col={col}
                  tickets={queue}
                  inFlightIds={inFlightIds}
                  textScale={textScale}
                  fillHeight={fullWidth}
                  onAction={handleAction}
                  onRequestReject={setRejectingTicket}
                  onDelayPrep={handleDelayPrep}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Confirmation Modal — prevents accidental cancellations on kitchen tablets */}
      {rejectingTicket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Reject order #${rejectingTicket.orderNumber}`}
          className="fixed inset-0 z-modal flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-divider bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-extrabold text-text">
                  Reject Order #{rejectingTicket.orderNumber}?
                </h3>
                <p className="mt-0.5 text-sm text-textMuted">
                  Choose a reason to notify the customer and refund automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectingTicket(null)}
                aria-label="Cancel reject"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-textMuted hover:bg-surfaceMuted hover:text-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {REJECT_REASONS.map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => {
                    const target = rejectingTicket;
                    setRejectingTicket(null);
                    void handleAction(
                      target,
                      KITCHEN_REJECT_TRANSITION.action,
                      KITCHEN_REJECT_TRANSITION.nextStatus,
                      { reason: r.code }
                    );
                  }}
                  className="min-h-[48px] rounded-xl border-2 border-danger/30 bg-dangerSoft px-3 py-2.5 text-sm font-bold text-danger hover:bg-danger hover:text-white transition-colors"
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setRejectingTicket(null)}
              className="mt-3 min-h-[44px] w-full rounded-xl border border-border bg-surfaceMuted px-4 py-2 text-sm font-bold text-text hover:bg-surface"
            >
              Keep Order
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
