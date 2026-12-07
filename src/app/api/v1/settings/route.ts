import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq, gte, sum } from "drizzle-orm";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { ensureDbReady, withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { evaluatePlanQuotas } from "@/domain/billing/plans";
import { processOutboxBatch } from "@/infrastructure/workers/outbox-worker";
import { handleApiError } from "../_helpers";

export async function GET() {
  try {
    const session = await requireStaffPermission("claim:read");
    const db = await ensureDbReady();

    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const [
      orgRows,
      policies,
      members,
      connections,
      recentEvents,
      outbox,
      monthlyClaims,
      storageUsage,
    ] = await Promise.all([
      db
        .select()
        .from(schema.organizations)
        .where(eq(schema.organizations.id, session.organizationId))
        .limit(1),
      db
        .select()
        .from(schema.policyVersions)
        .where(eq(schema.policyVersions.organizationId, session.organizationId))
        .orderBy(desc(schema.policyVersions.createdAt)),
      db
        .select({
          membershipId: schema.memberships.id,
          userId: schema.users.id,
          fullName: schema.users.fullName,
          email: schema.users.email,
          role: schema.memberships.role,
          decisionCeiling: schema.memberships.decisionCeiling,
          status: schema.memberships.status,
          mfaEnabled: schema.users.mfaEnabled,
        })
        .from(schema.memberships)
        .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
        .where(eq(schema.memberships.organizationId, session.organizationId)),
      db
        .select()
        .from(schema.integrationConnections)
        .where(eq(schema.integrationConnections.organizationId, session.organizationId)),
      db
        .select()
        .from(schema.integrationEvents)
        .where(eq(schema.integrationEvents.organizationId, session.organizationId))
        .orderBy(desc(schema.integrationEvents.processedAt))
        .limit(15),
      db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.organizationId, session.organizationId))
        .orderBy(desc(schema.outboxEvents.createdAt))
        .limit(20),
      db
        .select({ total: count() })
        .from(schema.claims)
        .where(
          and(
            eq(schema.claims.organizationId, session.organizationId),
            gte(schema.claims.createdAt, startOfMonth)
          )
        ),
      db
        .select({ totalBytes: sum(schema.attachments.sizeBytes) })
        .from(schema.attachments)
        .where(eq(schema.attachments.organizationId, session.organizationId)),
    ]);

    const org = orgRows[0];
    const activeAgents = members.filter(
      (m) => m.status === "ACTIVE" && m.role !== "VIEWER"
    ).length;

    const quotas = org
      ? evaluatePlanQuotas({
          tier: org.planTier,
          newClaimsThisMonth: monthlyClaims[0]?.total ?? 0,
          activeAgents,
          storageUsedBytes: Number(storageUsage[0]?.totalBytes ?? 0),
          quotaExtensionApproved: org.quotaExtensionApproved,
        })
      : null;

    return NextResponse.json({
      organization: org,
      policies,
      members,
      connections,
      recentIntegrationEvents: recentEvents,
      outbox,
      quotas,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSettingsSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_ORG"),
    retentionDays: z.number().int().min(7).max(3650).optional(),
    dualValidationThreshold: z.number().min(0).optional(),
    indicativeSlaHours: z.number().int().min(1).max(720).optional(),
    planTier: z.enum(["ESSENTIEL", "EQUIPE", "CROISSANCE"]).optional(),
    quotaExtensionApproved: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("CREATE_POLICY"),
    versionLabel: z.string().min(1).max(40),
    name: z.string().min(3).max(150),
    category: z.enum([
      "LEGAL_WARRANTY",
      "COMMERCIAL_WARRANTY",
      "CONVENIENCE_RETURN",
      "GOODWILL",
      "PAID_REPAIR",
    ]),
    countryCode: z.string().length(2).default("FR"),
    commercialDurationMonths: z.number().int().min(0).max(120),
    legalWarrantyNote: z.string().min(10).max(1000),
  }),
  z.object({
    action: z.literal("RUN_OUTBOX"),
  }),
]);

export async function PATCH(req: NextRequest) {
  try {
    const body = patchSettingsSchema.parse(await req.json());

    if (body.action === "RUN_OUTBOX") {
      const session = await requireStaffPermission("policy:manage");
      const result = await processOutboxBatch(20, session.organizationId);
      return NextResponse.json({ outboxResult: result });
    }

    if (body.action === "CREATE_POLICY") {
      const session = await requireStaffPermission("policy:manage");
      const policy = await withOrgTransaction(session.organizationId, async (tx) => {
        const [created] = await tx
          .insert(schema.policyVersions)
          .values({
            organizationId: session.organizationId,
            versionLabel: body.versionLabel.trim(),
            name: body.name.trim(),
            category: body.category,
            countryCode: body.countryCode.toUpperCase(),
            commercialDurationMonths: body.commercialDurationMonths,
            legalWarrantyNote: body.legalWarrantyNote.trim(),
            rulesJson: { createdBy: session.userId },
            isActive: true,
          })
          .returning();

        await tx.insert(schema.auditEvents).values({
          organizationId: session.organizationId,
          actorType: "STAFF",
          actorUserId: session.userId,
          actorName: session.fullName,
          actorRole: session.role,
          action: `Nouvelle version de politique créée : ${created.name} (${created.versionLabel})`,
          clientVisible: false,
          entityType: "policy_version",
          entityId: created.id,
        });
        return created;
      });
      return NextResponse.json({ policy }, { status: 201 });
    }

    const perm =
      body.planTier !== undefined || body.quotaExtensionApproved !== undefined
        ? "billing:manage"
        : "policy:manage";
    const session = await requireStaffPermission(perm);

    const updatedOrg = await withOrgTransaction(session.organizationId, async (tx) => {
      const updates: Record<string, unknown> = {};
      if (body.retentionDays !== undefined) updates.retentionDays = body.retentionDays;
      if (body.dualValidationThreshold !== undefined) {
        updates.dualValidationThreshold = body.dualValidationThreshold.toFixed(2);
      }
      if (body.indicativeSlaHours !== undefined) {
        updates.indicativeSlaHours = body.indicativeSlaHours;
      }
      if (body.planTier !== undefined) updates.planTier = body.planTier;
      if (body.quotaExtensionApproved !== undefined) {
        updates.quotaExtensionApproved = body.quotaExtensionApproved;
      }

      const [org] = await tx
        .update(schema.organizations)
        .set(updates)
        .where(eq(schema.organizations.id, session.organizationId))
        .returning();

      await tx.insert(schema.auditEvents).values({
        organizationId: session.organizationId,
        actorType: "STAFF",
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
        action: "Paramètres de l'organisation mis à jour",
        clientVisible: false,
        entityType: "organization",
        entityId: session.organizationId,
        afterJson: updates,
      });

      return org;
    });

    return NextResponse.json({ organization: updatedOrg });
  } catch (err) {
    return handleApiError(err);
  }
}
