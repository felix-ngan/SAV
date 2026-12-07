"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge, claimStatusMeta } from "@/components/ui/StatusBadge";
import { getDictionary } from "@/lib/i18n";
import { formatBytes, formatDateTimeWithTz, formatMoney } from "@/lib/format";

interface TrackerPayload {
  organization: {
    name: string;
    slug: string;
    indicativeSlaHours: number;
    defaultTimezone: string;
  } | null;
  claim: {
    id: string;
    claimNumber: string;
    status: string;
    claimCategory: string;
    decisionStatus: string;
    executionStatus: string;
    nextActor: string;
    nextAction: string;
    defectMotif: string;
    createdAt: string;
    updatedAt: string;
  };
  items: Array<{ id: string; productNameSnapshot: string; skuSnapshot: string; quantityClaimed: number }>;
  messages: Array<{ id: string; authorName: string; body: string; createdAt: string }>;
  attachments: Array<{
    id: string;
    originalFilename: string;
    sizeBytes: number;
    scanStatus: string;
    scanDetail: string | null;
  }>;
  decisions: Array<{
    id: string;
    versionNo: number;
    decisionType: string;
    outcome: string;
    amount: string | null;
    currency: string;
    justification: string;
    createdAt: string;
  }>;
  timeline: Array<{ id: string; action: string; actorName: string; createdAt: string }>;
}

export function PortalTracker({ token }: { token: string }) {
  const dict = getDictionary("fr");
  const [data, setData] = useState<TrackerPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [messageBody, setMessageBody] = useState("");
  const [revisionMode, setRevisionMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/v1/portal/track/${token}`);
    const body = (await res.json()) as TrackerPayload & { error?: string };
    if (!res.ok) {
      setError(body.error ?? "Lien de suivi invalide ou révoqué.");
      return;
    }
    setData(body);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!messageBody.trim()) return;
    setBusy(true);
    const res = await fetch(`/api/v1/portal/track/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: revisionMode ? "REQUEST_REVISION" : "MESSAGE",
        body: messageBody,
      }),
    });
    setBusy(false);
    if (res.ok) {
      setMessageBody("");
      setRevisionMode(false);
      await load();
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadStatus("Analyse de sécurité en cours...");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/v1/portal/track/${token}/attachments`, {
      method: "POST",
      body: fd,
    });
    const body = (await res.json()) as {
      attachment?: { scanStatus: string; scanDetail: string };
      error?: string;
    };
    if (!res.ok) {
      setUploadStatus(body.error ?? "Échec du dépôt.");
    } else {
      setUploadStatus(`${body.attachment?.scanStatus} — ${body.attachment?.scanDetail}`);
      await load();
    }
  }

  if (error) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="max-w-md bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
          <h1 className="font-headline text-headline-md text-on-surface">Accès refusé</h1>
          <p className="text-body-md text-on-surface-variant">{error}</p>
          <Link href="/portal/atelier-lumiere" className="text-primary text-label-lg hover:underline">
            Retour au portail
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6 text-body-md text-on-surface-variant">
        Chargement de votre dossier sécurisé...
      </div>
    );
  }

  const tz = data.organization?.defaultTimezone ?? "Europe/Paris";
  const statusMeta = claimStatusMeta(data.claim.status);

  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface-container-low">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-title-lg">
              S
            </div>
            <div>
              <div className="font-headline text-title-lg leading-tight">
                {data.organization?.name ?? "SAV"}
              </div>
              <div className="font-mono text-mono-sm text-on-surface-variant">
                Suivi sécurisé · {data.claim.claimNumber}
              </div>
            </div>
          </div>
          <StatusBadge
            icon={statusMeta.icon}
            variant={statusMeta.variant}
            label={dict.claimStatus[data.claim.status as keyof typeof dict.claimStatus] ?? data.claim.status}
          />
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
          <h1 className="font-headline text-headline-lg text-on-surface">
            {data.items[0]?.productNameSnapshot ?? "Article"} — {data.claim.defectMotif}
          </h1>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-body-md">
            <div className="p-3 rounded bg-surface-container-low border border-outline-variant">
              <div className="text-body-sm text-on-surface-variant">Prochaine étape</div>
              <div className="font-medium text-on-surface mt-0.5">{data.claim.nextAction}</div>
            </div>
            <div className="p-3 rounded bg-surface-container-low border border-outline-variant">
              <div className="text-body-sm text-on-surface-variant">Responsable actuel</div>
              <div className="font-medium text-on-surface mt-0.5">
                {dict.nextActor[data.claim.nextActor as keyof typeof dict.nextActor] ?? data.claim.nextActor}
              </div>
            </div>
          </div>
        </section>

        {data.decisions.length > 0 ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-title-lg text-on-surface">Décision communiquée</h2>
              <button
                type="button"
                onClick={() => setRevisionMode(true)}
                className="px-3 py-1.5 rounded border border-outline-variant text-label-md hover:bg-surface-container-low"
              >
                Demander une révision
              </button>
            </div>
            {data.decisions.map((dec) => (
              <div key={dec.id} className="p-4 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1">
                <div className="flex items-center justify-between text-label-md">
                  <span>
                    {dict.decisionType[dec.decisionType as keyof typeof dict.decisionType] ?? dec.decisionType} ({dec.outcome})
                  </span>
                  {dec.amount ? (
                    <span className="font-mono tabular-nums">{formatMoney(dec.amount, dec.currency)}</span>
                  ) : null}
                </div>
                <p className="text-body-md text-on-surface-variant">{dec.justification}</p>
              </div>
            ))}
          </section>
        ) : null}

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-headline text-title-lg text-on-surface">Pièces jointes</h2>
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low text-label-md">
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                add_a_photo
              </span>
              Ajouter une pièce
              <input
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                className="hidden"
                onChange={(e) => void handleUpload(e)}
              />
            </label>
          </div>
          {uploadStatus ? (
            <p className="text-body-sm text-on-surface-variant bg-surface-container-low p-2.5 rounded border border-outline-variant">
              {uploadStatus}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            {data.attachments.map((att) => (
              <div
                key={att.id}
                className="p-3 rounded bg-surface-container-low border border-outline-variant flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-label-md text-on-surface">{att.originalFilename}</div>
                  <div className="text-body-sm text-on-surface-variant">
                    {formatBytes(att.sizeBytes)} · {att.scanDetail ?? att.scanStatus}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-sm bg-secondary-container text-on-secondary-container text-label-md">
                  {dict.scanStatus[att.scanStatus as keyof typeof dict.scanStatus] ?? att.scanStatus}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <h2 className="font-headline text-title-lg text-on-surface">Échanges avec l’équipe</h2>
          <div className="flex flex-col gap-3">
            {data.messages.map((m) => (
              <div key={m.id} className="p-4 rounded bg-surface-container-low border border-outline-variant flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-body-sm">
                  <span className="font-medium text-on-surface">{m.authorName}</span>
                  <span className="text-on-surface-variant tabular-nums">
                    {formatDateTimeWithTz(m.createdAt, tz)}
                  </span>
                </div>
                <p className="text-body-md text-on-surface">{m.body}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} className="pt-3 border-t border-outline-variant flex flex-col gap-3">
            {revisionMode ? (
              <div className="p-2.5 rounded bg-warning-container text-on-warning-container text-body-sm flex items-center justify-between">
                <span>Mode demande de révision de la décision activé</span>
                <button type="button" onClick={() => setRevisionMode(false)} className="underline">
                  Annuler
                </button>
              </div>
            ) : null}
            <textarea
              rows={3}
              required
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder={
                revisionMode
                  ? "Expliquez pourquoi vous souhaitez une révision de la décision..."
                  : "Répondre à l'équipe SAV..."
              }
              className="w-full px-3 py-2 rounded border border-outline-variant text-body-md"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
              >
                {revisionMode ? "Soumettre la demande de révision" : "Envoyer"}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
