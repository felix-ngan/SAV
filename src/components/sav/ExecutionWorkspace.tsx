"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  StatusBadge,
  decisionStatusMeta,
  executionStatusMeta,
} from "@/components/ui/StatusBadge";
import { getDictionary } from "@/lib/i18n";
import { formatDateTimeWithTz, formatMoney, type Locale } from "@/lib/format";

export function ExecutionWorkspace({
  claim,
  latestDecision,
  actions,
  costs,
  userRole,
  defaultCurrency,
  locale,
  timeZone,
}: {
  claim: {
    id: string;
    status: string;
    decisionStatus: string;
    executionStatus: string;
    shippingAddressChanged: boolean;
    shippingAddressVerifiedAt: string | null;
  };
  latestDecision: {
    decisionType: string;
    outcome: string;
    amount: string | null;
    currency: string;
  } | null;
  actions: Array<{
    id: string;
    actionType: string;
    source: string;
    externalRef: string | null;
    proofSummary: string;
    trackingNumber: string | null;
    amount: string | null;
    currency: string | null;
    createdAt: string;
  }>;
  costs: Array<{
    id: string;
    costType: string;
    kind: string;
    amount: string;
    currency: string;
    note: string | null;
    createdAt: string;
  }>;
  userRole: string;
  defaultCurrency: string;
  locale: Locale;
  timeZone: string;
}) {
  const router = useRouter();
  const dict = getDictionary(locale);

  const [actionType, setActionType] = useState("REPLACEMENT_SHIPMENT");
  const [source, setSource] = useState<"AGENT_DECLARED" | "CONNECTOR_CONFIRMED">("AGENT_DECLARED");
  const [externalRef, setExternalRef] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [proofSummary, setProofSummary] = useState("");

  const [costType, setCostType] = useState("SHIPPING");
  const [costKind, setCostKind] = useState<"DECLARED" | "CALCULATED">("DECLARED");
  const [costAmount, setCostAmount] = useState("");
  const [costCurrency, setCostCurrency] = useState(defaultCurrency);
  const [costNote, setCostNote] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canRecord = userRole !== "VIEWER";
  const canResolve = userRole === "OWNER" || userRole === "SAV_MANAGER" || userRole === "AGENT";
  const decMeta = decisionStatusMeta(claim.decisionStatus);
  const exeMeta = executionStatusMeta(claim.executionStatus);

  async function recordEvent(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/v1/claims/${claim.id}/resolution-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "RECORD_EVENT",
        actionType,
        source,
        externalRef: externalRef.trim() || null,
        trackingNumber: trackingNumber.trim() || null,
        proofSummary,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Impossible d'enregistrer l'étape.");
      return;
    }
    setExternalRef("");
    setTrackingNumber("");
    setProofSummary("");
    router.refresh();
  }

  async function handleResolve() {
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/v1/claims/${claim.id}/resolution-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "RESOLVE" }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Clôture impossible.");
      return;
    }
    router.refresh();
  }

  async function flagAddressChange() {
    setBusy(true);
    await fetch(`/api/v1/claims/${claim.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "FLAG_ADDRESS_CHANGE" }),
    });
    setBusy(false);
    router.refresh();
  }

  async function recordCost(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/v1/claims/${claim.id}/costs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        costType,
        kind: costKind,
        amount: Number.parseFloat(costAmount),
        currency: costCurrency,
        note: costNote,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Impossible d'enregistrer le coût.");
      return;
    }
    setCostAmount("");
    setCostNote("");
    router.refresh();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div className="lg:col-span-2 flex flex-col gap-6">
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">
                Exécution externe confirmée (séparée de la décision)
              </h2>
              <p className="text-body-sm text-on-surface-variant">
                Une décision acceptée ne peut jamais apparaître comme résolue ou remboursée sans preuve d’exécution enregistrée (SAV-06).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                icon={decMeta.icon}
                variant={decMeta.variant}
                label={`Décision : ${dict.decisionStatus[claim.decisionStatus as keyof typeof dict.decisionStatus] ?? claim.decisionStatus}`}
              />
              <StatusBadge
                icon={exeMeta.icon}
                variant={exeMeta.variant}
                label={`Exécution : ${dict.executionStatus[claim.executionStatus as keyof typeof dict.executionStatus] ?? claim.executionStatus}`}
              />
            </div>
          </div>

          {latestDecision ? (
            <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-sm flex flex-wrap items-center justify-between gap-2">
              <span>
                Solution approuvée :{" "}
                <strong>
                  {dict.decisionType[latestDecision.decisionType as keyof typeof dict.decisionType]}
                </strong>{" "}
                ({formatMoney(latestDecision.amount, latestDecision.currency, locale)})
              </span>
              {canResolve && claim.status !== "RESOLVED" ? (
                <div className="flex items-center gap-2">
                  {latestDecision.decisionType === "REPLACEMENT" && !claim.shippingAddressChanged ? (
                    <button
                      type="button"
                      onClick={() => void flagAddressChange()}
                      className="px-3 py-1.5 rounded border border-outline-variant text-label-md hover:bg-surface-container"
                    >
                      Signaler changement d’adresse
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolve()}
                    className="px-4 py-1.5 rounded bg-secondary text-on-secondary hover:opacity-95 text-label-md"
                  >
                    Clôturer comme résolu
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="p-3 rounded bg-warning-container text-on-warning-container text-body-sm">
              Aucune décision finale n’a encore été enregistrée. Passez par l’onglet « 2. Décision » avant de clôturer.
            </div>
          )}

          {claim.shippingAddressChanged && !claim.shippingAddressVerifiedAt ? (
            <div className="p-3 rounded bg-error-container text-on-error-container text-body-sm">
              <strong>Contrôle sécurité actif :</strong> l’adresse de livraison a changé après approbation du remplacement. Enregistrez une étape « Vérification changement d’adresse » avant toute expédition.
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="p-3 rounded bg-error-container text-on-error-container text-body-sm"
            >
              {error}
            </div>
          ) : null}

          {canRecord ? (
            <form onSubmit={recordEvent} className="pt-2 border-t border-outline-variant flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-label-md text-on-surface">Étape d’exécution</label>
                  <select
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-body-md"
                  >
                    <option value="RETURN_AUTHORIZATION">Autorisation de retour (RMA)</option>
                    <option value="RECEIPT">Réception colis entrepôt</option>
                    <option value="DIAGNOSTIC">Diagnostic atelier / défaut confirmé</option>
                    <option value="REPAIR_INTERVENTION">Intervention réparation terminée</option>
                    <option value="REPLACEMENT_SHIPMENT">Expédition remplacement</option>
                    <option value="REFUND_EXECUTION">Référence de remboursement exécuté</option>
                    <option value="ADDRESS_CHANGE_VERIFICATION">
                      Vérification changement d’adresse
                    </option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-label-md text-on-surface">Origine de la preuve</label>
                  <select
                    value={source}
                    onChange={(e) =>
                      setSource(e.target.value as "AGENT_DECLARED" | "CONNECTOR_CONFIRMED")
                    }
                    className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-body-md"
                  >
                    <option value="AGENT_DECLARED">Déclaré par un agent</option>
                    <option value="CONNECTOR_CONFIRMED">Confirmé par un connecteur</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  placeholder="Référence externe unique (ex. re_3Q9..., RMA-2026...)"
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                />
                <input
                  placeholder="Numéro de suivi transporteur (optionnel)"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                />
              </div>

              <textarea
                required
                rows={2}
                value={proofSummary}
                onChange={(e) => setProofSummary(e.target.value)}
                placeholder="Résumé vérifiable de l'exécution (ex. Colis expédié depuis Lyon, référence Stripe vérifiée...)"
                className="px-3 py-2 rounded border border-outline-variant text-body-md"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
                >
                  Enregistrer l’étape d’exécution
                </button>
              </div>
            </form>
          ) : null}
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <h2 className="font-headline text-title-lg text-on-surface">
            Journal des preuves d’exécution ({actions.length})
          </h2>
          {actions.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">
              Aucune preuve d’exécution enregistrée.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {actions.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-mono-md text-on-surface">{a.actionType}</span>
                    <span
                      className={`px-2 py-0.5 rounded-sm text-label-sm ${
                        a.source === "CONNECTOR_CONFIRMED"
                          ? "bg-secondary-container text-on-secondary-container"
                          : "bg-surface-container-high text-on-surface"
                      }`}
                    >
                      {dict.source[a.source as keyof typeof dict.source] ?? a.source}
                    </span>
                  </div>
                  <p className="text-body-md text-on-surface">{a.proofSummary}</p>
                  <div className="flex flex-wrap gap-4 text-body-sm text-on-surface-variant font-mono tabular-nums">
                    {a.externalRef ? <span>Réf : {a.externalRef}</span> : null}
                    {a.trackingNumber ? <span>Suivi : {a.trackingNumber}</span> : null}
                    <span>{formatDateTimeWithTz(a.createdAt, timeZone, locale)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Operational Costs (Product Book p. 11) */}
      <aside className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
        <div>
          <h2 className="font-headline text-title-lg text-on-surface">Coûts opérationnels</h2>
          <p className="text-body-sm text-on-surface-variant">
            Transport, pièces, main-d’œuvre, remplacement et remboursement distingués.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          {costs.length === 0 ? (
            <p className="text-body-sm text-on-surface-variant">Aucun coût saisi.</p>
          ) : (
            costs.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded bg-surface-container-low border border-outline-variant flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-label-md text-on-surface">
                    {dict.costType[c.costType as keyof typeof dict.costType] ?? c.costType}
                  </div>
                  <div className="text-body-sm text-on-surface-variant">
                    {c.kind === "CALCULATED" ? "Calculé" : "Déclaré"}
                    {c.note ? ` · ${c.note}` : ""}
                  </div>
                </div>
                <span className="font-mono text-mono-md tabular-nums">
                  {formatMoney(c.amount, c.currency, locale)}
                </span>
              </div>
            ))
          )}
        </div>

        {canRecord ? (
          <form onSubmit={recordCost} className="pt-3 border-t border-outline-variant flex flex-col gap-3">
            <select
              value={costType}
              onChange={(e) => setCostType(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            >
              <option value="SHIPPING">Transport</option>
              <option value="PARTS">Pièces</option>
              <option value="LABOR_ESTIMATED">Main-d’œuvre estimée</option>
              <option value="REPLACEMENT">Coût remplacement</option>
              <option value="REFUNDED">Montant remboursé</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                type="number"
                step="0.01"
                min="0"
                placeholder="Montant"
                value={costAmount}
                onChange={(e) => setCostAmount(e.target.value)}
                className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-sm"
              />
              <select
                value={costCurrency}
                onChange={(e) => setCostCurrency(e.target.value)}
                className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest font-mono text-mono-sm"
              >
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
                <option value="GBP">GBP</option>
              </select>
            </div>
            <select
              value={costKind}
              onChange={(e) => setCostKind(e.target.value as "DECLARED" | "CALCULATED")}
              className="px-3 py-2 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            >
              <option value="DECLARED">Montant déclaré</option>
              <option value="CALCULATED">Montant calculé</option>
            </select>
            <input
              placeholder="Note (ex. Colissimo retour)"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
              className="px-3 py-2 rounded border border-outline-variant text-body-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 rounded bg-surface-container-lowest border border-primary text-primary hover:bg-surface-container-low text-label-md"
            >
              Ajouter ce coût
            </button>
          </form>
        ) : null}
      </aside>
    </div>
  );
}
