import { and, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { DossierHeader } from "@/components/sav/DossierHeader";
import { ExecutionWorkspace } from "@/components/sav/ExecutionWorkspace";

export const dynamic = "force-dynamic";

export default async function ClaimExecutionPage(context: {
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
  const [items, decisionsList, actions, costs] = await Promise.all([
    db
      .select()
      .from(schema.claimItems)
      .where(and(eq(schema.claimItems.claimId, claim.id), eq(schema.claimItems.organizationId, orgId))),
    db
      .select()
      .from(schema.decisions)
      .where(and(eq(schema.decisions.claimId, claim.id), eq(schema.decisions.organizationId, orgId)))
      .orderBy(desc(schema.decisions.versionNo)),
    db
      .select()
      .from(schema.resolutionActions)
      .where(
        and(
          eq(schema.resolutionActions.claimId, claim.id),
          eq(schema.resolutionActions.organizationId, orgId)
        )
      )
      .orderBy(desc(schema.resolutionActions.createdAt)),
    db
      .select()
      .from(schema.claimCosts)
      .where(and(eq(schema.claimCosts.claimId, claim.id), eq(schema.claimCosts.organizationId, orgId)))
      .orderBy(desc(schema.claimCosts.createdAt)),
  ]);

  const latestFinalDecision = decisionsList.find((d) => d.approvalState === "FINAL") ?? null;

  return (
    <div className="flex flex-col gap-6">
      <DossierHeader
        claimId={claim.id}
        claimNumber={claim.claimNumber}
        customerName={claim.customerNameSnapshot}
        productName={items[0]?.productNameSnapshot ?? "Article"}
        status={claim.status}
        safetyFlag={claim.safetyFlag}
        activeTab="execution"
        locale={session.locale}
      />

      <ExecutionWorkspace
        claim={{
          id: claim.id,
          status: claim.status,
          decisionStatus: claim.decisionStatus,
          executionStatus: claim.executionStatus,
          shippingAddressChanged: claim.shippingAddressChanged,
          shippingAddressVerifiedAt: claim.shippingAddressVerifiedAt?.toISOString() ?? null,
        }}
        latestDecision={
          latestFinalDecision
            ? {
                decisionType: latestFinalDecision.decisionType,
                outcome: latestFinalDecision.outcome,
                amount: latestFinalDecision.amount,
                currency: latestFinalDecision.currency,
              }
            : null
        }
        actions={actions.map((a) => ({
          id: a.id,
          actionType: a.actionType,
          source: a.source,
          externalRef: a.externalRef,
          proofSummary: a.proofSummary,
          trackingNumber: a.trackingNumber,
          amount: a.amount,
          currency: a.currency,
          createdAt: a.createdAt.toISOString(),
        }))}
        costs={costs.map((c) => ({
          id: c.id,
          costType: c.costType,
          kind: c.kind,
          amount: c.amount,
          currency: c.currency,
          note: c.note,
          createdAt: c.createdAt.toISOString(),
        }))}
        userRole={session.role}
        defaultCurrency={session.organizationCurrency}
        locale={session.locale}
        timeZone={session.organizationTimezone}
      />
    </div>
  );
}
