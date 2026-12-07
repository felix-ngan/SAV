import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { ensureDbReady } from "../db/client";
import * as schema from "../db/schema";
import { generateOpaqueToken, hashToken, verifyPassword } from "./password";
import { hasPermission, isStaffRole, type Permission, type StaffRole } from "@/domain/auth/rbac";
import { normalizeLocale } from "@/lib/i18n";
import type { Locale } from "@/lib/format";

export const SESSION_COOKIE_NAME = "sav_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface StaffSession {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  role: StaffRole;
  decisionCeiling: string | null;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationTimezone: string;
  organizationCurrency: string;
  organizationPlanTier: string;
  dualValidationThreshold: string;
  locale: Locale;
}

export async function authenticateStaffUser(email: string, password: string): Promise<{
  token: string;
  session: StaffSession;
} | null> {
  const db = await ensureDbReady();
  const normalizedEmail = email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, normalizedEmail))
    .limit(1);

  if (!user || !verifyPassword(password, user.passwordHash)) {
    return null;
  }

  const [membership] = await db
    .select({
      membership: schema.memberships,
      org: schema.organizations,
    })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.organizationId))
    .where(
      and(
        eq(schema.memberships.userId, user.id),
        eq(schema.memberships.status, "ACTIVE")
      )
    )
    .limit(1);

  if (!membership || !isStaffRole(membership.membership.role)) {
    return null;
  }

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const [createdSession] = await db
    .insert(schema.sessions)
    .values({
      organizationId: membership.org.id,
      userId: user.id,
      tokenHash,
      mfaVerifiedAt: user.mfaEnabled ? new Date() : null,
      expiresAt,
    })
    .returning();

  return {
    token: rawToken,
    session: {
      sessionId: createdSession.id,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: membership.membership.role,
      decisionCeiling: membership.membership.decisionCeiling,
      organizationId: membership.org.id,
      organizationName: membership.org.name,
      organizationSlug: membership.org.slug,
      organizationTimezone: membership.org.defaultTimezone,
      organizationCurrency: membership.org.defaultCurrency,
      organizationPlanTier: membership.org.planTier,
      dualValidationThreshold: membership.org.dualValidationThreshold,
      locale: normalizeLocale(membership.org.defaultLocale),
    },
  };
}

export async function getSessionFromToken(rawToken: string | undefined): Promise<StaffSession | null> {
  if (!rawToken) return null;
  const db = await ensureDbReady();
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const [row] = await db
    .select({
      session: schema.sessions,
      user: schema.users,
      membership: schema.memberships,
      org: schema.organizations,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(
      schema.memberships,
      and(
        eq(schema.memberships.userId, schema.sessions.userId),
        eq(schema.memberships.organizationId, schema.sessions.organizationId)
      )
    )
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.sessions.organizationId))
    .where(
      and(
        eq(schema.sessions.tokenHash, tokenHash),
        isNull(schema.sessions.revokedAt),
        gt(schema.sessions.expiresAt, now),
        eq(schema.memberships.status, "ACTIVE")
      )
    )
    .limit(1);

  if (!row || !isStaffRole(row.membership.role)) return null;

  return {
    sessionId: row.session.id,
    userId: row.user.id,
    email: row.user.email,
    fullName: row.user.fullName,
    role: row.membership.role,
    decisionCeiling: row.membership.decisionCeiling,
    organizationId: row.org.id,
    organizationName: row.org.name,
    organizationSlug: row.org.slug,
    organizationTimezone: row.org.defaultTimezone,
    organizationCurrency: row.org.defaultCurrency,
    organizationPlanTier: row.org.planTier,
    dualValidationThreshold: row.org.dualValidationThreshold,
    locale: normalizeLocale(row.org.defaultLocale),
  };
}

export async function getCurrentStaffSession(): Promise<StaffSession | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await getSessionFromToken(rawToken);
  if (!session) return null;
  const cookieLocale = cookieStore.get("sav_locale")?.value;
  if (cookieLocale) {
    session.locale = normalizeLocale(cookieLocale);
  }
  return session;
}

export async function revokeSessionByToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const db = await ensureDbReady();
  const tokenHash = hashToken(rawToken);
  await db
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(eq(schema.sessions.tokenHash, tokenHash));
}

export class AuthorizationError extends Error {
  constructor(
    public readonly statusCode: 401 | 403,
    message: string
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export async function requireStaffPermission(permission: Permission): Promise<StaffSession> {
  const session = await getCurrentStaffSession();
  if (!session) {
    throw new AuthorizationError(401, "Authentification requise.");
  }
  if (!hasPermission(session.role, permission)) {
    throw new AuthorizationError(403, `Action non autorisée pour le rôle ${session.role}.`);
  }
  return session;
}
