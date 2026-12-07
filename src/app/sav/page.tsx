import { desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { QueueView } from "@/components/sav/QueueView";

export const dynamic = "force-dynamic";

export default async function SavQueuePage() {
  const session = await getCurrentStaffSession();
  if (!session) redirect("/login");

  const db = await ensureDbReady();
  const [claims, items, members] = await Promise.all([
    db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.organizationId, session.organizationId))
      .orderBy(desc(schema.claims.updatedAt)),
    db
      .select()
      .from(schema.claimItems)
      .where(eq(schema.claimItems.organizationId, session.organizationId)),
    db
      .select({
        userId: schema.users.id,
        fullName: schema.users.fullName,
        role: schema.memberships.role,
      })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(eq(schema.memberships.organizationId, session.organizationId)),
  ]);

  const itemByClaim = new Map<string, typeof items[number]>();
  for (const item of items) {
    if (!itemByClaim.has(item.claimId)) itemByClaim.set(item.claimId, item);
  }
  const memberById = new Map(members.map((m) => [m.userId, m.fullName]));

  const rows = claims.map((c) => {
    const item = itemByClaim.get(c.id);
    return {
      id: c.id,
      claimNumber: c.claimNumber,
      customerName: c.customerNameSnapshot,
      productName: item?.productNameSnapshot ?? "Article à qualifier",
      sku: item?.skuSnapshot ?? "—",
      quantityClaimed: item?.quantityClaimed ?? 1,
      status: c.status,
      decisionStatus: c.decisionStatus,
      executionStatus: c.executionStatus,
      claimCategory: c.claimCategory,
      priority: c.priority,
      nextActor: c.nextActor,
      nextAction: c.nextAction,
      safetyFlag: c.safetyFlag,
      fraudReviewFlag: c.fraudReviewFlag,
      assigneeName: c.assignedToUserId ? memberById.get(c.assignedToUserId) ?? "Assigné" : "Non assigné",
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  });

  return (
    <QueueView
      rows={rows}
      locale={session.locale}
      timeZone={session.organizationTimezone}
      canCreate={session.role !== "VIEWER" && session.role !== "LOGISTICS"}
    />
  );
}
