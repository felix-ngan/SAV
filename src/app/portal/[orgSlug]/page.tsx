import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { PortalWizard } from "@/components/portal/PortalWizard";

export const dynamic = "force-dynamic";

export default async function ClientPortalPage(context: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await context.params;
  const db = await ensureDbReady();
  const [org] = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.slug, orgSlug))
    .limit(1);

  if (!org) {
    notFound();
  }

  return (
    <PortalWizard
      org={{
        name: org.name,
        slug: org.slug,
        indicativeSlaHours: org.indicativeSlaHours,
        defaultCurrency: org.defaultCurrency,
      }}
    />
  );
}
