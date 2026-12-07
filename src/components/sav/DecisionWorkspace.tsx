"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { StatusBadge, decisionStatusMeta } from "@/components/ui/StatusBadge";
import { getDictionary } from "@/lib/i18n";
import { formatDateTimeWithTz, formatMoney, type Locale } from "@/lib/format";

interface DecisionRow {
  id: string;
  versionNo: number;
  decisionType: string;
  outcome: string;
  amount: string | null;
  currency: string;
  justification: string;
  elementsExamined: string;
  approvalState: string;
  decidedByName: string;
  secondApproverName: string | null;
  replacesDecisionId: string | null;
  createdAt: string;
}

export function DecisionWorkspace({
  claim,
  assessment,
  decisions,
  userRole,
  decisionCeiling,
  dualValidationThreshold,
  defaultCurrency,
  locale,
  timeZone,
}: {
  claim: { id: string; version: number; decisionStatus: string; executionStatus: string };
  assessment: {
    commercialWarrantyExpired: boolean;
    legalWarrantyNote: string;
    summary: string;
  } | null;
  decisions: DecisionRow[];
  userRole: string;
  decisionCeiling: string | null;
  dualValidationThreshold: string;
  defaultCurrency: string;
  locale: Locale;
  timeZone: string;
}) {
  const router = useRouter();
  const dict = getDictionary(locale);

  const [decisionType, setDecisionType] = useState("REPLACEMENT");
  const [outcome, setOutcome] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [amount, setAmount] = useState("149.00");
  const [currency, setCurrency] = useState(defaultCurrency);
  const [justification, setJustification] = useState("");
  const [elementsExamined, setElementsExamined] = useState(
    "Photo preuve scannée saine + facture commande + contrôle politique versionnée"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDecide = userRole === "OWNER" || userRole === "SAV_MANAGER" || userRole === "AGENT";
  const canSecondApprove = userRole === "OWNER" || userRole === "SAV_MANAGER";
  const pendingDecision = decisions.find((d) => d.approvalState === "PENDING_SECOND_APPROVAL");
  const decMeta = decisionStatusMeta(claim.decisionStatus);

  async function submitDecision(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const parsedAmount = amount.trim() ? Number.parseFloat(amount) : null;
    const res = await fetch(`/api/v1/claims/${claim.id}/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expectedVersion: claim.version,
        decisionType,
        outcome: decisionType === "REJECT" ? "REJECTED" : outcome,
        amount: parsedAmount,
        currency,
        justification,
        elementsExamined,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Impossible d'enregistrer la décision.");
      return;
    }
    setJustification("");
    router.refresh();
  }

  async function handleSecondApprove(decisionId: string) {
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/v1/claims/${claim.id}/decisions/${decisionId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedVersion: claim.version }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Seconde validation refusée.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 flex flex-col gap-6">
        {/* Legal / Commercial Policy Assessment Banner (SAV-03) */}
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-title-lg text-on-surface">
              Évaluation garantie commerciale & droits légaux
            </h2>
            <StatusBadge
              icon={decMeta.icon}
              variant={decMeta.variant}
              label={
                dict.decisionStatus[claim.decisionStatus as keyof typeof dict.decisionStatus] ??
                claim.decisionStatus
              }
            />
          </div>
          {assessment ? (
            <>
              <p className="text-body-md text-on-surface">{assessment.summary}</p>
              <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-sm text-on-surface-variant">
                <strong className="text-on-surface">Rappel juridique (SAV-03) :</strong>{" "}
                {assessment.legalWarrantyNote}
              </div>
            </>
          ) : (
            <p className="text-body-sm text-on-surface-variant">
              Évaluation manuelle requise (commande en revue manuelle). La garantie légale et la garantie commerciale restent évaluées séparément par un humain.
            </p>
          )}
        </section>

        {pendingDecision ? (
          <section className="bg-warning-container border border-warning/30 rounded-md p-6 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-title-lg text-on-warning-container">
                  Double validation requise (v{pendingDecision.versionNo})
                </h2>
                <p className="text-body-sm text-on-warning-container">
                  Proposée par {pendingDecision.decidedByName} —{" "}
                  {dict.decisionType[pendingDecision.decisionType as keyof typeof dict.decisionType]}{" "}
                  ({formatMoney(pendingDecision.amount, pendingDecision.currency, locale)}). Seuil
                  organisation : {formatMoney(dualValidationThreshold, defaultCurrency, locale)}.
                </p>
              </div>
              {canSecondApprove ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSecondApprove(pendingDecision.id)}
                  className="px-4 py-2 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg shrink-0"
                >
                  Approuver (2e validation)
                </button>
              ) : (
                <span className="text-label-md text-on-warning-container">
                  En attente d’un Responsable SAV / Propriétaire
                </span>
              )}
            </div>
            <p className="text-body-md text-on-warning-container">
              Motif : « {pendingDecision.justification} »
            </p>
          </section>
        ) : null}

        {canDecide ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">
                {decisions.length > 0
                  ? "Enregistrer une nouvelle décision (historique conservé)"
                  : "Enregistrer une décision humaine motivée"}
              </h2>
              <p className="text-body-sm text-on-surface-variant">
                Verrouillage optimiste actif (v{claim.version}) · Plafond de votre rôle :{" "}
                {decisionCeiling
                  ? formatMoney(decisionCeiling, defaultCurrency, locale)
                  : "Illimité"}{" "}
                · Double validation au-delà de{" "}
                {formatMoney(dualValidationThreshold, defaultCurrency, locale)}.
              </p>
            </div>

            {error ? (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-body-sm"
              >
                {error}
              </div>
            ) : null}

            <form onSubmit={submitDecision} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-label-md text-on-surface">Solution</label>
                  <select
                    value={decisionType}
                    onChange={(e) => {
                      setDecisionType(e.target.value);
                      if (e.target.value === "REJECT") setOutcome("REJECTED");
                      else setOutcome("APPROVED");
                    }}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-body-md"
                  >
                    <option value="REPLACEMENT">Remplacement</option>
                    <option value="REFUND">Remboursement</option>
                    <option value="REPAIR">Réparation</option>
                    <option value="GOODWILL">Geste commercial</option>
                    <option value="PAID_REPAIR_QUOTE">Devis réparation payante</option>
                    <option value="REJECT">Refus motivé</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-label-md text-on-surface">Montant engagé</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-label-md text-on-surface">Devise</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest font-mono text-mono-md"
                  >
                    <option value="EUR">EUR</option>
                    <option value="USD">USD</option>
                    <option value="GBP">GBP</option>
                    <option value="CHF">CHF</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-label-md text-on-surface">Éléments examinés</label>
                <input
                  required
                  value={elementsExamined}
                  onChange={(e) => setElementsExamined(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-label-md text-on-surface">
                  Justification de la décision
                </label>
                <textarea
                  required
                  rows={3}
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Expliquez les raisons factuelles de l'acceptation, du geste ou du refus..."
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
                >
                  {busy ? "Validation..." : "Enregistrer la décision"}
                </button>
              </div>
            </form>
          </section>
        ) : null}
      </div>

      {/* Right Column: Decision Version History (SAV-08) */}
      <aside className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <h2 className="font-headline text-title-lg text-on-surface">
          Historique des décisions ({decisions.length})
        </h2>
        {decisions.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">
            Aucune décision enregistrée pour le moment.
          </p>
        ) : (
          <ol className="flex flex-col gap-4">
            {decisions.map((d) => (
              <li
                key={d.id}
                className="p-3.5 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-mono-sm text-primary">
                    v{d.versionNo} ·{" "}
                    {dict.decisionType[d.decisionType as keyof typeof dict.decisionType] ??
                      d.decisionType}
                  </span>
                  <span className="font-mono text-mono-sm tabular-nums">
                    {formatMoney(d.amount, d.currency, locale)}
                  </span>
                </div>
                <p className="text-body-sm text-on-surface">{d.justification}</p>
                <div className="text-body-sm text-on-surface-variant">
                  Auteur : {d.decidedByName}
                  {d.secondApproverName ? ` · 2e approbateur : ${d.secondApproverName}` : ""}
                </div>
                <div className="text-body-sm text-on-surface-variant tabular-nums">
                  {formatDateTimeWithTz(d.createdAt, timeZone, locale)}
                </div>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}
