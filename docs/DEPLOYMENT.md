# Déploiement de SAV en production

## 1. Déploiement sur Vercel (recommandé)

1. Reliez le dépôt GitHub `https://github.com/felix-ngan/SAV.git` à un projet Vercel.
2. Configurez les variables d’environnement dans Vercel (voir `.env.example`) :
   - `NEXT_PUBLIC_APP_URL` : URL HTTPS de production
   - `APP_SECRET` : secret aléatoire ≥ 32 octets
   - `CRON_SECRET` : secret bearer pour `/api/internal/workers/run` (cron toutes les 5 minutes configuré dans `vercel.json`)
   - `DATABASE_URL` : chaîne PostgreSQL (Neon, Supabase ou RDS) — les tables et politiques RLS s’initialisent automatiquement au premier démarrage
   - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` : bucket privé Cloudflare R2 / AWS S3
   - `RESEND_API_KEY` et `EMAIL_FROM` : envoi transactionnel des codes OTP et notifications portail
   - `SHOPIFY_WEBHOOK_SECRET` : signature HMAC-SHA256 des webhooks Shopify
   - `ENABLE_DEMO_LOGIN=false` : désactive le retour OTP de démo en production

## 2. Auto-hébergement Docker Compose

```bash
docker compose up -d --build
```

Services inclus : application Next.js `sav`, `postgres:16-alpine`, `minio` (stockage objet privé S3), `clamav` (antimalware TCP 3310) et `mailpit`.

## 3. Exercice de sauvegarde et restauration (RPO 24 h / RTO 8 h)

```bash
# Sauvegarde logique PostgreSQL
pg_dump "$DATABASE_URL" --format=custom --file="sav-backup-$(date +%Y%m%d).dump"

# Restauration sur base vierge
pg_restore --clean --if-exists --dbname="$TARGET_DATABASE_URL" sav-backup-YYYYMMDD.dump
```
