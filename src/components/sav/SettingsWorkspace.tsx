"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatBytes, formatDateTimeWithTz, type Locale } from "@/lib/format";

interface SettingsPayload {
  organization: {
    id: string;
    name: string;
    slug: string;
    planTier: string;
    quotaExtensionApproved: boolean;
    retentionDays: number;
    dualValidationThreshold: string;
    indicativeSlaHours: number;
    defaultCurrency: string;
  };
  policies: Array<{
    id: string;
    versionLabel: string;
    name: string;
    category: string;
    countryCode: string;
    commercialDurationMonths: number;
    legalWarrantyNote: string;
    isActive: boolean;
    lockedAt: string | null;
  }>;
  members: Array<{
    membershipId: string;
    fullName: string;
    email: string;
    role: string;
    decisionCeiling: string | null;
    mfaEnabled: boolean;
  }>;
  connections: Array<{
    id: string;
    provider: string;
    status: string;
    storeDomain: string | null;
    lastSyncAt: string | null;
    lastError: string | null;
  }>;
  recentIntegrationEvents: Array<{
    id: string;
    provider: string;
    externalEventId: string;
    topic: string;
    status: string;
    processedAt: string;
  }>;
  outbox: Array<{
    id: string;
    eventType: string;
    recipientEmail: string | null;
    status: string;
    attempts: number;
    lastError: string | null;
    createdAt: string;
  }>;
  quotas: {
    plan: {
      tier: string;
      label: string;
      monthlyPriceUsd: number;
      maxAgents: number;
      maxNewClaimsPerMonth: number;
      maxStorageGb: number;
    };
    newClaimsThisMonth: number;
    activeAgents: number;
    storageUsedBytes: number;
    warningThresholdReached: boolean;
    newClaimBlocked: boolean;
  } | null;
}

const SAMPLE_CSV = `external_order_id,order_number,customer_email,customer_name,sku,product_name,quantity,unit_price,currency,country_of_sale,purchased_at,delivered_at
csv_5010,CMD-5010,sophie.blanc@example.fr,Sophie Blanc,LTB-042,Lampe de table Brass,1,149.00,EUR,FR,2026-11-20T10:00:00Z,2026-11-24T14:00:00Z
csv_5011,CMD-5011,hugo.lefevre@example.fr,Hugo Lefèvre,CRF-108,Carafe Thermique Céramique,2,59.00,EUR,FR,2026-11-22T09:15:00Z,2026-11-26T11:30:00Z`;

export function SettingsWorkspace({
  userRole,
  organizationSlug,
  timeZone,
  locale,
}: {
  userRole: string;
  organizationSlug: string;
  timeZone: string;
  locale: Locale;
}) {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [tab, setTab] = useState<
    "POLICIES" | "TEAM" | "INTEGRATIONS" | "DATA" | "BILLING" | "OUTBOX"
  >("POLICIES");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Policy form
  const [policyName, setPolicyName] = useState("");
  const [policyVersion, setPolicyVersion] = useState("v2.2");
  const [policyMonths, setPolicyMonths] = useState(24);
  const [policyNote, setPolicyNote] = useState(
    "La garantie légale de conformité reste distincte et ne peut être réduite par la garantie commerciale."
  );

  // CSV import state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvResult, setCsvResult] = useState<string | null>(null);

  // Retention / Purge state
  const [purgeResult, setPurgeResult] = useState<string | null>(null);

  const canManage = userRole === "OWNER" || userRole === "SAV_MANAGER";
  const canBilling = userRole === "OWNER";

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/settings");
    if (res.ok) {
      setData((await res.json()) as SettingsPayload);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function patchSettings(payload: Record<string, unknown>, okMessage: string) {
    setBusy(true);
    setNotice(null);
    const res = await fetch("/api/v1/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setNotice(body.error ?? "Action non autorisée.");
    } else {
      setNotice(okMessage);
      await load();
    }
  }

  async function handleCsv(mode: "PREVIEW" | "COMMIT") {
    setBusy(true);
    setCsvResult(null);
    const res = await fetch("/api/v1/integrations/csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, csvText }),
    });
    const body = (await res.json()) as {
      preview?: { validRows: unknown[]; errors: Array<{ rowNumber: number; message: string }> };
      importedOrders?: number;
      skippedOrders?: number;
      error?: string;
    };
    setBusy(false);
    if (!res.ok) {
      setCsvResult(body.error ?? "Erreur CSV.");
      return;
    }
    if (mode === "PREVIEW") {
      setCsvResult(
        `Prévisualisation : ${body.preview?.validRows.length ?? 0} ligne(s) valide(s), ${body.preview?.errors.length ?? 0} erreur(s).`
      );
    } else {
      setCsvResult(
        `Import terminé : ${body.importedOrders ?? 0} commande(s) importée(s), ${body.skippedOrders ?? 0} déjà existante(s).`
      );
      await load();
    }
  }

  async function simulateShopifyWebhook(eventId: string) {
    setBusy(true);
    setNotice(null);
    const res = await fetch(`/api/v1/integrations/shopify/webhook?org=${organizationSlug}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Topic": "orders/create",
        "X-Shopify-Webhook-Id": eventId,
      },
      body: JSON.stringify({
        id: 882100,
        name: "#CMD-8821",
        email: "demo.shopify@example.fr",
        currency: "EUR",
        total_price: "149.00",
        created_at: new Date().toISOString(),
        customer: { email: "demo.shopify@example.fr", first_name: "Inès", last_name: "Morel" },
        line_items: [{ id: 1, sku: "LTB-042", title: "Lampe de table Brass", quantity: 1, price: "149.00" }],
      }),
    });
    const body = (await res.json()) as { deduplicated?: boolean; status?: string; error?: string };
    setBusy(false);
    setNotice(
      res.ok
        ? body.deduplicated
          ? `Événement ${eventId} déjà traité — doublon ignoré (SAV-09).`
          : `Webhook Shopify ${eventId} synchronisé (${body.status}).`
        : body.error ?? "Erreur webhook."
    );
    await load();
  }

  async function handlePurge(dryRun: boolean) {
    setBusy(true);
    setPurgeResult(null);
    const res = await fetch("/api/v1/data/purge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dryRun }),
    });
    const body = (await res.json()) as { eligibleCount?: number; error?: string };
    setBusy(false);
    if (!res.ok) {
      setPurgeResult(body.error ?? "Purge refusée.");
    } else {
      setPurgeResult(
        dryRun
          ? `Simulation purge : ${body.eligibleCount ?? 0} pièce(s) expirée(s) hors legal hold.`
          : `Purge exécutée : ${body.eligibleCount ?? 0} pièce(s) supprimée(s).`
      );
    }
  }

  if (!data) {
    return <div className="text-body-md text-on-surface-variant">Chargement des paramètres...</div>;
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="border-b border-outline-variant pb-5">
        <h1 className="font-headline text-headline-lg text-on-surface">Paramètres — {data.organization.name}</h1>
        <p className="text-body-md text-on-surface-variant">
          Politiques versionnées, rôles et plafonds, synchronisation commandes, conservation/export et quotas.
        </p>
      </header>

      <nav className="flex flex-wrap gap-2">
        {[
          { key: "POLICIES", label: "Politiques versionnées" },
          { key: "TEAM", label: "Équipe & rôles" },
          { key: "INTEGRATIONS", label: "CSV & Shopify" },
          { key: "DATA", label: "Conservation & Export" },
          { key: "BILLING", label: "Abonnement & Quotas" },
          { key: "OUTBOX", label: "Notifications & Outbox" },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`px-3 py-1.5 rounded text-label-md ${
              tab === item.key
                ? "bg-primary text-on-primary"
                : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {notice ? (
        <div className="p-3 rounded bg-surface-container border border-outline-variant text-body-sm text-on-surface">
          {notice}
        </div>
      ) : null}

      {tab === "POLICIES" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
            <h2 className="font-headline text-title-lg text-on-surface">Politiques enregistrées</h2>
            <p className="text-body-sm text-on-surface-variant">
              Une politique devient immuable dès sa première utilisation sur un dossier afin de préserver la preuve historique.
            </p>
            {data.policies.map((p) => (
              <div key={p.id} className="p-3.5 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label-lg text-on-surface">
                    {p.name} ({p.versionLabel})
                  </span>
                  <span className="font-mono text-mono-sm text-on-surface-variant">
                    {p.countryCode} · {p.commercialDurationMonths} mois
                  </span>
                </div>
                <p className="text-body-sm text-on-surface-variant">{p.legalWarrantyNote}</p>
                <div className="text-label-sm text-on-surface-variant">
                  {p.lockedAt ? "Verrouillée (immuable après usage)" : "Brouillon actif"}
                </div>
              </div>
            ))}
          </section>

          {canManage ? (
            <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-headline text-title-lg text-on-surface">Créer une nouvelle version</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void patchSettings(
                    {
                      action: "CREATE_POLICY",
                      name: policyName,
                      versionLabel: policyVersion,
                      category: "COMMERCIAL_WARRANTY",
                      countryCode: "FR",
                      commercialDurationMonths: policyMonths,
                      legalWarrantyNote: policyNote,
                    },
                    "Nouvelle version de politique créée."
                  );
                  setPolicyName("");
                }}
                className="flex flex-col gap-3"
              >
                <input
                  required
                  placeholder="Nom de la politique (ex. Garantie comm. Luminaires v2.2)"
                  value={policyName}
                  onChange={(e) => setPolicyName(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-md"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Version (ex. v2.2)"
                    value={policyVersion}
                    onChange={(e) => setPolicyVersion(e.target.value)}
                    className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                  />
                  <input
                    required
                    type="number"
                    min={0}
                    max={120}
                    value={policyMonths}
                    onChange={(e) => setPolicyMonths(Number(e.target.value))}
                    className="px-3 py-2 rounded border border-outline-variant font-mono text-mono-md"
                  />
                </div>
                <textarea
                  required
                  rows={3}
                  value={policyNote}
                  onChange={(e) => setPolicyNote(e.target.value)}
                  className="px-3 py-2 rounded border border-outline-variant text-body-sm"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded bg-primary text-on-primary text-label-lg"
                >
                  Publier cette version
                </button>
              </form>
            </section>
          ) : null}
        </div>
      ) : null}

      {tab === "TEAM" ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">Équipe & plafonds de décision</h2>
              <p className="text-body-sm text-on-surface-variant">
                Seuil organisation de double validation :{" "}
                <strong className="font-mono">{data.organization.dualValidationThreshold} {data.organization.defaultCurrency}</strong>.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-body-md">
              <thead>
                <tr className="border-b border-outline-variant text-label-md text-on-surface-variant">
                  <th className="py-2 pr-4">Membre</th>
                  <th className="py-2 pr-4">Rôle</th>
                  <th className="py-2 pr-4">Plafond décision</th>
                  <th className="py-2">Authentification renforcée (MFA)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {data.members.map((m) => (
                  <tr key={m.membershipId}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-on-surface">{m.fullName}</div>
                      <div className="text-body-sm text-on-surface-variant font-mono">{m.email}</div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-mono-sm">{m.role}</td>
                    <td className="py-3 pr-4 font-mono tabular-nums">
                      {m.decisionCeiling ? `${m.decisionCeiling} ${data.organization.defaultCurrency}` : "Illimité"}
                    </td>
                    <td className="py-3 text-body-sm">
                      {m.mfaEnabled ? "Activée" : "Standard"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === "INTEGRATIONS" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <h2 className="font-headline text-title-lg text-on-surface">Import CSV contrôlé (US-07)</h2>
            <p className="text-body-sm text-on-surface-variant">
              Prévisualisez les erreurs ligne par ligne avant d’importer avec identifiants externes stables.
            </p>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full px-3 py-2 rounded border border-outline-variant font-mono text-mono-sm"
            />
            {csvResult ? (
              <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-sm">
                {csvResult}
              </div>
            ) : null}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !canManage}
                onClick={() => void handleCsv("PREVIEW")}
                className="px-4 py-2 rounded border border-outline-variant text-label-md"
              >
                Prévisualiser
              </button>
              <button
                type="button"
                disabled={busy || !canManage}
                onClick={() => void handleCsv("COMMIT")}
                className="px-4 py-2 rounded bg-primary text-on-primary text-label-md"
              >
                Importer les lignes valides
              </button>
            </div>
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <h2 className="font-headline text-title-lg text-on-surface">Connecteur Shopify & déduplication (SAV-09)</h2>
            {data.connections.map((c) => (
              <div key={c.id} className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-sm flex items-center justify-between">
                <div>
                  <div className="font-medium text-on-surface">{c.provider} {c.storeDomain ? `· ${c.storeDomain}` : ""}</div>
                  <div className="text-on-surface-variant">
                    Dernière synchro : {formatDateTimeWithTz(c.lastSyncAt, timeZone, locale)}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-sm bg-secondary-container text-on-secondary-container text-label-sm">
                  {c.status}
                </span>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !canManage}
                onClick={() => void simulateShopifyWebhook("wh-demo-replay-8821")}
                className="px-3.5 py-2 rounded border border-primary text-primary text-label-md hover:bg-surface-container-low"
              >
                Simuler / Rejouer webhook #wh-demo-replay-8821
              </button>
            </div>
            <div className="text-body-sm text-on-surface-variant">
              Événements externes dédupliqués récents : {data.recentIntegrationEvents.length}
            </div>
          </section>
        </div>
      ) : null}

      {tab === "DATA" ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <h2 className="font-headline text-title-lg text-on-surface">Conservation, export réversible & purge (SAV-10)</h2>
          <p className="text-body-sm text-on-surface-variant">
            Conservation configurée : <strong>{data.organization.retentionDays} jours</strong> après résolution (sauf suspension de suppression motivée / legal hold).
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/v1/data/export"
              className="px-4 py-2 rounded bg-primary text-on-primary text-label-lg inline-flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
              Exporter toutes les données (JSON indexé)
            </a>
            {canManage ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePurge(true)}
                  className="px-4 py-2 rounded border border-outline-variant text-label-md"
                >
                  Simuler la purge de rétention
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePurge(false)}
                  className="px-4 py-2 rounded border border-error text-error text-label-md"
                >
                  Exécuter la purge expirée
                </button>
              </>
            ) : null}
          </div>
          {purgeResult ? (
            <div className="p-3 rounded bg-surface-container-low border border-outline-variant text-body-sm">
              {purgeResult}
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "BILLING" && data.quotas ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">
                Offre active : {data.quotas.plan.label} ({data.quotas.plan.monthlyPriceUsd} $ / mois)
              </h2>
              <p className="text-body-sm text-on-surface-variant">
                Les dossiers déjà ouverts restent toujours traitables même lorsque le quota mensuel de nouveaux dossiers est atteint (US-12).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded bg-surface-container-low border border-outline-variant">
              <div className="text-body-sm text-on-surface-variant">Nouveaux dossiers ce mois</div>
              <div className="font-headline text-headline-md font-mono tabular-nums mt-1">
                {data.quotas.newClaimsThisMonth} / {data.quotas.plan.maxNewClaimsPerMonth}
              </div>
            </div>
            <div className="p-4 rounded bg-surface-container-low border border-outline-variant">
              <div className="text-body-sm text-on-surface-variant">Agents actifs</div>
              <div className="font-headline text-headline-md font-mono tabular-nums mt-1">
                {data.quotas.activeAgents} / {data.quotas.plan.maxAgents}
              </div>
            </div>
            <div className="p-4 rounded bg-surface-container-low border border-outline-variant">
              <div className="text-body-sm text-on-surface-variant">Stockage pièces</div>
              <div className="font-headline text-headline-md font-mono tabular-nums mt-1">
                {formatBytes(data.quotas.storageUsedBytes, locale)} / {data.quotas.plan.maxStorageGb} Go
              </div>
            </div>
          </div>

          {canBilling ? (
            <div className="flex flex-wrap gap-2 pt-2">
              {(["ESSENTIEL", "EQUIPE", "CROISSANCE"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  disabled={busy || data.organization.planTier === tier}
                  onClick={() =>
                    void patchSettings({ action: "UPDATE_ORG", planTier: tier }, `Offre mise à jour vers ${tier}.`)
                  }
                  className={`px-3.5 py-2 rounded text-label-md border ${
                    data.organization.planTier === tier
                      ? "bg-primary text-on-primary border-primary"
                      : "border-outline-variant hover:bg-surface-container-low"
                  }`}
                >
                  Passer à {tier}
                </button>
              ))}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void patchSettings(
                    {
                      action: "UPDATE_ORG",
                      quotaExtensionApproved: !data.organization.quotaExtensionApproved,
                    },
                    "Extension de quota mise à jour."
                  )
                }
                className="px-3.5 py-2 rounded border border-outline-variant text-label-md"
              >
                {data.organization.quotaExtensionApproved
                  ? "Désactiver l'extension approuvée"
                  : "Approuver l'extension de dépassement"}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "OUTBOX" ? (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">File Outbox & Notifications</h2>
              <p className="text-body-sm text-on-surface-variant">
                Chaque création ou mise à jour écrit l’événement dans la même transaction PostgreSQL.
              </p>
            </div>
            {canManage ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void patchSettings({ action: "RUN_OUTBOX" }, "Cycle Outbox exécuté.")
                }
                className="px-4 py-2 rounded bg-primary text-on-primary text-label-md"
              >
                Traiter la file maintenant
              </button>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            {data.outbox.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">Aucun événement dans l’outbox.</p>
            ) : (
              data.outbox.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded bg-surface-container-low border border-outline-variant flex flex-wrap items-center justify-between gap-2 text-body-sm"
                >
                  <div>
                    <span className="font-mono text-mono-sm text-on-surface">{ev.eventType}</span>
                    <span className="text-on-surface-variant"> · {ev.recipientEmail ?? "—"}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-mono-sm">
                    <span>{ev.status}</span>
                    <span className="text-on-surface-variant">
                      {formatDateTimeWithTz(ev.createdAt, timeZone, locale)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
