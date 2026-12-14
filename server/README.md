# Serveur du classement

Supabase (projet « 404 », schéma `lighter`, non exposé à l'API REST). Une seule fonction Edge : `lh` (`lh/index.ts`).

- `schema.sql` : la table `lighter.players`.
- Actions (POST JSON) : `join` (preuve de propriété du compte via un jeton d'auth Lighter, renvoie une clé secrète), `push` (envoi des trades avec la clé), `board`, `player`, `leave`.
- Le PnL de chaque période est aussi relu chez Lighter (`/api/v1/pnl`, public) pour repérer les écarts.
- Aucune clé API Lighter n'est stockée : seule l'empreinte (sha256) de la clé secrète du joueur.

Déploiement : `supabase functions deploy lh --no-verify-jwt` (la fonction fait sa propre vérification).
