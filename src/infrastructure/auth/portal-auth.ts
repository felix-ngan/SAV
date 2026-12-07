import crypto from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { ensureDbReady, withOrgTransaction } from "../db/client";
import * as schema from "../db/schema";
import { generateOpaqueToken, generateSixDigitOtp, hashToken } from "./password";

const OTP_TTL_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const ORDER_SUBMISSION_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const CLAIM_TRACKING_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, "hex");
  const b = Buffer.from(bHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Anti-enumeration OTP request (Product Book p. 7, 10, 13 & SAV-01):
 * Always returns the exact same public response shape regardless of whether
 * the orderNumber + email match an order in the database.
 * Fails closed in production: debugOtp is NEVER returned unless explicitly in test or non-prod demo mode.
 */
export async function requestOrderVerificationOtp(params: {
  orgSlug: string;
  orderNumber: string;
  email: string;
}): Promise<{
  genericMessage: string;
  debugOtp?: string;
}> {
  const db = await ensureDbReady();
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedOrderNumber = params.orderNumber.trim().replace(/^#/, "").toUpperCase();

  const genericMessage =
    "Si cette commande correspond à cette adresse email, un code de vérification à 6 chiffres vient d'être envoyé.";

  const [org] = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.slug, params.orgSlug))
    .limit(1);

  if (!org) {
    return { genericMessage };
  }

  const [matched] = await db
    .select({
      order: schema.orders,
      customer: schema.customers,
    })
    .from(schema.orders)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .where(
      and(
        eq(schema.orders.organizationId, org.id),
        eq(schema.orders.orderNumber, normalizedOrderNumber),
        eq(schema.customers.email, normalizedEmail)
      )
    )
    .limit(1);

  if (!matched) {
    return { genericMessage };
  }

  const otp = generateSixDigitOtp();
  const codeHash = hashToken(otp);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await withOrgTransaction(org.id, async (tx) => {
    await tx.insert(schema.portalVerifications).values({
      organizationId: org.id,
      orderId: matched.order.id,
      email: normalizedEmail,
      orderNumber: normalizedOrderNumber,
      codeHash,
      expiresAt,
    });

    await tx.insert(schema.outboxEvents).values({
      organizationId: org.id,
      eventType: "PORTAL_OTP_CODE",
      recipientEmail: normalizedEmail,
      subject: `[${org.name}] Votre code de vérification SAV`,
      payloadJson: {
        orderNumber: normalizedOrderNumber,
        otpCode: otp,
        expiresAt: expiresAt.toISOString(),
      },
    });
  });

  // Fail closed in production so order existence & OTP are never leaked
  const allowDebugOtp =
    process.env.VITEST === "true" ||
    (process.env.NODE_ENV !== "production" && process.env.ENABLE_DEMO_LOGIN === "true");

  return allowDebugOtp ? { genericMessage, debugOtp: otp } : { genericMessage };
}

export async function confirmOrderVerificationOtp(params: {
  orgSlug: string;
  orderNumber: string;
  email: string;
  code: string;
}): Promise<{
  orderToken: string;
  orderId: string;
  organizationId: string;
} | null> {
  const db = await ensureDbReady();
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedOrderNumber = params.orderNumber.trim().replace(/^#/, "").toUpperCase();
  const submittedHash = hashToken(params.code.trim());

  const [org] = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.slug, params.orgSlug))
    .limit(1);
  if (!org) return null;

  return withOrgTransaction(org.id, async (tx) => {
    const now = new Date();
    const [verification] = await tx
      .select()
      .from(schema.portalVerifications)
      .where(
        and(
          eq(schema.portalVerifications.organizationId, org.id),
          eq(schema.portalVerifications.email, normalizedEmail),
          eq(schema.portalVerifications.orderNumber, normalizedOrderNumber),
          isNull(schema.portalVerifications.verifiedAt),
          gt(schema.portalVerifications.expiresAt, now)
        )
      )
      .orderBy(desc(schema.portalVerifications.createdAt))
      .limit(1);

    if (!verification || !verification.orderId) return null;

    // Lock row to prevent concurrent brute-force past MAX_OTP_ATTEMPTS
    await tx.execute(
      sql`SELECT id FROM portal_verifications WHERE id = ${verification.id} FOR UPDATE`
    );

    const [fresh] = await tx
      .select()
      .from(schema.portalVerifications)
      .where(eq(schema.portalVerifications.id, verification.id))
      .limit(1);

    if (!fresh || fresh.verifiedAt || fresh.attempts >= MAX_OTP_ATTEMPTS) return null;

    if (!timingSafeHexEqual(fresh.codeHash, submittedHash)) {
      await tx
        .update(schema.portalVerifications)
        .set({ attempts: fresh.attempts + 1 })
        .where(eq(schema.portalVerifications.id, fresh.id));
      return null;
    }

    const orderToken = generateOpaqueToken(32);
    const tokenHash = hashToken(orderToken);

    await tx
      .update(schema.portalVerifications)
      .set({ verifiedAt: now })
      .where(eq(schema.portalVerifications.id, fresh.id));

    await tx.insert(schema.portalAccessTokens).values({
      organizationId: org.id,
      orderId: fresh.orderId!,
      email: normalizedEmail,
      scope: "ORDER_SUBMISSION",
      tokenHash,
      expiresAt: new Date(Date.now() + ORDER_SUBMISSION_TOKEN_TTL_MS),
    });

    return {
      orderToken,
      orderId: fresh.orderId!,
      organizationId: org.id,
    };
  });
}

export async function createClaimTrackingToken(params: {
  organizationId: string;
  claimId: string;
  orderId: string | null;
  email: string;
  tx?: Awaited<ReturnType<typeof ensureDbReady>>;
}): Promise<string> {
  const db = params.tx ?? (await ensureDbReady());
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  await db.insert(schema.portalAccessTokens).values({
    organizationId: params.organizationId,
    claimId: params.claimId,
    orderId: params.orderId,
    email: params.email.trim().toLowerCase(),
    scope: "CLAIM_TRACKING",
    tokenHash,
    expiresAt: new Date(Date.now() + CLAIM_TRACKING_TOKEN_TTL_MS),
  });
  return rawToken;
}

export async function verifyPortalToken(
  rawToken: string,
  expectedScope: "ORDER_SUBMISSION" | "CLAIM_TRACKING"
) {
  if (!rawToken) return null;
  const db = await ensureDbReady();
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const [tokenRow] = await db
    .select()
    .from(schema.portalAccessTokens)
    .where(
      and(
        eq(schema.portalAccessTokens.tokenHash, tokenHash),
        eq(schema.portalAccessTokens.scope, expectedScope),
        isNull(schema.portalAccessTokens.revokedAt),
        gt(schema.portalAccessTokens.expiresAt, now)
      )
    )
    .limit(1);

  return tokenRow ?? null;
}
