'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  Clock,
  LogOut,
  Moon,
  Phone,
  ShieldAlert,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Logo, cn } from '@ridendine/ui';

type DriverStatusTone = 'neutral' | 'success' | 'warning' | 'danger';

interface DriverDeviceStatus {
  batteryPct?: number;
  isCharging?: boolean;
  isOnline?: boolean;
  appVersion?: string;
}

interface DriverTopbarProps {
  title: string;
  subtitle?: string;
  statusLabel?: string;
  statusTone?: DriverStatusTone;
  userLabel: string;
  userEmail?: string | null;
  onSignOut: () => void;
}

const STATUS_CLASSES: Record<DriverStatusTone, string> = {
  neutral: 'bg-surfaceMuted text-textMuted',
  success: 'bg-successSoft text-success',
  warning: 'bg-warningSoft text-warning',
  danger: 'bg-dangerSoft text-danger',
};

const DISPATCH_SUPPORT_PHONE = '+19055550100';

export function DriverTopbar({
  title,
  subtitle,
  statusLabel,
  statusTone = 'neutral',
  userLabel,
  userEmail,
  onSignOut,
}: DriverTopbarProps) {
  const [clockStr, setClockStr] = useState('');
  const [deviceStatus, setDeviceStatus] = useState<DriverDeviceStatus | null>(null);
  const [isNightMode, setIsNightMode] = useState(false);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [confirm911, setConfirm911] = useState(false);
  const [sosGps, setSosGps] = useState<string | null>(null);
  const [opsAlertSent, setOpsAlertSent] = useState(false);

  // Restore saved Night Driving Mode preference
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem('ridendine_driver_night_mode') === 'true';
      setIsNightMode(saved);
      document.documentElement.classList.toggle('driver-night', saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleNightMode = () => {
    setIsNightMode((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('driver-night', next);
      }
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('ridendine_driver_night_mode', String(next));
        } catch {
          // ignore
        }
        window.dispatchEvent(new CustomEvent('ridendine:driver-theme', { detail: { night: next } }));
      }
      return next;
    });
  };

  const openSafetyModal = () => {
    setShowSafetyModal(true);
    setConfirm911(false);
    setOpsAlertSent(false);
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setSosGps(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
        },
        () => {
          setSosGps(null);
        },
        { enableHighAccuracy: true, timeout: 4000, maximumAge: 30_000 }
      );
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bridge = (
      window as unknown as {
        RideNDineDriverAndroid?: { getDeviceStatus?: () => string };
      }
    ).RideNDineDriverAndroid;

    const updateClock = () => {
      setClockStr(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    };

    const pollDevice = () => {
      if (!bridge?.getDeviceStatus) return;
      try {
        setDeviceStatus(JSON.parse(bridge.getDeviceStatus()) as DriverDeviceStatus);
      } catch {
        // ignore invalid status json
      }
    };

    if (bridge?.getDeviceStatus) {
      updateClock();
      pollDevice();
    }

    const onNativeDevice = (e: Event) => {
      const detail = (e as CustomEvent<DriverDeviceStatus>).detail;
      if (detail) {
        setDeviceStatus(detail);
        updateClock();
      }
    };

    const timer = bridge?.getDeviceStatus
      ? setInterval(() => {
          updateClock();
          pollDevice();
        }, 20_000)
      : null;

    window.addEventListener('ridendine:driver-device', onNativeDevice);
    return () => {
      if (timer) clearInterval(timer);
      window.removeEventListener('ridendine:driver-device', onNativeDevice);
    };
  }, []);

  const isLowBattery =
    deviceStatus != null &&
    typeof deviceStatus.batteryPct === 'number' &&
    deviceStatus.batteryPct >= 0 &&
    deviceStatus.batteryPct <= 20 &&
    !deviceStatus.isCharging;

  return (
    <>
      <header className="sticky top-0 z-sticky flex min-h-14 items-center justify-between gap-2.5 border-b border-border bg-surface px-4 safe-top md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="inline-flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:shadow-focus md:hidden"
            aria-label="RideNDine Driver home"
          >
            <Logo height={28} variant="icon" />
          </Link>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-base font-semibold text-text md:text-lg">{title}</h1>
              {statusLabel ? (
                <span
                  className={cn(
                    'hidden rounded-full px-2 py-0.5 text-xs font-semibold sm:inline-flex',
                    STATUS_CLASSES[statusTone],
                  )}
                >
                  {statusLabel}
                </span>
              ) : null}
            </div>
            {subtitle ? (
              <p className="mt-0.5 hidden truncate text-xs text-textMuted sm:block">{subtitle}</p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {deviceStatus && (
            <div
              className={cn(
                'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold tabular-nums',
                isLowBattery
                  ? 'border-danger bg-dangerSoft text-danger'
                  : 'border-divider bg-surfaceMuted text-textMuted',
              )}
            >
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
                    <Battery className={cn('h-3.5 w-3.5', isLowBattery ? 'text-danger' : 'text-textMuted')} />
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
          )}

          {/* 1-Tap Night Driving Mode Toggle */}
          <button
            type="button"
            onClick={toggleNightMode}
            title={isNightMode ? 'Switch to Day Mode' : 'Switch to Night Driving Mode'}
            aria-label={isNightMode ? 'Switch to Day Mode' : 'Switch to Night Driving Mode'}
            aria-pressed={isNightMode}
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:shadow-focus',
              isNightMode
                ? 'border-primary/40 bg-primarySoft text-primary'
                : 'border-border text-textMuted hover:border-text hover:text-text',
            )}
          >
            {isNightMode ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </button>

          {/* Dedicated Safety Shield / SOS Button */}
          <button
            type="button"
            onClick={openSafetyModal}
            title="Driver Safety & SOS"
            aria-label="Driver Safety & SOS"
            className="inline-flex h-10 items-center gap-1 rounded-md border border-danger/40 bg-dangerSoft px-2.5 text-xs font-extrabold text-danger transition-colors hover:bg-danger hover:text-white focus-visible:outline-none focus-visible:shadow-focus"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">SOS</span>
          </button>

          <div className="hidden text-right lg:block">
            <p className="max-w-36 truncate text-sm font-medium text-text">{userLabel}</p>
            {userEmail ? <p className="max-w-36 truncate text-xs text-textMuted">{userEmail}</p> : null}
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-md border border-border text-textMuted transition-colors hover:border-danger/30 hover:bg-dangerSoft hover:text-danger focus-visible:outline-none focus-visible:shadow-focus"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Driver Safety Center / SOS Modal */}
      {showSafetyModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Driver Safety Center"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-danger/30 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-dangerSoft text-danger">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-lg font-extrabold text-text">Driver Safety &amp; SOS</h2>
                  <p className="text-xs text-textMuted">Emergency assistance &amp; live GPS location</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close safety center"
                onClick={() => setShowSafetyModal(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-textMuted hover:bg-surfaceMuted hover:text-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-divider bg-surfaceMuted p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-textMuted">Your Live GPS Coordinates</p>
              <p className="mt-1 font-mono text-base font-extrabold text-text">
                {sosGps ?? 'Acquiring GPS fix...'}
              </p>
              <p className="mt-0.5 text-xs text-textMuted">Read these coordinates to emergency dispatch if needed.</p>
            </div>

            <div className="mt-4 space-y-2.5">
              {!confirm911 ? (
                <button
                  type="button"
                  onClick={() => setConfirm911(true)}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-danger px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:opacity-95"
                >
                  <AlertTriangle className="h-4 w-4" />
                  <span>Emergency — Call 911</span>
                </button>
              ) : (
                <a
                  href="tel:911"
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border-2 border-danger bg-danger px-4 py-3 text-sm font-extrabold text-white shadow-md"
                >
                  <Phone className="h-4 w-4" />
                  <span>Tap Again to Dial 911 Now</span>
                </a>
              )}

              <a
                href={`tel:${DISPATCH_SUPPORT_PHONE}`}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-bold text-text hover:bg-surfaceMuted"
              >
                <Phone className="h-4 w-4 text-primary" />
                <span>Call RideNDine Dispatch Support</span>
              </a>

              <a
                href={`sms:${DISPATCH_SUPPORT_PHONE}?body=${encodeURIComponent(
                  `URGENT: RideNDine Driver ${userLabel} needs assistance.${sosGps ? ` Live GPS: ${sosGps}` : ''}`
                )}`}
                onClick={() => setOpsAlertSent(true)}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-warning/40 bg-warningSoft px-4 py-2.5 text-sm font-bold text-warning hover:opacity-90"
              >
                <ShieldAlert className="h-4 w-4" />
                <span>{opsAlertSent ? 'Emergency SMS Prepared' : 'Text Live GPS to Dispatch Ops'}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
