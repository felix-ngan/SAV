import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";

export interface CurrencyCostBucket {
  currency: string;
  totalAmount: number;
  claimCount: number;
  averagePerClaim: number;
  byCostType: Record<string, number>;
  declaredTotal: number;
  calculatedTotal: number;
}

export interface ProductReportRow {
  productId: string;
  sku: string;
  name: string;
  category: string;
  unitsSoldPeriod: number | null;
  claimCount: number;
  claimRatePercent: number | null;
  topMotifs: Array<{ motif: string; count: number }>;
  openCount: number;
  resolvedCount: number;
}

/**
 * Product Book p. 8, 11 & 18:
 * Operational costs are strictly partitioned by currency (never summing EUR + USD).
 * Product defect signals include units sold denominator when known, never claiming causality.
 */
export async function getOrganizationReport(organizationId: string) {
  const db = await ensureDbReady();

  const [claims, items, products, costs] = await Promise.all([
    db.select().from(schema.claims).where(eq(schema.claims.organizationId, organizationId)),
    db.select().from(schema.claimItems).where(eq(schema.claimItems.organizationId, organizationId)),
    db.select().from(schema.products).where(eq(schema.products.organizationId, organizationId)),
    db.select().from(schema.claimCosts).where(eq(schema.claimCosts.organizationId, organizationId)),
  ]);

  const claimById = new Map(claims.map((c) => [c.id, c]));

  // KPIs from Product Book p. 18
  const responseMinutes: number[] = [];
  const resolutionMinutes: number[] = [];
  let resolvedCount = 0;
  let reopenedCount = 0;
  let completeAtSubmissionCount = 0;

  for (const c of claims) {
    if (c.firstUsefulResponseAt) {
      responseMinutes.push(
        Math.max(0, (c.firstUsefulResponseAt.getTime() - c.createdAt.getTime()) / 60_000)
      );
    }
    if (c.resolvedAt) {
      resolvedCount += 1;
      resolutionMinutes.push(
        Math.max(0, (c.resolvedAt.getTime() - c.createdAt.getTime()) / 60_000)
      );
    }
    if (c.reopenedCount > 0) reopenedCount += 1;
    if (!c.requiredProofRequested) completeAtSubmissionCount += 1;
  }

  const avgFirstResponseHours =
    responseMinutes.length > 0
      ? Number((responseMinutes.reduce((a, b) => a + b, 0) / responseMinutes.length / 60).toFixed(1))
      : null;

  const avgResolutionHours =
    resolutionMinutes.length > 0
      ? Number((resolutionMinutes.reduce((a, b) => a + b, 0) / resolutionMinutes.length / 60).toFixed(1))
      : null;

  const reopenRatePercent =
    resolvedCount > 0 ? Number(((reopenedCount / resolvedCount) * 100).toFixed(1)) : 0;

  const initialCompletenessPercent =
    claims.length > 0 ? Number(((completeAtSubmissionCount / claims.length) * 100).toFixed(1)) : 100;

  // Costs strictly grouped by currency (Review Focus #3)
  const currencyMap = new Map<
    string,
    {
      total: number;
      claimIds: Set<string>;
      byCostType: Record<string, number>;
      declaredTotal: number;
      calculatedTotal: number;
    }
  >();

  for (const cost of costs) {
    const cur = cost.currency.toUpperCase();
    const amount = Number.parseFloat(cost.amount);
    if (!Number.isFinite(amount)) continue;

    let bucket = currencyMap.get(cur);
    if (!bucket) {
      bucket = {
        total: 0,
        claimIds: new Set<string>(),
        byCostType: {},
        declaredTotal: 0,
        calculatedTotal: 0,
      };
      currencyMap.set(cur, bucket);
    }

    bucket.total += amount;
    bucket.claimIds.add(cost.claimId);
    bucket.byCostType[cost.costType] = (bucket.byCostType[cost.costType] ?? 0) + amount;
    if (cost.kind === "CALCULATED") {
      bucket.calculatedTotal += amount;
    } else {
      bucket.declaredTotal += amount;
    }
  }

  const costsByCurrency: CurrencyCostBucket[] = Array.from(currencyMap.entries()).map(
    ([currency, bucket]) => ({
      currency,
      totalAmount: Number(bucket.total.toFixed(2)),
      claimCount: bucket.claimIds.size,
      averagePerClaim:
        bucket.claimIds.size > 0
          ? Number((bucket.total / bucket.claimIds.size).toFixed(2))
          : 0,
      byCostType: Object.fromEntries(
        Object.entries(bucket.byCostType).map(([k, v]) => [k, Number(v.toFixed(2))])
      ),
      declaredTotal: Number(bucket.declaredTotal.toFixed(2)),
      calculatedTotal: Number(bucket.calculatedTotal.toFixed(2)),
    })
  );

  // Per-product stats
  const productRows: ProductReportRow[] = products.map((product) => {
    const linkedItems = items.filter((it) => it.productId === product.id);
    const linkedClaimIds = Array.from(new Set(linkedItems.map((it) => it.claimId)));
    const linkedClaims = linkedClaimIds
      .map((id) => claimById.get(id))
      .filter((c): c is typeof schema.claims.$inferSelect => Boolean(c));

    const motifCounts = new Map<string, number>();
    let openCount = 0;
    let prodResolved = 0;
    for (const c of linkedClaims) {
      motifCounts.set(c.defectMotif, (motifCounts.get(c.defectMotif) ?? 0) + 1);
      if (c.status === "RESOLVED") prodResolved += 1;
      else openCount += 1;
    }

    const topMotifs = Array.from(motifCounts.entries())
      .map(([motif, count]) => ({ motif, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    const claimRatePercent =
      product.unitsSoldPeriod && product.unitsSoldPeriod > 0
        ? Number(((linkedClaims.length / product.unitsSoldPeriod) * 100).toFixed(2))
        : null;

    return {
      productId: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category,
      unitsSoldPeriod: product.unitsSoldPeriod,
      claimCount: linkedClaims.length,
      claimRatePercent,
      topMotifs,
      openCount,
      resolvedCount: prodResolved,
    };
  });

  return {
    kpis: {
      totalClaims: claims.length,
      resolvedClaims: resolvedCount,
      openClaims: claims.length - resolvedCount,
      avgFirstResponseHours,
      avgResolutionHours,
      reopenRatePercent,
      initialCompletenessPercent,
    },
    costsByCurrency,
    products: productRows.sort((a, b) => b.claimCount - a.claimCount),
  };
}
