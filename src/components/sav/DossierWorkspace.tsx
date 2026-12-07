"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { getDictionary } from "@/lib/i18n";
import {
  formatBytes,
  formatDateOnly,
  formatDateTimeWithTz,
  formatMoney,
  type Locale,
} from "@/lib/format";

interface Props {
  claim: {
    id: string;
    claimNumber: string;
    status: string;
    decisionStatus: string;
    executionStatus: string;
    customerName: string;
    customerEmail: string;
    defectMotif: string;
    problemDescription: string;
    assignedToUserId: string | null;
    safetyFlag: boolean;
    fraudReviewFlag: boolean;
    nextActor: string;
    nextAction: string;
    reopenedCount: number;
  };
  item: { productName: string; sku: string; quantityClaimed: number } | null;
  order: {
    orderNumber: string;
    totalAmount: string;
    currency: string;
    deliveredAt: string | null;
    purchasedAt: string;
    countryOfSale: string;
    channel: string;
  } | null;
  policyName: string;
  attachments: Array<{
    id: string;
    originalFilename: string;
    sizeBytes: number;
    scanStatus: string;
    scanDetail: string | null;
    detectedMimeType: string | null;
    uploadedByType: string;
  }>;
  messages: Array<{
    id: string;
    audience: "CLIENT_VISIBLE" | "INTERNAL_ONLY";
    authorName: string;
    body: string;
    createdAt: string;
  }>;
  timeline: Array<{ id: string; action: string; actorName: string; createdAt: string }>;
  members: Array<{ userId: string; fullName: string; role: string }>;
  userRole: string;
  locale: Locale;
  timeZone: string;
}

export function DossierWorkspace({
  claim,
  item,
  order,
  policyName,
  attachments,
  messages,
  timeline,
  members,
  userRole,
  locale,
  timeZone,
}: Props) {
  const router = useRouter();
  const dict = getDictionary(locale);

  const [audience, setAudience] = useState<"CLIENT_VISIBLE" | "INTERNAL_ONLY">(
    userRole === "LOGISTICS" ? "INTERNAL_ONLY" : "CLIENT_VISIBLE"
  );
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showProofModal, setShowProofModal] = useState(false);
  const [proofRequestText, setProofRequestText] = useState(
    "Merci de transmettre une photo nette du numéro de série ou de la zone défectueuse."
  );
  const [reopenReason, setReopenReason] = useState("");
  const [showReopen, setShowReopen] = useState(false);

  const canMessageClient = userRole !== "VIEWER" && userRole !== "LOGISTICS";
  const canNoteInternal = userRole !== "VIEWER";
  const canUpload = userRole !== "VIEWER";

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/v1/claims/${claim.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audience, body }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setFeedback(data.error ?? "Impossible d'envoyer le message.");
      return;
    }
    setBody("");
    router.refresh();
  }

  async function requestProof(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch(`/api/v1/claims/${claim.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REQUEST_PROOF", requestMessage: proofRequestText }),
    });
    setBusy(false);
    if (res.ok) {
      setShowProofModal(false);
      router.refresh();
    }
  }

  async function uploadStaffFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback("Dépôt en quarantaine et analyse de sécurité...");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/v1/claims/${claim.id}/attachments`, {
      method: "POST",
      body: fd,
    });
    const data = (await res.json()) as {
      attachment?: { scanStatus: string; scanDetail: string };
      error?: string;
    };
    if (!res.ok) {
      setFeedback(data.error ?? "Échec du dépôt.");
    } else {
      setFeedback(`Pièce analysée : ${data.attachment?.scanStatus} (${data.attachment?.scanDetail})`);
      router.refresh();
    }
  }

  async function patchClaim(payload: Record<string, unknown>) {
    setBusy(true);
    setFeedback(null);
    const res = await fetch(`/api/v1/claims/${claim.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setFeedback(data.error ?? "Mise à jour refusée.");
    } else {
      setShowReopen(false);
      router.refresh();
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* Left 2 Columns: Proofs & Communication (1:1 Stitch structure) */}
      <div className="lg:col-span-2 flex flex-col gap-6">
        {feedback ? (
          <div className="p-3 rounded bg-surface-container border border-outline-variant text-body-sm text-on-surface">
            {feedback}
          </div>
        ) : null}

        {/* Proofs Card */}
        <section
          aria-labelledby="preuves-titre"
          className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 id="preuves-titre" className="font-headline text-title-lg text-on-surface">
                Preuves transmises par le client
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Stockage privé chiffré · Conservation 90 jours après clôture
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canUpload ? (
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant hover:bg-surface-container-low text-label-md font-body whitespace-nowrap">
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    upload_file
                  </span>
                  <span>Joindre un fichier</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    className="hidden"
                    onChange={(e) => void uploadStaffFile(e)}
                  />
                </label>
              ) : null}
              {canMessageClient ? (
                <button
                  type="button"
                  onClick={() => setShowProofModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant hover:bg-surface-container-low text-label-md font-body shrink-0 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    add_a_photo
                  </span>
                  <span>Demander une preuve</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="border border-outline-variant rounded p-4 flex flex-col justify-between gap-3 bg-surface-container-low"
              >
                <div className="flex items-start gap-3">
                  <span
                    className="material-symbols-outlined text-[24px] text-primary shrink-0"
                    aria-hidden="true"
                  >
                    {att.detectedMimeType === "application/pdf" ? "description" : "image"}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="font-body text-label-md text-on-surface truncate">
                      {att.originalFilename}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                      {formatBytes(att.sizeBytes, locale)} · {att.scanDetail ?? att.scanStatus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant/60">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-label-md ${
                      att.scanStatus === "CLEAN"
                        ? "bg-secondary-container text-on-secondary-container"
                        : att.scanStatus === "REJECTED"
                          ? "bg-error-container text-on-error-container"
                          : "bg-warning-container text-on-warning-container"
                    }`}
                  >
                    {dict.scanStatus[att.scanStatus as keyof typeof dict.scanStatus] ??
                      att.scanStatus}
                  </span>

                  {att.scanStatus === "CLEAN" ? (
                    <a
                      href={`/api/v1/claims/${claim.id}/attachments/${att.id}/download`}
                      className="text-label-md text-primary hover:underline inline-flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        download
                      </span>
                      Télécharger
                    </a>
                  ) : (
                    <span className="text-body-sm text-on-surface-variant">
                      Accès bloqué (quarantaine)
                    </span>
                  )}
                </div>
              </div>
            ))}

            <div className="border border-outline-variant rounded p-4 flex flex-col justify-between gap-2 bg-surface-container-low sm:col-span-2">
              <div className="text-label-md text-on-surface">
                Motif déclaré : {claim.defectMotif}
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                « {claim.problemDescription} »
              </p>
            </div>
          </div>
        </section>

        {/* Communication: Client vs Internal Notes (1:1 Stitch structure) */}
        <section
          aria-labelledby="echanges-titre"
          className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="echanges-titre" className="font-headline text-title-lg text-on-surface">
              Échanges et notes internes
            </h2>
            <span className="font-body text-body-sm text-on-surface-variant">
              Les notes internes restent invisibles au client
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {messages.map((msg) =>
              msg.audience === "INTERNAL_ONLY" ? (
                <div
                  key={msg.id}
                  className="p-4 rounded bg-warning-container border border-outline-variant flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-body text-label-md text-on-warning-container">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        lock
                      </span>
                      Note interne — {msg.authorName}
                    </span>
                    <span className="font-body text-body-sm text-on-warning-container tabular-nums">
                      {formatDateTimeWithTz(msg.createdAt, timeZone, locale)}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-on-warning-container text-pretty">
                    {msg.body}
                  </p>
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="p-4 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-body text-label-md text-on-surface">
                      {msg.authorName}
                    </span>
                    <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                      {formatDateTimeWithTz(msg.createdAt, timeZone, locale)}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-on-surface text-pretty">{msg.body}</p>
                </div>
              )
            )}
          </div>

          {canNoteInternal ? (
            <form
              onSubmit={sendMessage}
              className="pt-3 border-t border-outline-variant flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-body text-label-md text-on-surface-variant">Audience :</span>
                {canMessageClient ? (
                  <button
                    type="button"
                    onClick={() => setAudience("CLIENT_VISIBLE")}
                    className={`px-2.5 py-1 rounded-sm font-body text-label-md ${
                      audience === "CLIENT_VISIBLE"
                        ? "bg-primary text-on-primary"
                        : "bg-surface-container text-on-surface border border-outline-variant"
                    }`}
                  >
                    Réponse client (visible portail)
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setAudience("INTERNAL_ONLY")}
                  className={`px-2.5 py-1 rounded-sm font-body text-label-md ${
                    audience === "INTERNAL_ONLY"
                      ? "bg-warning text-on-warning"
                      : "bg-surface-container text-on-surface border border-outline-variant"
                  }`}
                >
                  Note interne (privée)
                </button>
              </div>
              <textarea
                rows={3}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={
                  audience === "INTERNAL_ONLY"
                    ? "Ajouter une note interne d'équipe (jamais visible par le client)..."
                    : `Rédiger une réponse claire avec la prochaine étape pour ${claim.customerName}...`
                }
                className="w-full px-3 py-2 rounded bg-surface-container-lowest border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className={`px-4 py-2 rounded font-body text-label-lg ${
                    audience === "INTERNAL_ONLY"
                      ? "bg-warning text-on-warning"
                      : "bg-primary text-on-primary hover:bg-primary-container"
                  }`}
                >
                  {audience === "INTERNAL_ONLY"
                    ? "Enregistrer la note interne"
                    : "Envoyer au client"}
                </button>
              </div>
            </form>
          ) : null}
        </section>
      </div>

      {/* Right Column: Order Context, Actions & Audit Timeline (1:1 Stitch structure) */}
      <aside className="flex flex-col gap-6">
        <section
          aria-labelledby="achat-titre"
          className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 id="achat-titre" className="font-headline text-title-lg text-on-surface">
            Contexte d’achat
          </h2>
          <dl className="flex flex-col gap-3 text-body-md">
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">Commande</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {order ? `#${order.orderNumber}` : "Revue manuelle"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">
                Article (Qté {item?.quantityClaimed ?? 1})
              </dt>
              <dd className="text-on-surface font-medium text-right">
                {item ? `${item.productName} (${item.sku})` : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">Montant</dt>
              <dd className="font-mono text-mono-md text-on-surface tabular-nums">
                {order ? formatMoney(order.totalAmount, order.currency, locale) : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">Livraison</dt>
              <dd className="text-on-surface tabular-nums text-right">
                {order
                  ? `${formatDateOnly(order.deliveredAt ?? order.purchasedAt, timeZone, locale)} · ${order.countryOfSale}`
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">Politique appliquée</dt>
              <dd className="text-on-surface text-right">{policyName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-on-surface-variant">Prochain acteur</dt>
              <dd className="text-on-surface font-medium">
                {dict.nextActor[claim.nextActor as keyof typeof dict.nextActor] ?? claim.nextActor}
              </dd>
            </div>
          </dl>

          {userRole === "OWNER" || userRole === "SAV_MANAGER" || userRole === "AGENT" ? (
            <div className="pt-3 border-t border-outline-variant flex flex-col gap-2">
              <label className="text-label-md text-on-surface-variant">
                Responsable assigné
                <select
                  defaultValue={claim.assignedToUserId ?? ""}
                  disabled={userRole === "AGENT"}
                  onChange={(e) =>
                    void patchClaim({
                      action: "ASSIGN",
                      assignedToUserId: e.target.value || null,
                    })
                  }
                  className="mt-1 w-full px-2.5 py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm text-on-surface"
                >
                  <option value="">Non assigné</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} ({m.role})
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-wrap gap-2 pt-1">
                {claim.status !== "DORMANT" && claim.status !== "RESOLVED" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void patchClaim({ action: "MARK_DORMANT" })}
                    className="px-2.5 py-1 rounded border border-outline-variant text-label-md hover:bg-surface-container-low"
                  >
                    Passer dormant
                  </button>
                ) : null}

                {claim.status === "RESOLVED" || claim.status === "DORMANT" ? (
                  <button
                    type="button"
                    onClick={() => setShowReopen(true)}
                    className="px-2.5 py-1 rounded border border-primary text-primary text-label-md hover:bg-surface-container-low"
                  >
                    Réouvrir le dossier
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void patchClaim({
                      action: "TOGGLE_FRAUD_REVIEW",
                      enabled: !claim.fraudReviewFlag,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-outline-variant text-label-md hover:bg-surface-container-low"
                >
                  {claim.fraudReviewFlag ? "Lever revue intégrité" : "Marquer pour revue intégrité"}
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <section
          aria-labelledby="chrono-titre"
          className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 id="chrono-titre" className="font-headline text-title-lg text-on-surface">
            Chronologie d’audit
          </h2>
          <ol className="flex flex-col gap-4 border-l border-outline-variant pl-4">
            {timeline.map((ev) => (
              <li key={ev.id} className="flex flex-col gap-0.5">
                <span className="font-body text-label-md text-on-surface">{ev.action}</span>
                <span className="font-body text-body-sm text-on-surface-variant tabular-nums">
                  {ev.actorName} · {formatDateTimeWithTz(ev.createdAt, timeZone, locale)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </aside>

      {showProofModal ? (
        <div className="fixed inset-0 bg-inverse-surface/40 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <h3 className="font-headline text-title-lg text-on-surface">
              Demander une preuve ciblée au client
            </h3>
            <form onSubmit={requestProof} className="flex flex-col gap-3">
              <textarea
                rows={3}
                required
                value={proofRequestText}
                onChange={(e) => setProofRequestText(e.target.value)}
                className="w-full px-3 py-2 rounded border border-outline-variant text-body-md"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowProofModal(false)}
                  className="px-3 py-1.5 rounded border border-outline-variant text-label-md"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded bg-primary text-on-primary text-label-md"
                >
                  Envoyer la demande
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showReopen ? (
        <div className="fixed inset-0 bg-inverse-surface/40 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <h3 className="font-headline text-title-lg text-on-surface">
              Réouvrir le dossier (historique conservé)
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void patchClaim({ action: "REOPEN", reason: reopenReason });
              }}
              className="flex flex-col gap-3"
            >
              <textarea
                rows={3}
                required
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Motif documenté de reprise..."
                className="w-full px-3 py-2 rounded border border-outline-variant text-body-md"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReopen(false)}
                  className="px-3 py-1.5 rounded border border-outline-variant text-label-md"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded bg-primary text-on-primary text-label-md"
                >
                  Confirmer la réouverture
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
