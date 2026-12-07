export interface PolicyEvaluationInput {
  purchasedAt: Date;
  deliveredAt: Date | null;
  evaluatedAt: Date;
  commercialDurationMonths: number;
  countryCode: string;
  legalWarrantyNote: string;
  hasSerialNumber: boolean;
  serialNumberProvided: string | null;
  proofOfPurchaseProvided: boolean;
}

export interface PolicyEvaluationResult {
  commercialWarrantyExpired: boolean;
  automaticLegalRejection: false; // Invariant SAV-03: NEVER true!
  requiresHumanReview: boolean;
  missingSerialNumberBlocksClaim: false; // Product Book p. 6
  legalWarrantyNote: string;
  summary: string;
}

/**
 * Product Book p. 6 & SAV-03:
 * Commercial warranty expiry NEVER triggers an automatic legal rejection.
 * Absence of serial number on a product without serial number is never a refusal ground.
 * Missing proof of purchase triggers an info request / human review, never an automated refusal.
 */
export function evaluateWarrantyPolicy(input: PolicyEvaluationInput): PolicyEvaluationResult {
  const referenceDate = input.deliveredAt ?? input.purchasedAt;
  const expiryDate = new Date(referenceDate.getTime());
  expiryDate.setUTCMonth(expiryDate.getUTCMonth() + input.commercialDurationMonths);

  const commercialWarrantyExpired = input.evaluatedAt.getTime() > expiryDate.getTime();

  const notes: string[] = [];
  if (commercialWarrantyExpired) {
    notes.push(
      `Garantie commerciale (${input.commercialDurationMonths} mois) expirée depuis le ${expiryDate.toISOString().slice(0, 10)}. Examen humain obligatoire : les droits de garantie légale (${input.countryCode}) restent distincts et ne sont jamais refusés automatiquement.`
    );
  } else {
    notes.push(
      `Dans la période de garantie commerciale (${input.commercialDurationMonths} mois, jusqu'au ${expiryDate.toISOString().slice(0, 10)}).`
    );
  }

  if (!input.proofOfPurchaseProvided) {
    notes.push("Preuve d'achat manquante : demander une pièce complémentaire ou effectuer une revue humaine.");
  }

  if (!input.hasSerialNumber && !input.serialNumberProvided) {
    notes.push("Produit sans numéro de série : absence de numéro de série non bloquante.");
  }

  return {
    commercialWarrantyExpired,
    automaticLegalRejection: false,
    requiresHumanReview: true,
    missingSerialNumberBlocksClaim: false,
    legalWarrantyNote: input.legalWarrantyNote,
    summary: notes.join(" "),
  };
}
