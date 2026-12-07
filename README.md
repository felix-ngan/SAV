# SAV — Gestion des garanties et du service après-vente

SaaS B2B pour petites marques de produits physiques : centralisation des réclamations, preuves sécurisées en quarantaine, décision humaine motivée (distinguant garantie légale et garantie commerciale) et suivi séparé de l’exécution.

## Démarrage rapide (local sans Docker)

```bash
npm install
npm run dev
```

L’application démarre sur `http://localhost:3000` avec une base PostgreSQL embarquée (`PGlite`) initialisée et peuplée automatiquement (organisation de démonstration **Atelier Lumière**, dossier `SAV-2026-0148`).

### Comptes de démonstration (`SavDemo2026!`)
- **Responsable SAV :** `camille.laurent@atelier-lumiere.fr`
- **Propriétaire :** `felix@atelier-lumiere.fr`
- **Agent support (plafond 150 €) :** `lucas.bernard@atelier-lumiere.fr`
- **Opérateur logistique :** `nina.roche@atelier-lumiere.fr`
- **Lecteur :** `direction@atelier-lumiere.fr`
- **Organisation 2 (test d’isolation) :** `admin@maison-nord.fr`

## Qualité et critères d’acceptation (`SAV-01` à `SAV-10`)

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

## Déploiement

Voir [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) pour le déploiement sur **Vercel + PostgreSQL managé (Neon/Supabase) + Cloudflare R2/S3 + Resend** ou en auto-hébergement **Docker Compose**.
