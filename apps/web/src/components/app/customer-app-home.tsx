'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuthContext } from '@ridendine/auth';
import { Avatar, Logo } from '@ridendine/ui';
import { useCart } from '@/contexts/cart-context';
import { isCoocoPartner } from '@/lib/partners';

export interface CustomerAppChefCard {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  cover_image_url?: string | null;
  logo_url?: string | null;
  cuisine_types?: string[] | null;
  average_rating?: number | null;
  total_reviews?: number | null;
  estimated_prep_time_min?: number | null;
  estimated_prep_time_max?: number | null;
  chef_profiles?: { display_name?: string | null } | null;
}

interface CustomerAppHomeProps {
  chefs: CustomerAppChefCard[];
}

const QUICK_FILTERS = ['All', 'Vietnamese', 'Pho & Soups', 'Fast Prep', 'Top Rated'] as const;
type QuickFilter = (typeof QUICK_FILTERS)[number];

export function CustomerAppHome({ chefs }: CustomerAppHomeProps) {
  const { user } = useAuthContext();
  const { itemCount } = useCart();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<QuickFilter>('All');
  const [locationLabel, setLocationLabel] = useState('Hamilton, ON');
  const [locating, setLocating] = useState(false);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const firstName =
    (user?.user_metadata?.first_name as string | undefined) ||
    (user?.user_metadata?.display_name as string | undefined)?.split(' ')[0] ||
    user?.email?.split('@')[0] ||
    null;

  const detectLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationLabel(`GPS ${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`);
        setLocating(false);
      },
      () => {
        setLocationLabel('Hamilton, ON');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60_000 }
    );
  };

  const filteredChefs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chefs.filter((chef) => {
      if (q) {
        const haystack = [
          chef.name,
          chef.description || '',
          chef.chef_profiles?.display_name || '',
          ...(chef.cuisine_types || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (activeFilter === 'Vietnamese') {
        const text = `${chef.name} ${(chef.cuisine_types || []).join(' ')}`.toLowerCase();
        return text.includes('vietnam') || text.includes('pho') || text.includes('saigon') || text.includes('bep');
      }
      if (activeFilter === 'Pho & Soups') {
        const text = `${chef.name} ${chef.description || ''} ${(chef.cuisine_types || []).join(' ')}`.toLowerCase();
        return text.includes('pho') || text.includes('soup') || text.includes('noodle') || text.includes('vietnam');
      }
      if (activeFilter === 'Fast Prep') {
        return (chef.estimated_prep_time_min ?? 25) <= 25;
      }
      if (activeFilter === 'Top Rated') {
        return (chef.average_rating ?? 5) >= 4.5;
      }
      return true;
    });
  }, [chefs, searchQuery, activeFilter]);

  return (
    <div className="min-h-screen bg-[#f6f7f9] pb-24">
      {/* Sleek Modern App Header */}
      <header className="sticky top-0 z-sticky border-b border-border/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/app" className="shrink-0" aria-label="RideNDine App Home">
              <Logo height={28} />
            </Link>
            <button
              type="button"
              onClick={detectLocation}
              className="inline-flex min-h-[34px] max-w-[200px] items-center gap-1.5 rounded-full border border-border bg-surfaceMuted px-3 py-1 text-xs font-semibold text-text transition-colors hover:border-primary"
            >
              <span className="h-2 w-2 shrink-0 rounded-full bg-success" />
              <span className="truncate">{locating ? 'Locating...' : locationLabel}</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/account/orders"
              className="hidden min-h-[36px] items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1 text-xs font-bold text-text hover:border-primary sm:inline-flex"
            >
              <span>Track Orders</span>
            </Link>

            <Link
              href="/cart"
              aria-label="Shopping Cart"
              className="relative inline-flex h-10 items-center gap-1.5 rounded-full bg-[#111827] px-3.5 text-xs font-bold text-white shadow-sm hover:opacity-90"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
              <span>Cart</span>
              {itemCount > 0 && (
                <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-extrabold text-white">
                  {itemCount > 9 ? '9+' : itemCount}
                </span>
              )}
            </Link>

            {user ? (
              <Link href="/account" aria-label="Account profile" className="shrink-0">
                <Avatar
                  src={user.user_metadata?.avatar_url}
                  alt={user.email || 'User'}
                  fallback={user.email?.slice(0, 2).toUpperCase() || 'U'}
                  size="sm"
                />
              </Link>
            ) : (
              <Link
                href="/auth/login?redirect=/app"
                className="inline-flex min-h-[38px] items-center rounded-full border border-primary/30 bg-primarySoft px-3.5 text-xs font-bold text-primary hover:bg-primary hover:text-white transition-colors"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-4">
        {/* Greeting + Modern Search Bar */}
        <section className="rounded-3xl bg-gradient-to-br from-[#181312] via-[#261a16] to-[#3a1f16] p-5 text-white shadow-lg">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#fb923c]">
                {greeting}{firstName ? `, ${firstName}` : ''}
              </p>
              <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                What can we bring or drive for you?
              </h1>
            </div>

            <div className="relative w-full md:max-w-sm">
              <svg
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search local kitchens, pho, dishes..."
                aria-label="Search local kitchens and dishes"
                className="h-11 w-full rounded-2xl border border-white/15 bg-white/10 pl-10 pr-4 text-sm text-white placeholder:text-white/60 backdrop-blur-sm focus:border-[#fb923c] focus:bg-white/15 focus:outline-none"
              />
            </div>
          </div>

          {/* 3-Tile Modern Super-App Service Hub: Food • Rides • Parcels */}
          <div className="mt-4 grid grid-cols-3 gap-2.5 sm:gap-3.5">
            <Link
              href="/chefs"
              className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#EA5B26] to-[#f97316] p-3.5 text-white shadow-md transition-transform hover:-translate-y-0.5 sm:p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 text-lg font-bold backdrop-blur-xs">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z" />
                  </svg>
                </span>
                <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                  {chefs.length} Open
                </span>
              </div>
              <p className="mt-2.5 text-sm font-extrabold sm:text-base">Order Food</p>
              <p className="mt-0.5 hidden text-xs text-white/85 sm:block">
                Fresh home-cooked meals from Hamilton chefs
              </p>
            </Link>

            <Link
              href="/rides"
              className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0d9488] to-[#0891b2] p-3.5 text-white shadow-md transition-transform hover:-translate-y-0.5 sm:p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 backdrop-blur-xs">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 17h8M5 11l1.5-4.5A2 2 0 018.4 5h7.2a2 2 0 011.9 1.5L19 11m-14 0h14m-14 0v5a1 1 0 001 1h1a1 1 0 001-1v-1h8v1a1 1 0 001 1h1a1 1 0 001-1v-5" />
                  </svg>
                </span>
                <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                  5 min
                </span>
              </div>
              <p className="mt-2.5 text-sm font-extrabold sm:text-base">Book a Ride</p>
              <p className="mt-0.5 hidden text-xs text-white/85 sm:block">
                Local drivers with upfront fare &amp; safety PIN
              </p>
            </Link>

            <Link
              href="/deliver"
              className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#4f46e5] to-[#2563eb] p-3.5 text-white shadow-md transition-transform hover:-translate-y-0.5 sm:p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 backdrop-blur-xs">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                  </svg>
                </span>
                <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                  Photo Proof
                </span>
              </div>
              <p className="mt-2.5 text-sm font-extrabold sm:text-base">Send Parcel</p>
              <p className="mt-0.5 hidden text-xs text-white/85 sm:block">
                Same-hour courier &amp; errands across town
              </p>
            </Link>
          </div>
        </section>

        {/* Quick Filter Chips + Directory Heading */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-extrabold text-text sm:text-xl">
                Local Kitchens Near You
              </h2>
              <p className="text-xs text-textMuted">
                Tap any kitchen to browse dishes, customize, and track delivery live
              </p>
            </div>
            <Link
              href="/chefs"
              className="text-xs font-bold text-primary hover:underline"
            >
              See all kitchens →
            </Link>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {QUICK_FILTERS.map((filter) => {
              const active = activeFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setActiveFilter(filter)}
                  className={`min-h-[36px] shrink-0 rounded-full border px-3.5 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'border-[#111827] bg-[#111827] text-white shadow-xs'
                      : 'border-border bg-white text-textMuted hover:border-text hover:text-text'
                  }`}
                >
                  {filter}
                </button>
              );
            })}
          </div>

          {filteredChefs.length === 0 ? (
            <div className="rounded-2xl border border-divider bg-white p-8 text-center shadow-xs">
              <p className="text-base font-bold text-text">No kitchens matched &ldquo;{searchQuery || activeFilter}&rdquo;</p>
              <p className="mt-1 text-xs text-textMuted">Try clearing your filter to view all open Hamilton kitchens.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveFilter('All');
                }}
                className="mt-4 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white"
              >
                Show All Kitchens
              </button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredChefs.map((chef) => (
                <Link
                  key={chef.id}
                  href={`/chefs/${chef.slug}`}
                  className="group overflow-hidden rounded-2xl border border-divider bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="relative aspect-[16/9] overflow-hidden bg-primarySoft">
                    {chef.cover_image_url ? (
                      <img
                        src={chef.cover_image_url}
                        alt={`${chef.name} cover`}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/20 to-warningSoft text-3xl font-extrabold text-primary">
                        {chef.name.charAt(0)}
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                    <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-text shadow-sm">
                      {chef.estimated_prep_time_min || 20}–{chef.estimated_prep_time_max || 40} min
                    </span>
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#111827]/90 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                      <span className="text-warning">★</span>
                      <span>{chef.average_rating ? chef.average_rating.toFixed(1) : 'New'}</span>
                    </span>
                  </div>

                  <div className="p-3.5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-primary text-sm font-bold text-white">
                        {chef.logo_url ? (
                          <img src={chef.logo_url} alt={chef.name} className="h-full w-full object-cover" />
                        ) : (
                          chef.name.charAt(0)
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="truncate text-sm font-extrabold text-text group-hover:text-primary">
                            {chef.name}
                          </h3>
                          {isCoocoPartner(chef as Parameters<typeof isCoocoPartner>[0]) && (
                            <span className="shrink-0 rounded-full bg-[#57BBFF]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#0369a1]">
                              Partner
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-textMuted">
                          by {chef.chef_profiles?.display_name || 'Local Chef'}
                        </p>
                      </div>
                    </div>

                    {chef.cuisine_types && chef.cuisine_types.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {chef.cuisine_types.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-surfaceMuted px-2 py-0.5 text-[11px] font-semibold text-textMuted"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-3 flex items-center justify-between border-t border-divider pt-2.5 text-xs">
                      <span className="font-semibold text-success">Open • Live Delivery</span>
                      <span className="font-extrabold text-primary">Order Menu →</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Quick Consumer Shortcuts */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Link
            href={user ? '/account/orders' : '/auth/login?redirect=/account/orders'}
            className="rounded-2xl border border-divider bg-white p-3.5 shadow-xs transition-colors hover:border-primary"
          >
            <p className="text-xs font-extrabold text-text">Active Orders</p>
            <p className="mt-0.5 text-[11px] text-textMuted">Live map &amp; ETA</p>
          </Link>
          <Link
            href={user ? '/account/favorites' : '/auth/login?redirect=/account/favorites'}
            className="rounded-2xl border border-divider bg-white p-3.5 shadow-xs transition-colors hover:border-primary"
          >
            <p className="text-xs font-extrabold text-text">Saved Kitchens</p>
            <p className="mt-0.5 text-[11px] text-textMuted">1-tap reorder</p>
          </Link>
          <Link
            href={user ? '/account/addresses' : '/auth/login?redirect=/account/addresses'}
            className="rounded-2xl border border-divider bg-white p-3.5 shadow-xs transition-colors hover:border-primary"
          >
            <p className="text-xs font-extrabold text-text">Addresses</p>
            <p className="mt-0.5 text-[11px] text-textMuted">Home &amp; work pins</p>
          </Link>
          <Link
            href="/account"
            className="rounded-2xl border border-divider bg-white p-3.5 shadow-xs transition-colors hover:border-primary"
          >
            <p className="text-xs font-extrabold text-text">Rewards &amp; Wallet</p>
            <p className="mt-0.5 text-[11px] text-textMuted">Cards &amp; loyalty</p>
          </Link>
        </section>
      </main>
    </div>
  );
}
