import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createServerClient, getDriverByUserId, getActiveDeliveriesForDriver } from '@ridendine/db';
import { ErrorState } from '@ridendine/ui';
import { isApprovedDriver } from '@/lib/driver-eligibility';
import { getDriverAppPlatformRole } from '@/lib/platform-access';
import { DriverShell } from '@/components/layout/driver-shell';
import { SignOutButton } from '@/components/auth/sign-out-button';
import DriverDashboard from './components/DriverDashboard';

export const dynamic = 'force-dynamic';

export default async function DriverHomePage() {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/auth/login');
  }

  const driver = await getDriverByUserId(supabase as any, user.id);

  if (!driver) {
    const platformRole = await getDriverAppPlatformRole(supabase as any, user.id);

    if (platformRole) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#080b10] p-6">
          <ErrorState
            title="Platform admin signed in"
            description="This account has platform access, but it is not a driver account. Driver actions still require an approved driver profile."
          />
          <SignOutButton />
        </div>
      );
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#080b10] p-6">
        <ErrorState title="Driver profile not found" description="Please contact support so we can reconnect your driver account." />
        <SignOutButton />
      </div>
    );
  }

  const approvedDriver = isApprovedDriver(driver);
  const activeDeliveries = approvedDriver
    ? await getActiveDeliveriesForDriver(supabase as any, driver.id)
    : [];

  return (
    <DriverShell
      title="Work Dashboard"
      subtitle="Shift, readiness, offers, and active deliveries"
      statusLabel={approvedDriver ? 'Approved' : 'Pending'}
      statusTone={approvedDriver ? 'success' : 'warning'}
    >
      <DriverDashboard driver={driver} activeDeliveries={activeDeliveries} />
    </DriverShell>
  );
}
