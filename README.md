# Catalogue Laradent

Catalogue de produits dentaires, pensé pour le téléphone, avec un admin installable.
Aucun prix : prix, paiement et livraison se règlent sur WhatsApp.

- `src/site` : le catalogue (Preact). `src/admin` : l'admin, servi sous `/admin/`.
- `worker` : Worker Cloudflare. Sert les fichiers et une copie du catalogue gardée dans KV,
  rafraîchie à chaque enregistrement dans l'admin et toutes les heures (`17 * * * *`).
- `supabase/migrations` : base, droits (RLS), dossier de photos.
- `supabase/functions/api` : envoi de commande, notifications, liens d'accès admin. `verify_jwt` est désactivé :
  la fonction vérifie elle-même qui appelle.

Dépôt public : ne jamais y mettre l'export des produits, des prix, des clés ou des données de clients.
La clé `sb_publishable_…` est faite pour être publique.

## En local

    supabase start
    npm install && npm run dev

`.env.local-test` : `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`. `.dev.vars` : `SUPABASE_URL`, `SUPABASE_KEY`.

## Donner un accès admin

Créer un jeton au hasard (40 à 64 caractères `A-Za-z0-9_-`), enregistrer son empreinte SHA-256 dans
`access_links`, puis envoyer `/admin/#/acces/<jeton>`. Le lien sert une fois et expire après 7 jours.
Le même lien sert à changer un mot de passe oublié. Les comptes créés autrement n'ont aucun droit.

## Vitesse

- Le Worker envoie chaque page déjà dessinée (`worker/draw.tsx`) ; le navigateur reprend les mêmes éléments sans les redessiner.
- Style dans la page, police demandée tout de suite, code et photos gardés un an par le téléphone.
- `public/photos` (hors du dépôt) : les photos du départ, servies par Cloudflare. Une photo absente est cherchée dans Supabase par le Worker.
- Un bouton touché avant que la page soit active est retenu puis appuyé.
