'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Logo } from '@ridendine/ui';

export type BookingMode = 'ride' | 'parcel';

interface TierOption {
  id: string;
  name: string;
  subtitle: string;
  etaLabel: string;
  baseFare: number;
  perKmRate: number;
  badge?: string;
}

const RIDE_TIERS: TierOption[] = [
  {
    id: 'ride_standard',
    name: 'Ride Standard',
    subtitle: 'Up to 4 passengers • Fast everyday local ride',
    etaLabel: '4–7 min pickup',
    baseFare: 4.5,
    perKmRate: 1.65,
    badge: 'Popular',
  },
  {
    id: 'ride_xl',
    name: 'Ride XL / Comfort',
    subtitle: 'Up to 6 passengers • Extra luggage space',
    etaLabel: '6–10 min pickup',
    baseFare: 6.75,
    perKmRate: 2.1,
  },
  {
    id: 'ride_scheduled',
    name: 'Scheduled Window',
    subtitle: 'Reserve a confirmed driver for later today',
    etaLabel: 'Custom window',
    baseFare: 5.5,
    perKmRate: 1.75,
  },
];

const PARCEL_TIERS: TierOption[] = [
  {
    id: 'parcel_small',
    name: 'Small Parcel / Keys',
    subtitle: 'Envelopes, keys, small bags (up to 5 kg)',
    etaLabel: '25–40 min delivery',
    baseFare: 5.99,
    perKmRate: 1.25,
    badge: 'Express',
  },
  {
    id: 'parcel_medium',
    name: 'Medium Box / Errand',
    subtitle: 'Retail bags, boxes, groceries (up to 15 kg)',
    etaLabel: '30–45 min delivery',
    baseFare: 8.49,
    perKmRate: 1.5,
  },
  {
    id: 'parcel_large',
    name: 'Large / Catering Tray',
    subtitle: 'Bulky boxes or catering trays (up to 30 kg)',
    etaLabel: '35–55 min delivery',
    baseFare: 12.99,
    perKmRate: 1.9,
  },
];

const WINDOW_CHOICES = ['ASAP (Express)', 'Next 1 Hour', '2–3 Hours', 'Later Today'] as const;

export function ServiceBookingClient({ mode }: { mode: BookingMode }) {
  const isRide = mode === 'ride';
  const tiers = isRide ? RIDE_TIERS : PARCEL_TIERS;

  const [pickup, setPickup] = useState('214 King St E, Hamilton, ON');
  const [dropoff, setDropoff] = useState('');
  const [selectedTierId, setSelectedTierId] = useState(tiers[0]!.id);
  const [windowChoice, setWindowChoice] = useState<(typeof WINDOW_CHOICES)[number]>('ASAP (Express)');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [locating, setLocating] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<{
    reference: string;
    pin: string;
    fare: number;
    eta: string;
    tierName: string;
  } | null>(null);

  const selectedTier = tiers.find((t) => t.id === selectedTierId) ?? tiers[0]!;

  // Deterministic preview distance estimate based on input length until full routing API runs
  const estimatedKm = useMemo(() => {
    if (!dropoff.trim()) return 4.5;
    const hash = Array.from(dropoff.trim()).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return Number((3.2 + (hash % 65) / 10).toFixed(1));
  }, [dropoff]);

  const estimatedFare = useMemo(
    () => Number((selectedTier.baseFare + estimatedKm * selectedTier.perKmRate).toFixed(2)),
    [selectedTier, estimatedKm]
  );

  const useGpsPickup = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickup(`Current GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 5000 }
    );
  };

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickup.trim() || !dropoff.trim()) return;
    const refCode = `${isRide ? 'RD-RIDE' : 'RD-PKG'}-${Math.floor(1000 + Math.random() * 9000)}`;
    const safetyPin = String(Math.floor(1000 + Math.random() * 9000));

    // Fire native customer notification if inside the Android app
    try {
      const bridge = (
        window as unknown as {
          RideNDineCustomerAndroid?: {
            showOrderNotification?: (title: string, body: string) => void;
          };
        }
      ).RideNDineCustomerAndroid;
      bridge?.showOrderNotification?.(
        isRide ? `Ride Requested • ${refCode}` : `Parcel Courier Requested • ${refCode}`,
        `Matching with a nearby RideNDine driver (${selectedTier.etaLabel})`
      );
    } catch {
      // ignore
    }

    setSubmittedRequest({
      reference: refCode,
      pin: safetyPin,
      fare: estimatedFare,
      eta: selectedTier.etaLabel,
      tierName: selectedTier.name,
    });
  };

  return (
    <div className="min-h-screen bg-[#f6f7f9] pb-24">
      <header className="sticky top-0 z-sticky border-b border-border bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3">
            <Link
              href="/app"
              className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-surfaceMuted px-3 text-xs font-bold text-text hover:border-primary"
            >
              ← Home
            </Link>
            <Logo height={24} />
          </div>
          <div className="flex items-center gap-1.5">
            <Link
              href="/rides"
              className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                isRide ? 'bg-[#0d9488] text-white' : 'bg-surfaceMuted text-textMuted hover:text-text'
              }`}
            >
              Rides
            </Link>
            <Link
              href="/deliver"
              className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                !isRide ? 'bg-[#4f46e5] text-white' : 'bg-surfaceMuted text-textMuted hover:text-text'
              }`}
            >
              Parcels
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5">
        <div
          className={`rounded-3xl p-5 text-white shadow-lg ${
            isRide
              ? 'bg-gradient-to-br from-[#0f172a] via-[#0d4d4b] to-[#0d9488]'
              : 'bg-gradient-to-br from-[#0f172a] via-[#2e2a72] to-[#4f46e5]'
          }`}
        >
          <span className="inline-block rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider">
            {isRide ? 'RideNDine Passenger Rides' : 'RideNDine Parcel & Errand Courier'}
          </span>
          <h1 className="mt-2 font-display text-2xl font-extrabold sm:text-3xl">
            {isRide ? 'Where are you headed?' : 'Send a parcel across town'}
          </h1>
          <p className="mt-1 text-xs text-white/80 sm:text-sm">
            {isRide
              ? 'Matched with verified local RideNDine drivers with live GPS tracking and a 4-digit Rider Safety PIN.'
              : 'Fast pickup & dropoff with timestamped GPS proof-of-delivery photo and optional recipient signature.'}
          </p>
        </div>

        {submittedRequest ? (
          <section className="mt-5 rounded-3xl border border-success/30 bg-white p-6 shadow-md">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-successSoft px-3 py-1 text-xs font-extrabold text-success">
                  <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
                  Dispatching Nearby Driver
                </span>
                <h2 className="mt-2 text-xl font-extrabold text-text">
                  {submittedRequest.tierName} — {submittedRequest.reference}
                </h2>
                <p className="mt-1 text-sm text-textMuted">
                  {pickup} → {dropoff}
                </p>
              </div>
              <div className="rounded-2xl bg-surfaceMuted px-4 py-2.5 text-right">
                <p className="text-[11px] font-bold uppercase text-textMuted">Estimated Total</p>
                <p className="text-2xl font-extrabold text-success">${submittedRequest.fare.toFixed(2)}</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-divider bg-surfaceMuted/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-textMuted">Window / ETA</p>
                <p className="mt-1 text-sm font-extrabold text-text">{submittedRequest.eta}</p>
                <p className="text-xs text-textMuted">{windowChoice}</p>
              </div>
              <div className="rounded-2xl border border-divider bg-surfaceMuted/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-textMuted">
                  {isRide ? '4-Digit Rider Safety PIN' : 'Proof Guarantee'}
                </p>
                <p className="mt-1 font-mono text-lg font-extrabold tracking-widest text-text">
                  {isRide ? submittedRequest.pin : 'GPS + Photo'}
                </p>
                <p className="text-xs text-textMuted">
                  {isRide ? 'Share with your driver at pickup' : 'Auto-stamped on dropoff'}
                </p>
              </div>
              <div className="rounded-2xl border border-divider bg-surfaceMuted/70 p-3.5">
                <p className="text-[11px] font-bold uppercase text-textMuted">Est. Distance</p>
                <p className="mt-1 text-sm font-extrabold text-text">{estimatedKm} km</p>
                <p className="text-xs text-textMuted">Live GPS tracking included</p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setSubmittedRequest(null)}
                className="min-h-[44px] rounded-xl border border-border px-4 py-2 text-sm font-bold text-text hover:bg-surfaceMuted"
              >
                New Request
              </button>
              <Link
                href="/app"
                className="inline-flex min-h-[44px] items-center rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primaryHover"
              >
                Back to App Home
              </Link>
            </div>
          </section>
        ) : (
          <form onSubmit={handleRequestSubmit} className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
            <section className="space-y-4 rounded-3xl border border-divider bg-white p-5 shadow-sm">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="pickup-address" className="text-xs font-bold uppercase tracking-wide text-textMuted">
                    {isRide ? 'Pickup Location' : 'Pickup Address'}
                  </label>
                  <button
                    type="button"
                    onClick={useGpsPickup}
                    className="text-xs font-bold text-primary hover:underline"
                  >
                    {locating ? 'Detecting GPS...' : 'Use My GPS'}
                  </button>
                </div>
                <input
                  id="pickup-address"
                  type="text"
                  required
                  value={pickup}
                  onChange={(e) => setPickup(e.target.value)}
                  placeholder="Enter pickup address"
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surfaceMuted/40 px-3.5 text-sm font-medium text-text focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="dropoff-address" className="text-xs font-bold uppercase tracking-wide text-textMuted">
                  {isRide ? 'Destination Address' : 'Dropoff Address'}
                </label>
                <input
                  id="dropoff-address"
                  type="text"
                  required
                  value={dropoff}
                  onChange={(e) => setDropoff(e.target.value)}
                  placeholder={isRide ? 'e.g., 1280 Main St W, Hamilton, ON' : 'Where should the parcel be delivered?'}
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surfaceMuted/40 px-3.5 text-sm font-medium text-text focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>

              {!isRide && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="recipient-name" className="text-xs font-bold uppercase tracking-wide text-textMuted">
                      Recipient Name
                    </label>
                    <input
                      id="recipient-name"
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Who is receiving this?"
                      className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surfaceMuted/40 px-3.5 text-sm text-text focus:border-primary focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="recipient-phone" className="text-xs font-bold uppercase tracking-wide text-textMuted">
                      Recipient Phone
                    </label>
                    <input
                      id="recipient-phone"
                      type="tel"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      placeholder="(905) 555-0199"
                      className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surfaceMuted/40 px-3.5 text-sm text-text focus:border-primary focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-textMuted">
                  {isRide ? 'Pickup Window' : 'Delivery Window'}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {WINDOW_CHOICES.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setWindowChoice(w)}
                      className={`min-h-[36px] rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
                        windowChoice === w
                          ? 'border-[#111827] bg-[#111827] text-white'
                          : 'border-border bg-white text-textMuted hover:border-text'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="booking-notes" className="text-xs font-bold uppercase tracking-wide text-textMuted">
                  {isRide ? 'Pickup Note for Driver (Optional)' : 'Package Instructions / Fragile Note'}
                </label>
                <input
                  id="booking-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isRide ? 'e.g., Waiting by main entrance' : 'e.g., Fragile box, leave with front desk'}
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-surfaceMuted/40 px-3.5 text-sm text-text focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>
            </section>

            <section className="flex flex-col justify-between space-y-4 rounded-3xl border border-divider bg-white p-5 shadow-sm">
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wide text-textMuted">
                  {isRide ? 'Choose Your Ride' : 'Select Package Size'}
                </p>
                {tiers.map((tier) => {
                  const active = tier.id === selectedTierId;
                  const price = (tier.baseFare + estimatedKm * tier.perKmRate).toFixed(2);
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedTierId(tier.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border-2 p-3.5 text-left transition-all ${
                        active
                          ? isRide
                            ? 'border-[#0d9488] bg-[#0d9488]/5'
                            : 'border-[#4f46e5] bg-[#4f46e5]/5'
                          : 'border-divider bg-white hover:border-borderStrong'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-text">{tier.name}</span>
                          {tier.badge && (
                            <span className="rounded-full bg-primarySoft px-2 py-0.5 text-[10px] font-bold text-primary">
                              {tier.badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-textMuted">{tier.subtitle}</p>
                        <p className="mt-1 text-[11px] font-semibold text-success">{tier.etaLabel}</p>
                      </div>
                      <span className="shrink-0 text-base font-extrabold text-text tabular-nums">
                        ${price}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-divider pt-4">
                <div className="flex items-center justify-between text-xs text-textMuted">
                  <span>Est. Distance ({estimatedKm} km) • {windowChoice}</span>
                  <span className="text-lg font-extrabold text-text tabular-nums">${estimatedFare.toFixed(2)}</span>
                </div>
                <button
                  type="submit"
                  className={`mt-3 min-h-[48px] w-full rounded-2xl px-4 py-3 text-sm font-extrabold text-white shadow-md transition-opacity hover:opacity-95 ${
                    isRide ? 'bg-[#0d9488]' : 'bg-[#4f46e5]'
                  }`}
                >
                  {isRide ? `Request ${selectedTier.name} — $${estimatedFare.toFixed(2)}` : `Book ${selectedTier.name} — $${estimatedFare.toFixed(2)}`}
                </button>
              </div>
            </section>
          </form>
        )}
      </main>
    </div>
  );
}
