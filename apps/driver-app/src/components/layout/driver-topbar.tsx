'use client';

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Battery, BatteryCharging, Clock, LogOut, Wifi, WifiOff } from 'lucide-react';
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
    <header className="sticky top-0 z-sticky flex min-h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 safe-top md:px-6">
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

      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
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
        <div className="hidden text-right sm:block">
          <p className="max-w-40 truncate text-sm font-medium text-text">{userLabel}</p>
          {userEmail ? <p className="max-w-40 truncate text-xs text-textMuted">{userEmail}</p> : null}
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
  );
}
