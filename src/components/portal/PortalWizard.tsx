"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { formatMoney } from "@/lib/format";

interface VerifiedLine {
  orderLineId: string;
  productId: string;
  sku: string;
  productName: string;
  quantityOrdered: number;
  quantityAvailable: number;
  unitPrice: string;
  currency: string;
  existingClaims: Array<{
    claimId: string;
    claimNumber: string;
    status: string;
    quantityClaimed: number;
  }>;
}

interface VerifiedOrderPayload {
  orderToken: string;
  order: {
    id: string;
    orderNumber: string;
    purchasedAt: string;
    deliveredAt: string | null;
    countryOfSale: string;
    currency: string;
    totalAmount: string;
  };
  customerName: string;
  lines: VerifiedLine[];
}

export function PortalWizard({
  org,
}: {
  org: {
    name: string;
    slug: string;
    indicativeSlaHours: number;
    defaultCurrency: string;
  };
}) {
  const draftKey = `sav_portal_draft_${org.slug}`;

  const [step, setStep] = useState<"VERIFY" | "OTP" | "FORM" | "MANUAL" | "CONFIRMED">("VERIFY");
  const [orderNumber, setOrderNumber] = useState("CMD-4790");
  const [email, setEmail] = useState("thomas.girard@example.fr");
  const [otpCode, setOtpCode] = useState("");
  const [otpMessage, setOtpMessage] = useState<string | null>(null);
  const [debugOtp, setDebugOtp] = useState<string | null>(null);

  const [verified, setVerified] = useState<VerifiedOrderPayload | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string>("");
  const [quantityClaimed, setQuantityClaimed] = useState<number>(1);
  const [customerName, setCustomerName] = useState("");
  const [productNameFallback, setProductNameFallback] = useState("");
  const [claimCategory, setClaimCategory] = useState<string>("COMMERCIAL_WARRANTY");
  const [defectMotif, setDefectMotif] = useState("");
  const [problemDescription, setProblemDescription] = useState("");
  const [safetyFlag, setSafetyFlag] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    claimNumber: string;
    trackingToken: string;
    indicativeSlaHours: number;
    nextAction: string;
    attachmentNote?: string;
  } | null>(null);

  // Restore saved draft from localStorage (Product Book p. 7)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          defectMotif?: string;
          problemDescription?: string;
          claimCategory?: string;
        };
        if (parsed.defectMotif) setDefectMotif(parsed.defectMotif);
        if (parsed.problemDescription) setProblemDescription(parsed.problemDescription);
        if (parsed.claimCategory) setClaimCategory(parsed.claimCategory);
      }
    } catch {
      // ignore storage errors
    }
  }, [draftKey]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        draftKey,
        JSON.stringify({ defectMotif, problemDescription, claimCategory })
      );
    } catch {
      // ignore storage errors
    }
  }, [draftKey, defectMotif, problemDescription, claimCategory]);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/portal/${org.slug}/verify/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, email }),
      });
      const data = (await res.json()) as {
        genericMessage?: string;
        debugOtp?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Impossible d'envoyer le code.");
      } else {
        setOtpMessage(data.genericMessage ?? "Code envoyé.");
        setDebugOtp(data.debugOtp ?? null);
        setStep("OTP");
      }
    } catch {
      setError("Erreur réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/portal/${org.slug}/verify/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, email, code: otpCode }),
      });
      const data = (await res.json()) as VerifiedOrderPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Code invalide.");
      } else {
        setVerified(data);
        setCustomerName(data.customerName);
        const firstAvailable = data.lines.find((l) => l.quantityAvailable > 0) ?? data.lines[0];
        if (firstAvailable) {
          setSelectedLineId(firstAvailable.orderLineId);
          setQuantityClaimed(Math.min(1, Math.max(1, firstAvailable.quantityAvailable)));
        }
        setStep("FORM");
      }
    } catch {
      setError("Erreur réseau.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitClaim(e: React.FormEvent, isManual: boolean) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `portal-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch(`/api/v1/portal/${org.slug}/claims`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          orderToken: isManual ? undefined : verified?.orderToken,
          manualOrderReview: isManual,
          manualOrderReference: isManual ? orderNumber : undefined,
          orderLineId: isManual ? undefined : selectedLineId || undefined,
          quantityClaimed,
          customerName: customerName || email,
          customerEmail: email,
          productNameFallback: isManual ? productNameFallback : undefined,
          claimCategory: safetyFlag ? "SAFETY_ESCALATION" : claimCategory,
          defectMotif,
          problemDescription,
          safetyFlag,
        }),
      });
      const data = (await res.json()) as {
        claim?: { claimNumber: string; nextAction: string };
        trackingToken?: string;
        indicativeSlaHours?: number;
        error?: string;
      };
      if (!res.ok || !data.claim || !data.trackingToken) {
        setError(data.error ?? "Impossible d'enregistrer le dossier.");
        setSubmitting(false);
        return;
      }

      let attachmentNote: string | undefined;
      if (proofFile) {
        const fd = new FormData();
        fd.append("file", proofFile);
        const upRes = await fetch(
          `/api/v1/portal/track/${data.trackingToken}/attachments`,
          { method: "POST", body: fd }
        );
        const upData = (await upRes.json()) as {
          attachment?: { scanStatus: string; scanDetail: string };
          error?: string;
        };
        if (upRes.ok && upData.attachment) {
          attachmentNote = `Pièce jointe : ${upData.attachment.scanStatus} (${upData.attachment.scanDetail})`;
        } else {
          attachmentNote = `Pièce non enregistrée : ${upData.error ?? "erreur"}`;
        }
      }

      window.localStorage.removeItem(draftKey);
      setConfirmation({
        claimNumber: data.claim.claimNumber,
        trackingToken: data.trackingToken,
        indicativeSlaHours: data.indicativeSlaHours ?? org.indicativeSlaHours,
        nextAction: data.claim.nextAction,
        attachmentNote,
      });
      setStep("CONFIRMED");
    } catch {
      setError("Erreur réseau lors de l'envoi.");
    } finally {
      setSubmitting(false);
    }
  }

  const activeLine = verified?.lines.find((l) => l.orderLineId === selectedLineId);

  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <header className="border-b border-outline-variant bg-surface-container-low">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-title-lg">
              S
            </div>
            <div>
              <div className="font-headline text-title-lg leading-tight">{org.name}</div>
              <div className="text-body-sm text-on-surface-variant">
                Portail garanties & SAV · Propulsé par SAV
              </div>
            </div>
          </div>
          <Link
            href="/sav"
            className="text-label-md text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            Espace équipe
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        <div className="bg-surface-container-low border border-outline-variant rounded-md p-4 flex items-center justify-between gap-3 text-body-sm">
          <div className="flex items-center gap-2 text-on-surface-variant">
            <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
              schedule
            </span>
            <span>
              Délai indicatif de réponse :{" "}
              <strong className="text-on-surface">{org.indicativeSlaHours} h ouvrées</strong> (hors délais légaux spécifiques)
            </span>
          </div>
          <Link
            href="/portal/track/demo-track-sav-2026-0148"
            className="text-primary font-medium hover:underline whitespace-nowrap"
          >
            Voir suivi démo
          </Link>
        </div>

        {error ? (
          <div
            role="alert"
            className="p-4 rounded bg-error-container text-on-error-container border border-error/25 text-body-md"
          >
            {error}
          </div>
        ) : null}

        {step === "VERIFY" ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5">
            <div>
              <h1 className="font-headline text-headline-lg text-on-surface">
                Déclarer une demande de garantie ou SAV
              </h1>
              <p className="text-body-md text-on-surface-variant mt-1">
                Pour protéger vos données d’achat, nous vérifions d’abord votre accès à la commande par code unique envoyé à votre adresse email.
              </p>
            </div>

            <form onSubmit={handleRequestOtp} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="orderNumber" className="text-label-md text-on-surface">
                  Numéro de commande
                </label>
                <input
                  id="orderNumber"
                  required
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder="ex. CMD-4790"
                  className="w-full px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-mono text-mono-md focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="portalEmail" className="text-label-md text-on-surface">
                  Adresse email utilisée lors de l’achat
                </label>
                <input
                  id="portalEmail"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-body-md focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
              >
                {submitting ? "Envoi en cours..." : "Recevoir mon code de vérification"}
              </button>
            </form>

            <div className="pt-4 border-t border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-body-sm text-on-surface-variant">
              <span>Commande introuvable ou achat en boutique partenaire ?</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep("MANUAL");
                }}
                className="text-primary font-medium hover:underline text-left sm:text-right"
              >
                Déposer pour revue manuelle
              </button>
            </div>
          </section>
        ) : null}

        {step === "OTP" ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5">
            <div>
              <h1 className="font-headline text-headline-lg text-on-surface">
                Confirmer votre accès
              </h1>
              <p className="text-body-md text-on-surface-variant mt-1">{otpMessage}</p>
            </div>

            {debugOtp ? (
              <div className="p-3 rounded bg-warning-container text-on-warning-container border border-warning/25 text-body-sm">
                <strong>Mode démonstration :</strong> code OTP généré dans l’Outbox :{" "}
                <span className="font-mono text-mono-md font-semibold">{debugOtp}</span>
              </div>
            ) : null}

            <form onSubmit={handleConfirmOtp} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="otp" className="text-label-md text-on-surface">
                  Code à 6 chiffres
                </label>
                <input
                  id="otp"
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest font-mono text-headline-md tracking-widest text-center focus:border-primary focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep("VERIFY")}
                  className="px-4 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-label-lg"
                >
                  Retour
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2.5 px-4 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
                >
                  {submitting ? "Vérification..." : "Valider le code"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {(step === "FORM" || step === "MANUAL") ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="font-headline text-headline-lg text-on-surface">
                  {step === "MANUAL"
                    ? "Demande en revue manuelle"
                    : `Commande #${verified?.order.orderNumber}`}
                </h1>
                <p className="text-body-sm text-on-surface-variant">
                  Brouillon sauvegardé automatiquement sur cet appareil.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep("VERIFY")}
                className="text-label-md text-on-surface-variant hover:text-on-surface"
              >
                Changer
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitClaim(e, step === "MANUAL")}
              className="flex flex-col gap-4"
            >
              {step === "FORM" && verified ? (
                <div className="flex flex-col gap-2">
                  <span className="text-label-md text-on-surface">
                    Sélectionnez l’article concerné
                  </span>
                  {verified.lines.map((line) => (
                    <label
                      key={line.orderLineId}
                      className={`p-3 rounded border cursor-pointer flex flex-col gap-1.5 ${
                        selectedLineId === line.orderLineId
                          ? "border-primary bg-surface-container-low"
                          : "border-outline-variant"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-label-lg text-on-surface">
                          <input
                            type="radio"
                            name="orderLine"
                            checked={selectedLineId === line.orderLineId}
                            onChange={() => {
                              setSelectedLineId(line.orderLineId);
                              setQuantityClaimed(1);
                            }}
                          />
                          {line.productName} ({line.sku})
                        </span>
                        <span className="font-mono text-mono-md tabular-nums">
                          {formatMoney(line.unitPrice, line.currency)}
                        </span>
                      </div>
                      <div className="text-body-sm text-on-surface-variant pl-6">
                        Quantité disponible pour réclamation :{" "}
                        <strong className="text-on-surface">
                          {line.quantityAvailable} / {line.quantityOrdered}
                        </strong>
                      </div>
                      {line.existingClaims.length > 0 ? (
                        <div className="pl-6 text-body-sm text-warning">
                          Dossier existant sur cet article :{" "}
                          {line.existingClaims.map((c) => `${c.claimNumber} (${c.status})`).join(", ")}
                        </div>
                      ) : null}
                    </label>
                  ))}

                  {activeLine && activeLine.quantityAvailable > 1 ? (
                    <div className="flex flex-col gap-1.5 mt-1">
                      <label htmlFor="qty" className="text-label-md text-on-surface">
                        Quantité concernée (retour partiel pris en charge)
                      </label>
                      <input
                        id="qty"
                        type="number"
                        min={1}
                        max={activeLine.quantityAvailable}
                        value={quantityClaimed}
                        onChange={(e) => setQuantityClaimed(Number(e.target.value))}
                        className="w-28 px-3 py-2 rounded border border-outline-variant font-mono"
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-label-md text-on-surface">Votre nom complet</label>
                    <input
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="px-3 py-2 rounded border border-outline-variant text-body-md"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-label-md text-on-surface">Article concerné</label>
                    <input
                      required
                      value={productNameFallback}
                      onChange={(e) => setProductNameFallback(e.target.value)}
                      placeholder="ex. Lampe de table Brass"
                      className="px-3 py-2 rounded border border-outline-variant text-body-md"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="category" className="text-label-md text-on-surface">
                  Type de demande
                </label>
                <select
                  id="category"
                  value={claimCategory}
                  onChange={(e) => setClaimCategory(e.target.value)}
                  className="px-3 py-2.5 rounded border border-outline-variant bg-surface-container-lowest text-body-md"
                >
                  <option value="COMMERCIAL_WARRANTY">Défaut produit / Garantie commerciale</option>
                  <option value="LEGAL_WARRANTY">Garantie légale de conformité</option>
                  <option value="CONVENIENCE_RETURN">Retour de convenance / rétractation</option>
                  <option value="PAID_REPAIR">Demande de devis de réparation</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="motif" className="text-label-md text-on-surface">
                  Résumé du problème
                </label>
                <input
                  id="motif"
                  required
                  value={defectMotif}
                  onChange={(e) => setDefectMotif(e.target.value)}
                  placeholder="ex. Interrupteur desserré, fuite couvercle..."
                  className="px-3 py-2.5 rounded border border-outline-variant text-body-md"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="desc" className="text-label-md text-on-surface">
                  Description détaillée
                </label>
                <textarea
                  id="desc"
                  required
                  rows={4}
                  value={problemDescription}
                  onChange={(e) => setProblemDescription(e.target.value)}
                  placeholder="Décrivez précisément le défaut constaté afin d'éviter des allers-retours..."
                  className="px-3 py-2.5 rounded border border-outline-variant text-body-md"
                />
              </div>

              <label className="p-3 rounded bg-error-container/50 border border-error/25 flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={safetyFlag}
                  onChange={(e) => setSafetyFlag(e.target.checked)}
                  className="mt-1"
                />
                <span className="text-body-sm text-on-error-container">
                  <strong>Signalement sécurité produit</strong> (surchauffe, étincelle, fumée, risque physique) — déclenche une escalade humaine prioritaire hors automatisation.
                </span>
              </label>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="proofFile" className="text-label-md text-on-surface">
                  Photo ou facture (PDF, JPEG, PNG · max 15 Mo)
                </label>
                <input
                  id="proofFile"
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  capture="environment"
                  onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                  className="text-body-sm"
                />
                <span className="text-body-sm text-on-surface-variant">
                  Les fichiers sont isolés en quarantaine puis analysés avant mise à disposition privée.
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || (step === "FORM" && activeLine?.quantityAvailable === 0)}
                className="w-full py-2.5 px-4 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg disabled:opacity-50"
              >
                {submitting ? "Enregistrement..." : "Soumettre mon dossier SAV"}
              </button>
            </form>
          </section>
        ) : null}

        {step === "CONFIRMED" && confirmation ? (
          <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="inline-flex w-fit items-center gap-1.5 px-2.5 py-1 rounded-sm bg-secondary-container text-on-secondary-container text-label-md">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                check_circle
              </span>
              Dossier enregistré
            </div>
            <h1 className="font-headline text-headline-lg text-on-surface">
              Dossier <span className="font-mono">{confirmation.claimNumber}</span> créé
            </h1>
            <p className="text-body-md text-on-surface-variant">
              Prochaine étape : <strong className="text-on-surface">{confirmation.nextAction}</strong>.
              Délai indicatif de réponse : {confirmation.indicativeSlaHours} h ouvrées.
            </p>
            {confirmation.attachmentNote ? (
              <p className="text-body-sm text-on-surface-variant bg-surface-container-low p-3 rounded border border-outline-variant">
                {confirmation.attachmentNote}
              </p>
            ) : null}
            <div className="pt-2 flex flex-wrap gap-3">
              <Link
                href={`/portal/track/${confirmation.trackingToken}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
              >
                Ouvrir mon lien de suivi sécurisé
              </Link>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
