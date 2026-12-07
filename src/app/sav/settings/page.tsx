import { redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { SettingsWorkspace } from "@/components/sav/SettingsWorkspace";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getCurrentStaffSession();
  if (!session) redirect("/login");

  return (
    <SettingsWorkspace
      userRole={session.role}
      organizationSlug={session.organizationSlug}
      timeZone={session.organizationTimezone}
      locale={session.locale}
    />
  );
}
