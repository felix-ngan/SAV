import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCurrentStaffSession();
  if (session) {
    redirect("/sav");
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      <header className="border-b border-outline-variant bg-surface-container-low">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-title-lg">
              S
            </div>
            <span className="font-headline text-headline-md text-on-surface">SAV</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/portal/atelier-lumiere"
              className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-lowest text-label-lg text-on-surface hover:bg-surface-container"
            >
              Portail client (Démo)
            </Link>
            <Link
              href="/login"
              className="px-4 py-2 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
            >
              Espace équipe SAV
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto px-6 py-14 flex flex-col gap-12">
        <section className="max-w-3xl flex flex-col gap-5">
          <span className="inline-flex w-fit items-center gap-1.5 px-3 py-1 rounded-sm bg-surface-container border border-outline-variant text-label-md text-on-surface-variant">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              verified_user
            </span>
            SaaS B2B · Garanties & Service Après-Vente
          </span>
          <h1 className="font-headline text-display-lg-mobile sm:text-display-lg text-on-surface">
            Du premier signalement à la résolution, chaque dossier SAV possède un responsable, une prochaine action et un historique fiable.
          </h1>
          <p className="text-body-lg text-on-surface-variant">
            Reliez chaque réclamation à sa commande, sécurisez les preuves en quarantaine, documentez des décisions humaines distinctes de l’exécution et offrez un suivi clair à vos acheteurs.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-5 py-3 rounded bg-primary text-on-primary hover:bg-primary-container text-label-lg"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                inbox
              </span>
              Ouvrir la Vue SAV
            </Link>
            <Link
              href="/portal/atelier-lumiere"
              className="inline-flex items-center gap-2 px-5 py-3 rounded bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container-low text-label-lg"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                smartphone
              </span>
              Tester le portail client mobile
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              icon: "policy",
              title: "Décision humaine & cadre légal séparé",
              body: "Garantie légale, garantie commerciale, retour de convenance et geste commercial sont traités distinctement : aucune expiration commerciale ne génère un refus juridique automatique.",
            },
            {
              icon: "shield",
              title: "Pièces isolées en quarantaine",
              body: "Validation des signatures réelles (PDF, JPEG, PNG ≤ 15 Mo), scan antimalware, stockage privé opaque et accès strictement contrôlé par organisation et rôle.",
            },
            {
              icon: "fact_check",
              title: "Exécution prouvée séparément",
              body: "Accepté ne signifie jamais remboursé : chaque expédition ou remboursement distingue ce qui est déclaré par un agent de ce qui est confirmé par connecteur.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-3"
            >
              <span className="material-symbols-outlined text-[24px] text-primary" aria-hidden="true">
                {card.icon}
              </span>
              <h2 className="font-headline text-title-lg text-on-surface">{card.title}</h2>
              <p className="text-body-md text-on-surface-variant">{card.body}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
