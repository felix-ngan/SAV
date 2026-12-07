import React from "react";
import { redirect } from "next/navigation";
import { and, count, eq, ne } from "drizzle-orm";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { AppShell } from "@/components/ui/AppShell";

export const dynamic = "force-dynamic";

export default async function SavLayout({ children }: { children: React.ReactNode }) {
  const session = await getCurrentStaffSession();
  if (!session) {
    redirect("/login");
  }

  const db = await ensureDbReady();
  const [openCountRow] = await db
    .select({ total: count() })
    .from(schema.claims)
    .where(
      and(
        eq(schema.claims.organizationId, session.organizationId),
        ne(schema.claims.status, "RESOLVED")
      )
    );

  return (
    <AppShell
      openClaimsCount={openCountRow?.total ?? 0}
      user={{
        id: session.userId,
        fullName: session.fullName,
        email: session.email,
        role: session.role,
        organizationId: session.organizationId,
        organizationName: session.organizationName,
        organizationSlug: session.organizationSlug,
        locale: session.locale,
      }}
    >
      {children}
    </AppShell>
  );
}
