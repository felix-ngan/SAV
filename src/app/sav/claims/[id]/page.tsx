import { and, asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { DossierHeader } from "@/components/sav/DossierHeader";
import { DossierWorkspace } from "@/components/sav/DossierWorkspace";

export const dynamic = "force-dynamic";

export default async function ClaimDossierPage(context: {
  params: Promise<{ id: string }>;
}) {
  const session = await getCurrentStaffSession();
  if (!session) redirect("/login");
  const { id } = await context.params;
  const db = await ensureDbReady();

  const [claim] = await db
    .select()
    .from(schema.claims)
    .where(
      and(
        eq(schema.claims.id, id),
        eq(schema.claims.organizationId, session.organizationId)
      )
    )
    .limit(1);

  if (!claim) notFound();

  const orgId = session.organizationId;
  const [items, orderRows, policyRows, attachmentsList, messagesList, timeline, members] =
    await Promise.all([
      db
        .select()
        .from(schema.claimItems)
        .where(and(eq(schema.claimItems.claimId, claim.id), eq(schema.claimItems.organizationId, orgId))),
      claim.orderId
        ? db
            .select()
            .from(schema.orders)
            .where(and(eq(schema.orders.id, claim.orderId), eq(schema.orders.organizationId, orgId)))
            .limit(1)
        : Promise.resolve([]),
      claim.policyVersionId
        ? db
            .select()
            .from(schema.policyVersions)
            .where(
              and(
                eq(schema.policyVersions.id, claim.policyVersionId),
                eq(schema.policyVersions.organizationId, orgId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(schema.attachments)
        .where(and(eq(schema.attachments.claimId, claim.id), eq(schema.attachments.organizationId, orgId)))
        .orderBy(desc(schema.attachments.createdAt)),
      db
        .select()
        .from(schema.messages)
        .where(and(eq(schema.messages.claimId, claim.id), eq(schema.messages.organizationId, orgId)))
        .orderBy(asc(schema.messages.createdAt)),
      db
        .select()
        .from(schema.auditEvents)
        .where(and(eq(schema.auditEvents.claimId, claim.id), eq(schema.auditEvents.organizationId, orgId)))
        .orderBy(desc(schema.auditEvents.createdAt)),
      db
        .select({
          userId: schema.users.id,
          fullName: schema.users.fullName,
          role: schema.memberships.role,
        })
        .from(schema.memberships)
        .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
        .where(eq(schema.memberships.organizationId, orgId)),
    ]);

  const primaryItem = items[0];
  const order = orderRows[0] ?? null;
  const policy = policyRows[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <DossierHeader
        claimId={claim.id}
        claimNumber={claim.claimNumber}
        customerName={claim.customerNameSnapshot}
        productName={primaryItem?.productNameSnapshot ?? "Article"}
        status={claim.status}
        safetyFlag={claim.safetyFlag}
        activeTab="dossier"
        locale={session.locale}
      />

      <DossierWorkspace
        claim={{
          id: claim.id,
          claimNumber: claim.claimNumber,
          status: claim.status,
          decisionStatus: claim.decisionStatus,
          executionStatus: claim.executionStatus,
          customerName: claim.customerNameSnapshot,
          customerEmail: claim.customerEmailSnapshot,
          defectMotif: claim.defectMotif,
          problemDescription: claim.problemDescription,
          assignedToUserId: claim.assignedToUserId,
          safetyFlag: claim.safetyFlag,
          fraudReviewFlag: claim.fraudReviewFlag,
          nextActor: claim.nextActor,
          nextAction: claim.nextAction,
          reopenedCount: claim.reopenedCount,
        }}
        item={
          primaryItem
            ? {
                productName: primaryItem.productNameSnapshot,
                sku: primaryItem.skuSnapshot,
                quantityClaimed: primaryItem.quantityClaimed,
              }
            : null
        }
        order={
          order
            ? {
                orderNumber: order.orderNumber,
                totalAmount: order.totalAmount,
                currency: order.currency,
                deliveredAt: order.deliveredAt?.toISOString() ?? null,
                purchasedAt: order.purchasedAt.toISOString(),
                countryOfSale: order.countryOfSale,
                channel: order.channel,
              }
            : null
        }
        policyName={policy?.name ?? "À qualifier"}
        attachments={attachmentsList.map((a) => ({
          id: a.id,
          originalFilename: a.originalFilename,
          sizeBytes: a.sizeBytes,
          scanStatus: a.scanStatus,
          scanDetail: a.scanDetail,
          detectedMimeType: a.detectedMimeType,
          uploadedByType: a.uploadedByType,
        }))}
        messages={messagesList.map((m) => ({
          id: m.id,
          audience: m.audience as "CLIENT_VISIBLE" | "INTERNAL_ONLY",
          authorName: m.authorName,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        }))}
        timeline={timeline.map((e) => ({
          id: e.id,
          action: e.action,
          actorName: e.actorName,
          createdAt: e.createdAt.toISOString(),
        }))}
        members={members}
        userRole={session.role}
        locale={session.locale}
        timeZone={session.organizationTimezone}
      />
    </div>
  );
}
