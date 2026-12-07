"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  StatusBadge,
  claimStatusMeta,
  decisionStatusMeta,
  executionStatusMeta,
} from "@/components/ui/StatusBadge";
import { getDictionary } from "@/lib/i18n";
import { formatDateTimeWithTz, type Locale } from "@/lib/format";

export interface QueueRow {
  id: string;
  claimNumber: string;
  customerName: string;
  productName: string;
  sku: string;
  quantityClaimed: number;
  status: string;
  decisionStatus: string;
  executionStatus: string;
  claimCategory: string;
  priority: string;
  nextActor: string;
  nextAction: string;
  safetyFlag: boolean;
  fraudReviewFlag: boolean;
  assigneeName: string;
  createdAt: string;
  updatedAt: string;
}

export function QueueView({
  rows,
  locale,
  timeZone,
  canCreate,
}: {
  rows: QueueRow[];
  locale: Locale;
  timeZone: string;
  canCreate: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const [filter, setFilter] = useState<string>("OPEN");
  const [query, setQuery] = useState("");
  const [showModal, setShowModal] = useState(false);

  // Manual creation modal state
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [productNameFallback, setProductNameFallback] = useState("");
  const [manualOrderReference, setManualOrderReference] = useState("");
  const [defectMotif, setDefectMotif] = useState("");
  const [problemDescription, setProblemDescription] = useState("");
  const [safetyFlag, setSafetyFlag] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "OPEN" && r.status === "RESOLVED") return false;
      if (filter === "SAFETY" && !r.safetyFlag) return false;
      if (
        filter !== "ALL" &&
        filter !== "OPEN" &&
        filter !== "SAFETY" &&
        r.status !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.claimNumber.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q)
      );
    });
  }, [rows, filter, query]);

  const counts = useMemo(
    () => ({
      open: rows.filter((r) => r.status !== "RESOLVED").length,
      needsInfo: rows.filter((r) => r.status === "NEEDS_INFO").length,
      underReview: rows.filter((r) => r.status === "UNDER_REVIEW" || r.status === "SUBMITTED").length,
      inExecution: rows.filter((r) => r.status === "IN_EXECUTION").length,
      safety: rows.filter((r) => r.safetyFlag && r.status !== "RESOLVED").length,
    }),
    [rows]
  );

  async function handleManualCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/v1/claims", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
        body: JSON.stringify({
          customerName,
          customerEmail,
          productNameFallback,
          manualOrderReference,
          quantityClaimed: 1,
          claimCategory: safetyFlag ? "SAFETY_ESCALATION" : "COMMERCIAL_WARRANTY",
          defectMotif,
          problemDescription,
          safetyFlag,
        }),
      });
      const data = (await res.json()) as { claim?: { id: string }; error?: string };
      if (!res.ok || !data.claim) {
        setCreateError(data.error ?? "Impossible de créer le dossier.");
        setCreating(false);
        return;
      }
      setShowModal(false);
      router.push(`/sav/claims/${data.claim.id}`);
      router.refresh();
    } catch {
      setCreateError("Erreur réseau.");
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-outline-variant pb-5">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">
            {dict.nav.queue}
          </h1>
          <p className="text-body-md text-on-surface-variant">
            File de traitement structurée : statut dossier, décision et exécution suivis séparément.
          </p>
        </div>

        {canCreate ? (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            Nouveau dossier manuel
          </button>
        ) : null}
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: "Dossiers ouverts", value: counts.open, icon: "inbox", filterKey: "OPEN" },
          { label: "En examen / soumis", value: counts.underReview, icon: "hourglass_top", filterKey: "UNDER_REVIEW" },
          { label: "À compléter (client)", value: counts.needsInfo, icon: "pending_actions", filterKey: "NEEDS_INFO" },
          { label: "En exécution", value: counts.inExecution, icon: "local_shipping", filterKey: "IN_EXECUTION" },
          { label: "Alertes sécurité", value: counts.safety, icon: "warning", filterKey: "SAFETY" },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => setFilter(kpi.filterKey)}
            className={`text-left p-4 rounded-md border transition-colors ${
              filter === kpi.filterKey
                ? "bg-surface-container-lowest border-primary"
                : "bg-surface-container-lowest border-outline-variant hover:bg-surface-container-low"
            }`}
          >
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="text-body-sm">{kpi.label}</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {kpi.icon}
              </span>
            </div>
            <div className="font-headline text-headline-lg tabular-nums text-on-surface mt-1">
              {kpi.value}
            </div>
          </button>
        ))}
      </section>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "OPEN", label: "Ouverts" },
            { key: "ALL", label: "Tous" },
            { key: "SUBMITTED", label: "Soumis" },
            { key: "NEEDS_INFO", label: "À compléter" },
            { key: "UNDER_REVIEW", label: "En examen" },
            { key: "IN_EXECUTION", label: "En exécution" },
            { key: "RESOLVED", label: "Résolus" },
            { key: "DORMANT", label: "Dormants" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded text-label-md transition-colors ${
                filter === tab.key
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher dossier, client, SKU..."
          className="sm:w-72 px-3 py-2 rounded bg-surface-container-lowest border border-outline-variant text-body-md focus:border-primary focus:ring-1 focus:ring-primary"
        />
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-outline-variant bg-surface-container-low text-label-md text-on-surface-variant">
                <th className="py-3 px-4">Dossier</th>
                <th className="py-3 px-4">Client & Article</th>
                <th className="py-3 px-4">Statut dossier</th>
                <th className="py-3 px-4">Décision / Exécution</th>
                <th className="py-3 px-4">Prochaine action</th>
                <th className="py-3 px-4">Responsable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60 text-body-md">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-on-surface-variant">
                    Aucun dossier ne correspond à ce filtre.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const st = claimStatusMeta(row.status);
                  const dec = decisionStatusMeta(row.decisionStatus);
                  const exe = executionStatusMeta(row.executionStatus);
                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-surface-container-low/60 transition-colors"
                    >
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <Link
                          href={`/sav/claims/${row.id}`}
                          className="font-mono text-mono-md text-primary hover:underline font-medium tabular-nums"
                        >
                          {row.claimNumber}
                        </Link>
                        <div className="text-body-sm text-on-surface-variant tabular-nums">
                          {formatDateTimeWithTz(row.updatedAt, timeZone, locale)}
                        </div>
                        {row.safetyFlag ? (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-error-container text-on-error-container text-label-sm">
                            <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                              emergency
                            </span>
                            Sécurité produit
                          </span>
                        ) : null}
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <Link
                          href={`/sav/claims/${row.id}`}
                          className="font-medium text-on-surface hover:text-primary"
                        >
                          {row.customerName}
                        </Link>
                        <div className="text-body-sm text-on-surface-variant">
                          {row.productName} · <span className="font-mono">{row.sku}</span> (Qté {row.quantityClaimed})
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <StatusBadge
                          icon={st.icon}
                          variant={st.variant}
                          label={
                            dict.claimStatus[row.status as keyof typeof dict.claimStatus] ?? row.status
                          }
                        />
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="flex flex-col gap-1 items-start">
                          <StatusBadge
                            icon={dec.icon}
                            variant={dec.variant}
                            label={`Décision : ${dict.decisionStatus[row.decisionStatus as keyof typeof dict.decisionStatus] ?? row.decisionStatus}`}
                          />
                          <StatusBadge
                            icon={exe.icon}
                            variant={exe.variant}
                            label={`Exécution : ${dict.executionStatus[row.executionStatus as keyof typeof dict.executionStatus] ?? row.executionStatus}`}
                          />
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-xs">
                        <div className="text-label-md text-on-surface">
                          Acteur :{" "}
                          {dict.nextActor[row.nextActor as keyof typeof dict.nextActor] ?? row.nextActor}
                        </div>
                        <div className="text-body-sm text-on-surface-variant line-clamp-2">
                          {row.nextAction}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-body-sm text-on-surface">
                        {row.assigneeName}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showModal ? (
        <div className="fixed inset-0 bg-inverse-surface/40 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-md text-on-surface">
                Créer un dossier SAV manuel
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {createError ? (
              <div className="p-3 rounded bg-error-container text-on-error-container text-body-sm">
                {createError}
              </div>
            ) : null}

            <form onSubmit={handleManualCreate} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Nom du client"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
                <input
                  required
                  type="email"
                  placeholder="Email client"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Article concerné"
                  value={productNameFallback}
                  onChange={(e) => setProductNameFallback(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
                <input
                  placeholder="Réf. commande (optionnel)"
                  value={manualOrderReference}
                  onChange={(e) => setManualOrderReference(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                />
              </div>
              <input
                required
                placeholder="Motif du défaut"
                value={defectMotif}
                onChange={(e) => setDefectMotif(e.target.value)}
                className="px-3 py-2 rounded border border-outline-variant text-body-md"
              />
              <textarea
                required
                rows={3}
                placeholder="Description du problème..."
                value={problemDescription}
                onChange={(e) => setProblemDescription(e.target.value)}
                className="px-3 py-2 rounded border border-outline-variant text-body-md"
              />
              <label className="flex items-center gap-2 text-body-sm text-on-error-container">
                <input
                  type="checkbox"
                  checked={safetyFlag}
                  onChange={(e) => setSafetyFlag(e.target.checked)}
                />
                Signaler un risque de sécurité produit (escalade humaine)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded border border-outline-variant text-label-lg"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
                >
                  {creating ? "Création..." : "Créer le dossier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
