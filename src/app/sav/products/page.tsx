import { redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";
import { getOrganizationReport } from "@/domain/reports/service";
import { formatMoney } from "@/lib/format";
import { getDictionary } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function ProductsAndReportsPage() {
  const session = await getCurrentStaffSession();
  if (!session) redirect("/login");

  const report = await getOrganizationReport(session.organizationId);
  const dict = getDictionary(session.locale);

  return (
    <div className="flex flex-col gap-6">
      <header className="border-b border-outline-variant pb-5">
        <h1 className="font-headline text-headline-lg text-on-surface">
          {dict.nav.products} & Rapports SAV
        </h1>
        <p className="text-body-md text-on-surface-variant">
          Historique des dossiers par référence produit, indicateurs opérationnels et coûts enregistrés par devise.
        </p>
      </header>

      {/* Operational KPIs (Product Book p. 18) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5">
          <div className="text-body-sm text-on-surface-variant">Dossiers résolus tracés</div>
          <div className="font-headline text-headline-lg tabular-nums mt-1">
            {report.kpis.resolvedClaims} / {report.kpis.totalClaims}
          </div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5">
          <div className="text-body-sm text-on-surface-variant">1re réponse utile moyenne</div>
          <div className="font-headline text-headline-lg tabular-nums mt-1">
            {report.kpis.avgFirstResponseHours !== null
              ? `${report.kpis.avgFirstResponseHours} h`
              : "—"}
          </div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5">
          <div className="text-body-sm text-on-surface-variant">Complétude initiale</div>
          <div className="font-headline text-headline-lg tabular-nums mt-1">
            {report.kpis.initialCompletenessPercent} %
          </div>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-5">
          <div className="text-body-sm text-on-surface-variant">Taux de réouverture</div>
          <div className="font-headline text-headline-lg tabular-nums mt-1">
            {report.kpis.reopenRatePercent} %
          </div>
        </div>
      </section>

      {/* Currency-partitioned Costs (Product Book p. 8 & 11 — NEVER add different currencies) */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <div>
          <h2 className="font-headline text-title-lg text-on-surface">
            Coûts opérationnels par devise (sans conversion implicite)
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Les devises d’origine sont conservées séparément ; aucune addition inter-devises n’est effectuée.
          </p>
        </div>

        {report.costsByCurrency.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">Aucun coût enregistré pour le moment.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.costsByCurrency.map((bucket) => (
              <div
                key={bucket.currency}
                className="p-4 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-md text-primary font-semibold">
                    Devise : {bucket.currency}
                  </span>
                  <span className="font-mono text-headline-md tabular-nums">
                    {formatMoney(bucket.totalAmount, bucket.currency, session.locale)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-body-sm text-on-surface-variant">
                  <div>
                    Coût moyen / dossier :{" "}
                    <strong className="text-on-surface font-mono tabular-nums">
                      {formatMoney(bucket.averagePerClaim, bucket.currency, session.locale)}
                    </strong>
                  </div>
                  <div>
                    Dossiers concernés :{" "}
                    <strong className="text-on-surface font-mono tabular-nums">
                      {bucket.claimCount}
                    </strong>
                  </div>
                  <div>
                    Déclarés :{" "}
                    <strong className="text-on-surface font-mono tabular-nums">
                      {formatMoney(bucket.declaredTotal, bucket.currency, session.locale)}
                    </strong>
                  </div>
                  <div>
                    Calculés :{" "}
                    <strong className="text-on-surface font-mono tabular-nums">
                      {formatMoney(bucket.calculatedTotal, bucket.currency, session.locale)}
                    </strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Product Defect History */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <div>
          <h2 className="font-headline text-title-lg text-on-surface">
            Réclamations par référence produit
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            Un volume de dossiers signale une tendance à analyser ; il ne constitue pas à lui seul une preuve de causalité ni un rappel officiel.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-outline-variant text-label-md text-on-surface-variant">
                <th className="py-2.5 pr-4">Référence (SKU)</th>
                <th className="py-2.5 pr-4">Produit</th>
                <th className="py-2.5 pr-4">Dossiers</th>
                <th className="py-2.5 pr-4">Unités vendues / Taux</th>
                <th className="py-2.5">Motifs récurrents</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60 text-body-md">
              {report.products.map((p) => (
                <tr key={p.productId}>
                  <td className="py-3 pr-4 font-mono text-mono-md">{p.sku}</td>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-on-surface">{p.name}</div>
                    <div className="text-body-sm text-on-surface-variant">{p.category}</div>
                  </td>
                  <td className="py-3 pr-4 font-mono tabular-nums">
                    {p.claimCount}{" "}
                    <span className="text-body-sm text-on-surface-variant">
                      ({p.openCount} ouverts · {p.resolvedCount} résolus)
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono tabular-nums">
                    {p.unitsSoldPeriod !== null
                      ? `${p.unitsSoldPeriod} u. · ${p.claimRatePercent} %`
                      : "Dénominateur non renseigné"}
                  </td>
                  <td className="py-3 text-body-sm text-on-surface-variant">
                    {p.topMotifs.length > 0
                      ? p.topMotifs.map((m) => `${m.motif} (${m.count})`).join(" · ")
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
