'use client';

import { Suspense, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@ridendine/ui';
import { resolveDriverRedirectTarget } from './redirect-target';

function DriverLoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'Sign in failed');
        return;
      }

      const redirect = resolveDriverRedirectTarget(searchParams.get('redirect'));
      window.location.assign(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-opsCanvas to-[#1a2d3d] px-4 py-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="mb-4 text-center sm:mb-6">
          <div className="mb-2 flex justify-center">
            <Image
              src="/logo.png"
              alt="RideNDine"
              width={112}
              height={140}
              className="h-14 w-auto object-contain drop-shadow sm:h-20"
              priority
            />
          </div>
          <h1 className="sr-only">RideNDine Driver Portal</h1>
          <p className="text-xs font-semibold tracking-wide text-textSubtle sm:text-sm">
            Driver Portal — Rides • Food • Deliveries
          </p>
        </div>

        {/* Login Card */}
        <div className="rounded-2xl bg-white p-5 shadow-xl sm:p-7">
          <div className="mb-4 text-center sm:mb-5">
            <h2 className="text-lg font-bold text-text sm:text-xl">Welcome back, Driver</h2>
            <p className="mt-0.5 text-xs text-textMuted sm:text-sm">Sign in to accept rides and deliveries</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
            {error && (
              <div className="rounded-lg border border-danger/30 bg-dangerSoft p-3 text-sm text-danger">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-text mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="driver@example.com"
                required
                className="w-full rounded-xl border border-borderStrong px-4 py-3 text-text placeholder-gray-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-text mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full rounded-xl border border-borderStrong px-4 py-3 text-text placeholder-gray-400 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <Button
              type="submit"
              className="w-full bg-primary hover:bg-primaryHover py-3 text-base font-semibold rounded-xl"
              disabled={loading}
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <p className="text-sm text-textMuted">
              Want to become a driver?{' '}
              <Link href="/auth/signup" className="font-medium text-primary hover:text-primaryHover">
                Apply here
              </Link>
            </p>
          </div>
        </div>

        {/* Footer */}
        <p className="mt-8 text-center text-sm text-textMuted">
          © {new Date().getFullYear()} RideNDine. All rights reserved.
        </p>
      </div>
    </div>
  );
}

export default function DriverLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-opsCanvas to-[#1a2d3d] p-6 text-white">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm font-medium text-textMuted">Loading Driver Portal...</p>
          </div>
        </div>
      }
    >
      <DriverLoginForm />
    </Suspense>
  );
}
