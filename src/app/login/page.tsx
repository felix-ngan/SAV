"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const DEMO_ACCOUNTS = [
  {
    name: "Camille Laurent",
    role: "Responsable SAV",
    org: "Atelier Lumière",
    email: "camille.laurent@atelier-lumiere.fr",
  },
  {
    name: "Félix Ngankam",
    role: "Propriétaire",
    org: "Atelier Lumière",
    email: "felix@atelier-lumiere.fr",
  },
  {
    name: "Lucas Bernard",
    role: "Agent support (plafond 150 €)",
    org: "Atelier Lumière",
    email: "lucas.bernard@atelier-lumiere.fr",
  },
  {
    name: "Nina Roche",
    role: "Opérateur logistique",
    org: "Atelier Lumière",
    email: "nina.roche@atelier-lumiere.fr",
  },
  {
    name: "Marc Delacroix",
    role: "Lecteur (rapports uniquement)",
    org: "Atelier Lumière",
    email: "direction@atelier-lumiere.fr",
  },
  {
    name: "Sophie Valois",
    role: "Propriétaire (autre org)",
    org: "Maison Nord",
    email: "admin@maison-nord.fr",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("camille.laurent@atelier-lumiere.fr");
  const [password, setPassword] = useState("SavDemo2026!");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Connexion impossible.");
        setLoading(false);
        return;
      }
      router.push("/sav");
      router.refresh();
    } catch {
      setError("Erreur réseau lors de la connexion.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 sm:p-8 flex flex-col gap-6">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-headline-md">
              S
            </div>
            <div>
              <h1 className="font-headline text-headline-lg text-on-surface leading-tight">SAV</h1>
              <p className="text-body-sm text-on-surface-variant">
                Connexion espace équipe marque
              </p>
            </div>
          </div>

          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitLogin(email, password);
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className="text-label-md text-on-surface">
                Adresse email professionnelle
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded bg-surface-container-lowest border border-outline-variant text-body-md focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="password" className="text-label-md text-on-surface">
                Mot de passe
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded bg-surface-container-lowest border border-outline-variant text-body-md focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="p-3 rounded bg-error-container text-on-error-container text-body-sm border border-error/20"
              >
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg transition-colors disabled:opacity-60"
            >
              {loading ? "Connexion en cours..." : "Se connecter"}
            </button>
          </form>

          <div className="pt-4 border-t border-outline-variant flex items-center justify-between text-body-sm text-on-surface-variant">
            <span>Vous êtes un client final ?</span>
            <Link
              href="/portal/atelier-lumiere"
              className="text-primary font-medium hover:underline inline-flex items-center gap-1"
            >
              Accéder au portail client
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </div>
        </section>

        <section className="bg-surface-container-low border border-outline-variant rounded-md p-6 flex flex-col gap-4">
          <div>
            <h2 className="font-headline text-title-lg text-on-surface">
              Comptes de démonstration par rôle
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Cliquez sur un profil pour tester les droits serveur (RBAC), les plafonds de décision et l’isolation inter-organisations.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                disabled={loading}
                onClick={() => {
                  setEmail(acc.email);
                  setPassword("SavDemo2026!");
                  void submitLogin(acc.email, "SavDemo2026!");
                }}
                className="text-left p-3 rounded bg-surface-container-lowest border border-outline-variant hover:border-primary transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-label-lg text-on-surface truncate">
                    {acc.name}{" "}
                    <span className="text-body-sm text-on-surface-variant font-normal">
                      · {acc.org}
                    </span>
                  </div>
                  <div className="text-body-sm text-on-surface-variant truncate">
                    {acc.role} — <span className="font-mono text-mono-sm">{acc.email}</span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                  login
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
