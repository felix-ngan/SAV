import React from "react";
import Link from "next/link";
import { StatusBadge, claimStatusMeta } from "@/components/ui/StatusBadge";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/format";

export function DossierHeader({
  claimId,
  claimNumber,
  customerName,
  productName,
  status,
  safetyFlag,
  activeTab,
  locale,
}: {
  claimId: string;
  claimNumber: string;
  customerName: string;
  productName: string;
  status: string;
  safetyFlag: boolean;
  activeTab: "dossier" | "decision" | "execution";
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const st = claimStatusMeta(status);

  return (
    <header className="flex flex-col gap-4 border-b border-outline-variant pb-5">
      <div className="flex items-center gap-2 text-body-sm text-on-surface-variant">
        <Link href="/sav" className="hover:text-on-surface inline-flex items-center gap-1">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            arrow_back
          </span>
          {dict.nav.queue}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono text-mono-md text-on-surface tabular-nums">
          {claimNumber}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-headline text-headline-lg text-on-surface">
            {customerName} — {productName}
          </h1>
          <StatusBadge
            icon={st.icon}
            variant={st.variant}
            label={dict.claimStatus[status as keyof typeof dict.claimStatus] ?? status}
          />
          {safetyFlag ? (
            <StatusBadge
              icon="emergency"
              variant="error"
              label="Escalade sécurité produit"
            />
          ) : null}
        </div>

        {activeTab !== "decision" ? (
          <Link
            href={`/sav/claims/${claimId}/decision`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary hover:bg-primary-container transition-colors duration-state-change shrink-0 font-body text-label-lg"
          >
            Statuer sur la décision
          </Link>
        ) : (
          <Link
            href={`/sav/claims/${claimId}/execution`}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-tertiary text-on-tertiary hover:bg-tertiary-container transition-colors duration-state-change shrink-0 font-body text-label-lg"
          >
            Suivre l’exécution
          </Link>
        )}
      </div>

      <nav aria-label="Étapes du dossier" className="flex flex-wrap items-center gap-2 pt-1">
        <Link
          href={`/sav/claims/${claimId}`}
          className={`px-3 py-1.5 rounded font-body text-label-md transition-colors ${
            activeTab === "dossier"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
          }`}
        >
          {dict.tabs.dossier}
        </Link>
        <Link
          href={`/sav/claims/${claimId}/decision`}
          className={`px-3 py-1.5 rounded font-body text-label-md transition-colors ${
            activeTab === "decision"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
          }`}
        >
          {dict.tabs.decision}
        </Link>
        <Link
          href={`/sav/claims/${claimId}/execution`}
          className={`px-3 py-1.5 rounded font-body text-label-md transition-colors ${
            activeTab === "execution"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
          }`}
        >
          {dict.tabs.execution}
        </Link>
      </nav>
    </header>
  );
}
