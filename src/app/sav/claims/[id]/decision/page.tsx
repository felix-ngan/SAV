import { and, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { DossierHeader } from "@/components/sav/DossierHeader";
import { DecisionWorkspace } from "@/components/sav/DecisionWorkspace";

export const dynamic = "force-dynamic";

export default async function ClaimDecisionPage(context: {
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

  const [items, decisionsList, assessmentsList, usersList] = await Promise.all([
    db.select().from(schema.claimItems).where(eq(schema.claimItems.claimId, claim.id)),
    db
      .select()
      .from(schema.decisions)
      .where(eq(schema.decisions.claimId, claim.id))
      .orderBy(desc(schema.decisions.versionNo)),
    db
      .select()
      .from(schema.assessments)
      .where(eq(schema.assessments.claimId, claim.id))
      .orderBy(desc(schema.assessments.createdAt)),
    db
      .select({ id: schema.users.id, fullName: schema.users.fullName })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(eq(schema.memberships.organizationId, session.organizationId)),
  ]);

  const userNames = new Map(usersList.map((u) => [u.id, u.fullName]));

  return (
    <div className="flex flex-col gap-6">
      <DossierHeader
        claimId={claim.id}
        claimNumber={claim.claimNumber}
        customerName={claim.customerNameSnapshot}
        productName={items[0]?.productNameSnapshot ?? "Article"}
        status={claim.status}
        safetyFlag={claim.safetyFlag}
        activeTab="decision"
        locale={session.locale}
      />

      <DecisionWorkspace
        claim={{
          id: claim.id,
          version: claim.version,
          decisionStatus: claim.decisionStatus,
          executionStatus: claim.executionStatus,
        }}
        assessment={assessmentsList[0] ?? null}
        decisions={decisionsList.map((d) => ({
          id: d.id,
          versionNo: d.versionNo,
          decisionType: d.decisionType,
          outcome: d.outcome,
          amount: d.amount,
          currency: d.currency,
          justification: d.justification,
          elementsExamined: d.elementsExamined,
          approvalState: d.approvalState,
          decidedByName: userNames.get(d.decidedByUserId) ?? "Utilisateur",
          secondApproverName: d.secondApproverUserId
            ? userNames.get(d.secondApproverUserId) ?? "Responsable"
            : null,
          replacesDecisionId: d.replacesDecisionId,
          createdAt: d.createdAt.toISOString(),
        }))}
        userRole={session.role}
        decisionCeiling={session.decisionCeiling}
        dualValidationThreshold={session.dualValidationThreshold}
        defaultCurrency={session.organizationCurrency}
        locale={session.locale}
        timeZone={session.organizationTimezone}
      />
    </div>
  );
}
