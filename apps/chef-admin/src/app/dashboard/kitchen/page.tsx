'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Check,
  Maximize2,
  Minimize2,
  Type,
  Sun,
  Flame,
  ClipboardList,
  Layers,
  SlidersHorizontal,
  UtensilsCrossed,
  History,
  BatteryCharging,
  Battery,
  Wifi,
  WifiOff,
  Clock,
  Printer,
  Search,
} from 'lucide-react';
import {
  KitchenOrderQueue,
  printThermalTicket,
  type KitchenTextScale,
} from '@/components/kitchen/kitchen-order-queue';
import { KitchenCommandHeader } from '@/components/kitchen/kitchen-command-header';
import { ServiceControls } from '@/components/kitchen/service-controls';
import { ChefAppQrModal } from '@/components/chef-app-qr-modal';
import type { KitchenTicket, ServiceMetrics } from '@/lib/kitchen';

// ============================================================
// Types matching /api/kitchen/overview response
// ============================================================

type LoadLevel = 'idle' | 'steady' | 'busy' | 'slammed';

interface KitchenLoad {
  activeCount: number;
  outstandingPrepMinutes: number;
  capacity: number;
  level: LoadLevel;
}

interface PrepPlanItem {
  id: string;
  name: string;
  suggestedQty: number;
  soldToday: number;
  dailyLimit: number | null;
  prepTimeMinutes: number | null;
  basis: 'same-weekday' | 'trailing' | 'limit';
  available: boolean;
}

interface PrepBoardOrder {
  shortId: string;
  qty: number;
  specialInstructions: string | null;
}

interface PrepBoardItem {
  menuItemId: string;
  name: string;
  totalQty: number;
  orderCount: number;
  orders: PrepBoardOrder[];
}

interface StockMenuItem {
  id: string;
  name: string;
  daily_limit: number | null;
  daily_sold: number | null;
  prep_time_minutes: number | null;
  is_available: boolean;
  is_sold_out: boolean;
}

interface HistoryOrder {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  createdAt: string;
  completedAt: string | null;
  specialInstructions: string | null;
  items: {
    name: string;
    quantity: number;
    specialInstructions: string | null;
  }[];
}

interface OverviewPayload {
  load: KitchenLoad;
  metrics: ServiceMetrics;
  prepPlan: PrepPlanItem[];
  prepBoard: PrepBoardItem[];
  stockItems?: StockMenuItem[];
  recentHistory?: HistoryOrder[];
  service: { isPaused: boolean; isActive: boolean };
  tickets: KitchenTicket[];
  storefrontId: string;
}

const BASIS_LABEL: Record<PrepPlanItem['basis'], string> = {
  'same-weekday': 'same-weekday avg',
  'trailing':     'recent avg',
  'limit':        'daily limit',
};

// ============================================================
// Sub-components
// ============================================================

function PauseButton({
  isPaused,
  loading,
  onClick,
}: {
  isPaused: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-bold transition-colors disabled:opacity-50 ${
        isPaused
          ? 'bg-success text-white hover:bg-success/90'
          : 'bg-danger text-white hover:bg-danger/90'
      }`}
    >
      {loading ? 'Updating...' : isPaused ? 'Resume orders' : 'Pause orders'}
    </button>
  );
}

function PrepPlanRow({
  item,
  isPrepped,
  onToggle,
}: {
  item: PrepPlanItem;
  isPrepped: boolean;
  onToggle: () => void;
}) {
  return (
    <tr
      className={`border-b border-divider transition-opacity ${
        !item.available ? 'opacity-40' : ''
      } ${isPrepped ? 'opacity-60' : ''}`}
    >
      <td className="py-3 pr-3">
        <button
          type="button"
          onClick={onToggle}
          disabled={!item.available}
          aria-label={isPrepped ? `Mark ${item.name} not prepped` : `Mark ${item.name} prepped`}
          className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border-2 transition-colors ${
            isPrepped
              ? 'border-success bg-success text-white'
              : 'border-borderStrong bg-white hover:border-primary'
          }`}
        >
          {isPrepped && <Check className="h-5 w-5" />}
        </button>
      </td>
      <td className="py-3 pr-3">
        <span className={`text-base font-semibold ${isPrepped ? 'line-through text-textMuted' : 'text-text'}`}>
          {item.name}
        </span>
        {!item.available && (
          <span className="ml-2 rounded-full bg-dangerSoft px-2 py-0.5 text-xs font-bold text-danger">
            Unavailable
          </span>
        )}
      </td>
      <td className="py-2.5 pr-3 text-right tabular-nums whitespace-nowrap">
        <div className="inline-flex flex-col items-end leading-tight">
          <span className={`text-base font-extrabold ${item.suggestedQty === 0 ? 'text-textMuted' : 'text-text'}`}>
            {item.suggestedQty}
          </span>
          {item.available && (
            <span className="text-[11px] font-medium text-textSubtle">
              {item.basis === 'same-weekday' ? 'weekday avg' : BASIS_LABEL[item.basis]}
            </span>
          )}
        </div>
      </td>
      <td className="py-2.5 pr-3 text-right text-base font-medium tabular-nums text-textMuted whitespace-nowrap">{item.soldToday}</td>
      <td className="hidden py-2.5 pr-3 text-right text-base tabular-nums text-textMuted whitespace-nowrap md:table-cell">{item.dailyLimit ?? '-'}</td>
      <td className="hidden py-2.5 text-right text-base tabular-nums text-textMuted whitespace-nowrap md:table-cell">
        {item.prepTimeMinutes != null ? `${item.prepTimeMinutes}m` : '-'}
      </td>
    </tr>
  );
}

function PrepBoardCard({ item }: { item: PrepBoardItem }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-divider bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-primarySoft text-xl font-extrabold tabular-nums text-primary">
            {item.totalQty}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-text sm:text-lg">{item.name}</p>
            <p className="text-sm text-textMuted">across {item.orderCount} order{item.orderCount === 1 ? '' : 's'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse order details' : 'Expand order details'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-textMuted hover:bg-surfaceMuted hover:text-text transition-colors"
        >
          {expanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-divider pt-3">
          {item.orders.map((order) => (
            <div key={order.shortId} className="flex items-start justify-between gap-2 rounded-lg bg-surfaceMuted px-3.5 py-2.5">
              <span className="text-sm font-mono font-semibold text-textMuted">#{order.shortId}</span>
              <div className="text-right">
                <span className="text-sm font-bold text-text">x{order.qty}</span>
                {order.specialInstructions && (
                  <p className="mt-0.5 text-xs font-medium text-warning">{order.specialInstructions}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// Main page
// ============================================================

interface TabletDeviceStatus {
  batteryPct?: number;
  isCharging?: boolean;
  isOnline?: boolean;
  appVersion?: string;
}

function todayPrepKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `ridendine_prep_plan_${y}-${m}-${d}`;
}

export default function KitchenPage() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [prepped, setPrepped] = useState<Set<string>>(new Set());
  const [tabletMode, setTabletMode] = useState(false);
  const [tabletTab, setTabletTab] = useState<'orders' | 'board' | 'prep' | 'stock' | 'controls' | 'history'>('orders');
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [textScale, setTextScale] = useState<KitchenTextScale>('normal');
  const [clockStr, setClockStr] = useState('');
  const [deviceStatus, setDeviceStatus] = useState<TabletDeviceStatus>({ isOnline: true });
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | '86' | 'in_stock'>('all');
  const [togglingStockId, setTogglingStockId] = useState<string | null>(null);
  const [printerStatus, setPrinterStatus] = useState<string | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedScale = localStorage.getItem('ridendine_kds_text_scale');
    if (savedScale === 'large' || savedScale === 'normal') {
      setTextScale(savedScale);
    }
    // Restore today's persisted Prep Plan checkoffs
    try {
      const savedPrep = localStorage.getItem(todayPrepKey());
      if (savedPrep) {
        const parsed = JSON.parse(savedPrep);
        if (Array.isArray(parsed)) {
          setPrepped(new Set(parsed.filter((v): v is string => typeof v === 'string')));
        }
      }
    } catch {
      // ignore invalid storage
    }

    const params = new URLSearchParams(window.location.search);
    const hasNativeApp = Boolean(
      (window as unknown as { RideNDineAndroid?: unknown }).RideNDineAndroid
    );
    if (hasNativeApp || params.get('tablet') === '1' || params.get('kiosk') === '1') {
      setTabletMode(true);
    }
  }, []);

  // Live clock + Android tablet battery / Wi-Fi telemetry
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateClock = () => {
      setClockStr(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    };
    const pollDevice = () => {
      try {
        const bridge = (
          window as unknown as {
            RideNDineAndroid?: {
              getDeviceStatus?: () => string;
              getPrinterStatus?: () => string;
            };
          }
        ).RideNDineAndroid;
        if (bridge?.getPrinterStatus) {
          setPrinterStatus(bridge.getPrinterStatus());
        }
        if (bridge?.getDeviceStatus) {
          const parsed = JSON.parse(bridge.getDeviceStatus()) as TabletDeviceStatus;
          setDeviceStatus(parsed);
          return;
        }
      } catch {
        // fallback to browser online flag
      }
      setDeviceStatus((prev) => ({ ...prev, isOnline: navigator.onLine }));
    };

    updateClock();
    pollDevice();
    const clockTimer = setInterval(updateClock, 15_000);
    const deviceTimer = setInterval(pollDevice, 30_000);
    const onOnline = () => setDeviceStatus((prev) => ({ ...prev, isOnline: true }));
    const onOffline = () => setDeviceStatus((prev) => ({ ...prev, isOnline: false }));
    const onNativeDevice = (e: Event) => {
      const detail = (e as CustomEvent<TabletDeviceStatus>).detail;
      if (detail) setDeviceStatus(detail);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('ridendine:device', onNativeDevice);

    return () => {
      clearInterval(clockTimer);
      clearInterval(deviceTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('ridendine:device', onNativeDevice);
    };
  }, []);

  // Keep kitchen tablet screen awake while Tablet Mode is active (Wake Lock API)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !tabletMode) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };

    const requestLock = async () => {
      if (!nav.wakeLock) return;
      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release();
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
      } catch {
        setWakeLockActive(false);
      }
    };

    void requestLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [tabletMode]);

  const toggleTextScale = () => {
    setTextScale((prev) => {
      const next: KitchenTextScale = prev === 'large' ? 'normal' : 'large';
      if (typeof window !== 'undefined') {
        localStorage.setItem('ridendine_kds_text_scale', next);
      }
      return next;
    });
  };

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/kitchen/overview');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setData(json.data);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    // Poll every 10s for responsive kitchen updates + immediate fetch on window focus/tap
    const interval = setInterval(fetchData, 10_000);
    const onFocus = () => { void fetchData(); };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchData]);

  const togglePause = async () => {
    if (!data || pausing) return;
    const willPause = !data.service.isPaused;
    setPausing(true);
    setData((d) => d ? { ...d, service: { ...d.service, isPaused: willPause } } : d);
    try {
      await fetch('/api/kitchen/pause', { method: willPause ? 'POST' : 'DELETE' });
      await fetchData();
    } catch {
      setData((d) => d ? { ...d, service: { ...d.service, isPaused: !willPause } } : d);
    } finally {
      setPausing(false);
    }
  };

  const togglePrepped = (itemId: string) => {
    setPrepped((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(todayPrepKey(), JSON.stringify(Array.from(next)));
        } catch {
          // ignore quota error
        }
      }
      return next;
    });
  };

  const toggleItemSoldOut = async (item: StockMenuItem) => {
    if (togglingStockId) return;
    const nextSoldOut = !item.is_sold_out;
    setTogglingStockId(item.id);
    setData((prev) =>
      prev
        ? {
            ...prev,
            stockItems: (prev.stockItems ?? []).map((m) =>
              m.id === item.id ? { ...m, is_sold_out: nextSoldOut } : m
            ),
          }
        : prev
    );
    try {
      const res = await fetch(`/api/menu/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_sold_out: nextSoldOut }),
      });
      if (!res.ok) {
        await fetchData();
      } else {
        await fetchData();
      }
    } catch {
      await fetchData();
    } finally {
      setTogglingStockId(null);
    }
  };

  if (loading && !data) return <PageSkeleton />;

  if (!data) {
    return (
      <div className="flex h-96 items-center justify-center">
        <p className="text-textMuted">Unable to load kitchen data. Please try again.</p>
      </div>
    );
  }

  const {
    load,
    metrics,
    prepPlan,
    prepBoard,
    stockItems = [],
    recentHistory = [],
    service,
    tickets,
    storefrontId,
  } = data;
  const isSlammed = load.level === 'slammed';
  const isLowBattery =
    typeof deviceStatus.batteryPct === 'number' &&
    deviceStatus.batteryPct >= 0 &&
    deviceStatus.batteryPct <= 20 &&
    !deviceStatus.isCharging;
  const filteredStockItems = [...stockItems]
    .sort((a, b) => {
      // Pin 86'd / sold-out items to the top so kitchen staff see them immediately
      const a86 = a.is_sold_out || !a.is_available ? 0 : 1;
      const b86 = b.is_sold_out || !b.is_available ? 0 : 1;
      if (a86 !== b86) return a86 - b86;
      return a.name.localeCompare(b.name);
    })
    .filter((item) => {
      const is86 = item.is_sold_out || !item.is_available;
      if (stockFilter === '86' && !is86) return false;
      if (stockFilter === 'in_stock' && is86) return false;
      if (stockSearch.trim()) {
        return item.name.toLowerCase().includes(stockSearch.trim().toLowerCase());
      }
      return true;
    });
  const soldOutCount = stockItems.filter((i) => i.is_sold_out || !i.is_available).length;
  const availablePrepCount = prepPlan.filter((i) => i.available).length;
  const completedPrepCount = prepPlan.filter((i) => i.available && prepped.has(i.id)).length;

  const alertsBlock = (
    <>
      {/* Low-battery warning for kitchen tablet */}
      {isLowBattery && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border-2 border-danger bg-dangerSoft px-4 py-3 text-danger"
        >
          <Battery className="h-5 w-5 flex-shrink-0" />
          <p className="text-sm sm:text-base font-extrabold">
            Kitchen Tablet Battery Low ({deviceStatus.batteryPct}%) — Plug in charger now!
          </p>
        </div>
      )}

      {/* Stale-data warning (re-fetch failed but prior data still shown) */}
      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-warningSoft px-4 py-3 text-sm sm:text-base font-medium text-warning">
          <AlertTriangle className="h-5 w-5 flex-shrink-0" />
          <span>Refresh failed - showing last known data.</span>
        </div>
      )}

      {/* Paused banner */}
      {service.isPaused && (
        <div className="flex items-start gap-3 rounded-xl border border-danger/30 bg-dangerSoft px-5 py-4 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            <p className="text-base font-bold">New orders are paused</p>
            <p className="text-sm opacity-90">Customers cannot check out until you resume.</p>
          </div>
        </div>
      )}

      {/* Slammed nudge */}
      {isSlammed && !service.isPaused && (
        <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warningSoft px-5 py-4 text-warning">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <p className="text-sm sm:text-base font-semibold">
            Kitchen is at capacity. Consider pausing new orders until you catch up.
          </p>
        </div>
      )}
    </>
  );

  // Fullscreen Tablet KDS Mode — dedicated kitchen tablet app experience with built-in tab navigation
  if (tabletMode) {
    return (
      <div className="fixed inset-0 z-modal flex flex-col overflow-hidden bg-background">
        {/* Compact single-row KDS Tablet Top Bar — fits 7-inch (1024x600) landscape cleanly */}
        <div className="shrink-0 border-b border-divider bg-surface px-2.5 py-1.5 shadow-sm sm:px-3.5">
          <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-1.5 overflow-x-auto">
            <div className="flex shrink-0 items-center gap-1.5">
              <h1 className="whitespace-nowrap font-display text-sm font-extrabold text-text sm:text-base">
                Kitchen
              </h1>
              <span className="whitespace-nowrap rounded-full bg-warningSoft px-2 py-0.5 text-xs font-bold text-warning tabular-nums">
                New: {metrics.newWaiting}
              </span>
              <span className="whitespace-nowrap rounded-full bg-infoSoft px-2 py-0.5 text-xs font-bold text-info tabular-nums">
                Prep: {metrics.inPrep}
              </span>
              <span className="whitespace-nowrap rounded-full bg-successSoft px-2 py-0.5 text-xs font-bold text-success tabular-nums">
                Ready: {metrics.ready}
              </span>
              {metrics.late > 0 && (
                <span className="whitespace-nowrap rounded-full bg-dangerSoft px-2 py-0.5 text-xs font-bold text-danger tabular-nums">
                  Late: {metrics.late}
                </span>
              )}
              {wakeLockActive && (
                <span className="hidden items-center gap-1 rounded-full bg-surfaceMuted px-2 py-0.5 text-xs font-medium text-textMuted xl:inline-flex">
                  <Sun className="h-3.5 w-3.5 text-warning" />
                  Awake
                </span>
              )}
              <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-divider bg-surfaceMuted px-2 py-0.5 text-xs font-semibold text-textMuted tabular-nums">
                {deviceStatus.isOnline === false ? (
                  <WifiOff className="h-3.5 w-3.5 text-danger" />
                ) : (
                  <Wifi className="h-3.5 w-3.5 text-success" />
                )}
                {typeof deviceStatus.batteryPct === 'number' && deviceStatus.batteryPct >= 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    {deviceStatus.isCharging ? (
                      <BatteryCharging className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Battery
                        className={`h-3.5 w-3.5 ${
                          deviceStatus.batteryPct <= 20 ? 'text-danger' : 'text-textMuted'
                        }`}
                      />
                    )}
                    <span>{deviceStatus.batteryPct}%</span>
                  </span>
                )}
                {clockStr && (
                  <span className="inline-flex items-center gap-0.5">
                    <Clock className="h-3 w-3" />
                    <span>{clockStr}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={toggleTextScale}
                aria-pressed={textScale === 'large'}
                title={textScale === 'large' ? 'Large Text: ON' : 'Toggle Large Text'}
                className={`inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                  textScale === 'large'
                    ? 'border-primary bg-primarySoft text-primary'
                    : 'border-border bg-surface text-text hover:bg-surfaceMuted'
                }`}
              >
                <Type className="h-4 w-4" />
                <span>{textScale === 'large' ? 'A+ ON' : 'A+'}</span>
              </button>
              <button
                type="button"
                onClick={togglePause}
                disabled={pausing}
                className={`min-h-[38px] whitespace-nowrap rounded-lg px-3 py-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                  service.isPaused
                    ? 'bg-success text-white hover:bg-success/90'
                    : 'bg-danger text-white hover:bg-danger/90'
                }`}
              >
                {pausing ? '...' : service.isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={fetchData}
                aria-label="Refresh kitchen data"
                title="Refresh kitchen data"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text hover:bg-surfaceMuted transition-colors"
              >
                <RefreshCw className="h-4 w-4" />
                <span className="hidden xl:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setTabletMode(false)}
                className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg border border-borderStrong bg-surfaceMuted px-2.5 py-1 text-xs font-bold text-text hover:bg-surface transition-colors"
              >
                <Minimize2 className="h-4 w-4" />
                <span className="hidden lg:inline">Dashboard</span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Content Area — Live Orders gets full-height independent-scrolling columns */}
        <div
          className={`flex-1 min-h-0 ${
            tabletTab === 'orders' ? 'flex flex-col overflow-hidden p-2 sm:p-3' : 'overflow-y-auto p-2.5 sm:p-3.5'
          }`}
        >
          <div
            className={`mx-auto flex w-full max-w-[1600px] flex-col gap-2 ${
              tabletTab === 'orders' ? 'h-full min-h-0 flex-1' : 'gap-3'
            }`}
          >
            {alertsBlock}

            {tabletTab === 'orders' && (
              <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-divider bg-white p-2.5 shadow-sm">
                <KitchenOrderQueue
                  tickets={tickets ?? []}
                  storefrontId={storefrontId ?? ''}
                  textScale={textScale}
                  fullWidth
                />
              </div>
            )}

            {tabletTab === 'board' && (
              <div className="rounded-xl border border-divider bg-white p-3.5 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-text">Live Prep Board</h2>
                    <p className="text-xs sm:text-sm text-textMuted">All active orders aggregated by dish.</p>
                  </div>
                </div>
                {prepBoard.length === 0 ? (
                  <p className="py-10 text-center text-base text-textMuted">
                    {load.activeCount === 0 ? 'No active orders right now.' : 'Nothing to prep.'}
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {prepBoard.map((item) => (
                      <PrepBoardCard key={item.menuItemId} item={item} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {tabletTab === 'prep' && (
              <div className="rounded-xl border border-divider bg-white p-3.5 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-text">Today&apos;s Prep Plan</h2>
                    <p className="text-xs sm:text-sm text-textMuted">
                      {completedPrepCount} of {availablePrepCount} items prepped today.
                    </p>
                  </div>
                  {completedPrepCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrepped(new Set());
                        if (typeof window !== 'undefined') {
                          localStorage.removeItem(todayPrepKey());
                        }
                      }}
                      className="min-h-[38px] rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-textMuted hover:bg-surfaceMuted hover:text-text"
                    >
                      Reset Checkoffs
                    </button>
                  )}
                </div>
                {prepPlan.length === 0 ? (
                  <p className="py-10 text-center text-base text-textMuted">No menu items found.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-divider text-left text-xs font-semibold uppercase tracking-wide text-textSubtle whitespace-nowrap">
                          <th className="pb-2.5 pr-3 w-12" />
                          <th className="pb-2.5 pr-3">Item</th>
                          <th className="pb-2.5 pr-3 text-right">Prep Qty</th>
                          <th className="pb-2.5 pr-3 text-right">Sold</th>
                          <th className="hidden pb-2.5 pr-3 text-right md:table-cell">Limit</th>
                          <th className="hidden pb-2.5 text-right md:table-cell">Prep Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {prepPlan.map((item) => (
                          <PrepPlanRow
                            key={item.id}
                            item={item}
                            isPrepped={prepped.has(item.id)}
                            onToggle={() => togglePrepped(item.id)}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {tabletTab === 'stock' && (
              <div className="rounded-xl border border-divider bg-white p-3.5 shadow-sm">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-bold text-text">Quick 86 / Stock</h2>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setStockFilter('all')}
                        className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                          stockFilter === 'all'
                            ? 'bg-primary text-white'
                            : 'bg-surfaceMuted text-textMuted hover:text-text'
                        }`}
                      >
                        All ({stockItems.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockFilter('86')}
                        className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                          stockFilter === '86'
                            ? 'bg-danger text-white'
                            : 'bg-dangerSoft text-danger hover:bg-danger/20'
                        }`}
                      >
                        86&apos;d ({soldOutCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockFilter('in_stock')}
                        className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                          stockFilter === 'in_stock'
                            ? 'bg-success text-white'
                            : 'bg-successSoft text-success hover:bg-success/20'
                        }`}
                      >
                        In Stock ({stockItems.length - soldOutCount})
                      </button>
                    </div>
                  </div>
                  <Link
                    href="/dashboard/menu"
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-border px-3 py-1 text-xs font-bold text-text hover:bg-surfaceMuted"
                  >
                    Full Menu Editor →
                  </Link>
                </div>

                <div className="relative mb-2.5">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-textMuted" />
                  <input
                    type="search"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder="Search dish to 86..."
                    className="min-h-[40px] w-full rounded-xl border border-borderStrong bg-surface pl-10 pr-4 text-sm sm:text-base text-text focus-visible:outline-none focus-visible:shadow-focus"
                  />
                </div>

                {filteredStockItems.length === 0 ? (
                  <p className="py-10 text-center text-base text-textMuted">No menu items match.</p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {filteredStockItems.map((item) => {
                      const is86 = item.is_sold_out || !item.is_available;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                            is86
                              ? 'border-danger/40 bg-dangerSoft/60'
                              : 'border-divider bg-white'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className={`line-clamp-2 text-sm sm:text-base font-bold leading-snug ${is86 ? 'line-through text-textMuted' : 'text-text'}`}>
                              {item.name}
                            </p>
                            <p className="mt-0.5 text-xs text-textMuted tabular-nums">
                              Sold today: {item.daily_sold ?? 0}
                              {item.daily_limit != null ? ` / ${item.daily_limit}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={togglingStockId === item.id}
                            onClick={() => void toggleItemSoldOut(item)}
                            className={`min-h-[44px] min-w-[96px] shrink-0 rounded-xl px-3 py-2 text-xs sm:text-sm font-extrabold transition-colors disabled:opacity-50 ${
                              is86
                                ? 'bg-danger text-white hover:bg-danger/90'
                                : 'bg-success text-white hover:bg-success/90'
                            }`}
                          >
                            {togglingStockId === item.id ? '...' : is86 ? "86'D" : 'IN STOCK'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {tabletTab === 'history' && (
              <div className="rounded-xl border border-divider bg-white p-3.5 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-text">Recent Order History</h2>
                    <p className="text-xs sm:text-sm text-textMuted">
                      Completed &amp; closed orders from the last 48 hours. Tap Reprint for a kitchen ticket.
                    </p>
                  </div>
                  <Link
                    href="/dashboard/orders"
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-border px-3 py-1.5 text-xs font-bold text-text hover:bg-surfaceMuted"
                  >
                    Full Order Ledger →
                  </Link>
                </div>

                {recentHistory.length === 0 ? (
                  <p className="py-10 text-center text-base text-textMuted">No closed orders yet today.</p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {recentHistory.map((ord) => {
                      const isBad = ord.status === 'cancelled' || ord.status === 'rejected';
                      return (
                        <div
                          key={ord.id}
                          className="flex flex-col justify-between gap-2.5 rounded-xl border border-divider bg-surface p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-base font-extrabold tabular-nums text-text">
                                #{ord.orderNumber}
                              </span>
                              <p className="text-xs text-textMuted">
                                {ord.createdAt
                                  ? new Date(ord.createdAt).toLocaleString([], {
                                      month: 'short',
                                      day: 'numeric',
                                      hour: 'numeric',
                                      minute: '2-digit',
                                    })
                                  : ''}
                              </p>
                            </div>
                            <div className="text-right">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${
                                  isBad
                                    ? 'bg-dangerSoft text-danger'
                                    : 'bg-successSoft text-success'
                                }`}
                              >
                                {ord.status.replace(/_/g, ' ')}
                              </span>
                              <p className="mt-1 text-sm font-extrabold tabular-nums text-text">
                                ${ord.total.toFixed(2)}
                              </p>
                            </div>
                          </div>

                          {ord.items.length > 0 && (
                            <ul className="space-y-0.5 border-t border-divider pt-2 text-xs sm:text-sm text-text">
                              {ord.items.map((it, idx) => (
                                <li key={idx}>
                                  <span className="font-bold text-primary tabular-nums">{it.quantity}x</span>{' '}
                                  {it.name}
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                printThermalTicket({
                                  id: ord.id,
                                  orderNumber: ord.orderNumber,
                                  status: ord.status,
                                  createdAt: ord.createdAt,
                                  prepStartedAt: null,
                                  estimatedReadyAt: null,
                                  estimatedPrepMinutes: null,
                                  specialInstructions: ord.specialInstructions,
                                  customerName: null,
                                  items: ord.items,
                                  totalQty: ord.items.reduce((s, i) => s + i.quantity, 0),
                                })
                              }
                              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs sm:text-sm font-bold text-text hover:bg-surfaceMuted"
                            >
                              <Printer className="h-4 w-4 text-primary" />
                              <span>Reprint Ticket</span>
                            </button>
                            <Link
                              href={`/dashboard/orders/${ord.id}`}
                              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-border bg-white px-3 py-1.5 text-xs sm:text-sm font-semibold text-textMuted hover:bg-surfaceMuted hover:text-text"
                            >
                              Details
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {tabletTab === 'controls' && (
              <div className="space-y-3">
                <ServiceControls />
                {printerStatus !== null && (
                  <div className="rounded-xl border border-divider bg-white p-3.5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Printer className="h-5 w-5 text-primary" />
                        <div>
                          <h2 className="text-sm sm:text-base font-bold text-text">Bluetooth 80mm Thermal Printer</h2>
                          <p className="text-xs sm:text-sm text-textMuted">{printerStatus}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const bridge = (
                              window as unknown as {
                                RideNDineAndroid?: { selectBluetoothPrinter?: () => void };
                              }
                            ).RideNDineAndroid;
                            bridge?.selectBluetoothPrinter?.();
                          }}
                          className="min-h-[40px] rounded-lg bg-primary px-3.5 py-1.5 text-xs sm:text-sm font-bold text-white hover:bg-primaryHover"
                        >
                          Select Printer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const bridge = (
                              window as unknown as {
                                RideNDineAndroid?: { testPrintEscPos?: () => void };
                              }
                            ).RideNDineAndroid;
                            bridge?.testPrintEscPos?.();
                          }}
                          className="min-h-[40px] rounded-lg border border-border px-3.5 py-1.5 text-xs sm:text-sm font-bold text-text hover:bg-surfaceMuted"
                        >
                          Test Print
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                <KitchenCommandHeader metrics={metrics} load={load} />
              </div>
            )}
          </div>
        </div>

        {/* Native-Style Kitchen Tablet Bottom Tab Bar */}
        <nav
          aria-label="Kitchen tablet navigation"
          className="shrink-0 border-t border-divider bg-surface px-2 py-1.5 shadow-[0_-2px_10px_rgba(0,0,0,0.06)]"
        >
          <div className="mx-auto grid max-w-[1600px] grid-cols-6 gap-1.5">
            <button
              type="button"
              onClick={() => setTabletTab('orders')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'orders'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <Flame className="h-4 w-4 shrink-0" />
              <span className="truncate">Live ({tickets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletTab('board')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'board'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <Layers className="h-4 w-4 shrink-0" />
              <span className="truncate">Prep Board</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletTab('prep')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'prep'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <ClipboardList className="h-4 w-4 shrink-0" />
              <span className="truncate">Prep Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletTab('stock')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'stock'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <UtensilsCrossed className="h-4 w-4 shrink-0" />
              <span className="truncate">86{soldOutCount > 0 ? ` (${soldOutCount})` : ' / Stock'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletTab('controls')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'controls'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" />
              <span className="truncate">Service</span>
            </button>
            <button
              type="button"
              onClick={() => setTabletTab('history')}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:text-sm ${
                tabletTab === 'history'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-textMuted hover:bg-surfaceMuted hover:text-text'
              }`}
            >
              <History className="h-4 w-4 shrink-0" />
              <span className="truncate">History</span>
            </button>
          </div>
        </nav>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {alertsBlock}

      {/* Page header — compact & touch-friendly for kitchen tablets */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text sm:text-3xl">Kitchen Command</h1>
          <p className="mt-1 text-sm text-textMuted">
            Live order queue, prep plan, and service controls for today&apos;s service.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTabletMode(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-primaryHover transition-colors"
          >
            <Maximize2 className="h-4 w-4" />
            <span>Tablet Display Mode</span>
          </button>
          <button
            type="button"
            onClick={toggleTextScale}
            aria-pressed={textScale === 'large'}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors ${
              textScale === 'large'
                ? 'border-primary bg-primarySoft text-primary'
                : 'border-border bg-surface text-text hover:bg-surfaceMuted'
            }`}
          >
            <Type className="h-4 w-4" />
            <span>{textScale === 'large' ? 'Large Text: ON' : 'Large Text'}</span>
          </button>
          <PauseButton
            isPaused={service.isPaused}
            loading={pausing}
            onClick={togglePause}
          />
          <button
            type="button"
            onClick={fetchData}
            aria-label="Refresh kitchen data"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-textMuted transition-colors hover:bg-surfaceMuted hover:text-text"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Refresh</span>
          </button>
          <ChefAppQrModal buttonText="Mount Tablet (QR)" />
        </div>
      </div>

      {/* Live Order Queue — front and center above the fold on tablets */}
      <div className="rounded-2xl border border-divider bg-white p-4 sm:p-5 shadow-sm">
        <KitchenOrderQueue
          tickets={tickets ?? []}
          storefrontId={storefrontId ?? ''}
          textScale={textScale}
        />
      </div>

      {/* Command metrics header (real data only) */}
      <KitchenCommandHeader metrics={metrics} load={load} />

      {/* Service state + close-of-day */}
      <ServiceControls />

      {/* Live Prep Board */}
      <div className="rounded-2xl border border-divider bg-white p-4 sm:p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-bold text-text">Live Prep Board</h2>
          <p className="mt-0.5 text-sm text-textMuted">
            All active orders aggregated. Cook by item, not by ticket.
          </p>
        </div>

        {prepBoard.length === 0 ? (
          <p className="py-6 text-center text-base text-textMuted">
            {load.activeCount === 0 ? 'No active orders right now.' : 'Nothing to prep.'}
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {prepBoard.map((item) => (
              <PrepBoardCard key={item.menuItemId} item={item} />
            ))}
          </div>
        )}
      </div>

      {/* Today's Prep Plan */}
      <div className="rounded-2xl border border-divider bg-white p-4 sm:p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-bold text-text">Today's Prep Plan</h2>
          <p className="mt-0.5 text-sm text-textMuted">
            Suggested quantities based on same-weekday demand. Check off items as you prep.
          </p>
        </div>

        {prepPlan.length === 0 ? (
          <p className="py-6 text-center text-base text-textMuted">No menu items found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-divider text-left text-xs font-semibold uppercase tracking-wide text-textSubtle">
                  <th className="pb-3 pr-3 w-12" />
                  <th className="pb-3 pr-3">Item</th>
                  <th className="pb-3 pr-3 text-right">Prep qty</th>
                  <th className="pb-3 pr-3 text-right">Sold</th>
                  <th className="hidden pb-3 pr-3 text-right md:table-cell">Limit</th>
                  <th className="hidden pb-3 text-right md:table-cell">Prep time</th>
                </tr>
              </thead>
              <tbody>
                {prepPlan.map((item) => (
                  <PrepPlanRow
                    key={item.id}
                    item={item}
                    isPrepped={prepped.has(item.id)}
                    onToggle={() => togglePrepped(item.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Loading skeleton
// ============================================================

function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex items-center justify-between">
        <div>
          <div className="h-8 w-48 rounded-lg bg-surfaceMuted" />
          <div className="mt-2 h-4 w-80 rounded bg-surfaceMuted" />
        </div>
        <div className="h-9 w-20 rounded-lg bg-surfaceMuted" />
      </div>
      <div className="rounded-xl border border-divider bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="space-y-3">
            <div className="h-5 w-32 rounded bg-surfaceMuted" />
            <div className="h-4 w-56 rounded bg-surfaceMuted" />
          </div>
          <div className="h-9 w-28 rounded-lg bg-surfaceMuted" />
        </div>
      </div>
      <div className="rounded-2xl border border-divider bg-white p-5 shadow-sm">
        <div className="h-5 w-40 rounded bg-surfaceMuted" />
        <div className="mt-4 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="h-5 w-5 rounded bg-surfaceMuted" />
              <div className="h-4 flex-1 rounded bg-surfaceMuted" />
              <div className="h-4 w-12 rounded bg-surfaceMuted" />
              <div className="h-4 w-10 rounded bg-surfaceMuted" />
              <div className="h-4 w-10 rounded bg-surfaceMuted" />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-divider bg-white p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-surfaceMuted" />
              <div className="space-y-2">
                <div className="h-4 w-28 rounded bg-surfaceMuted" />
                <div className="h-3 w-20 rounded bg-surfaceMuted" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
