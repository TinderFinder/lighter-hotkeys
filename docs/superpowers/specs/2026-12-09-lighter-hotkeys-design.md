# Lighter Hotkeys — design

Date : 2026-12-09. Statut : brouillon à valider.

## Intention

Trader ETH (et les autres marchés) sur app.lighter.xyz plus vite : une touche ouvre un long ou un short au marché avec le stop loss déjà posé, réglé à l'avance. En même temps, savoir à chaque instant combien d'actions ont été faites sur les 60 dernières secondes, pour rester sous la limite de Lighter.

Pourquoi : le compte Standard de Lighter accepte 60 requêtes par minute glissante. Au-delà, Lighter répond HTTP 429 et bloque environ 60 s (docs.lighter.xyz/developers/reference/rate-limits.md). Le trader veut un garde-fou visuel, pas un blocage.

## Objectifs

1. Une touche pour long, une pour short, une pour fermer. Les touches se règlent dans l'overlay.
2. Chaque entrée = ordre au marché + stop loss reduce-only, envoyés dans **un seul ordre groupé** (OTO, `L2CreateGroupedOrders`). Coût : **1 action**.
3. Le SL est calculé **au moment de l'appui**, à partir du prix en direct (≤ quelques centaines de ms). Si le prix n'est pas frais, l'ordre n'est pas envoyé.
4. Taille : 100 % du capital disponible × levier. Levier réglable (50 par défaut).
5. Deux modes de SL, au choix dans l'overlay :
   - **% du capital** : perte max si le SL est touché = X % du capital. Écart de prix = prix × X % / levier.
   - **Écart en $** : SL à N $ du prix d'entrée (ex. long à 3 400 $, N = 5 → SL à 3 395 $).
6. Compteur d'actions sur 60 s glissantes, visible en permanence. Il devient **rouge à 50**. Il compte les ordres envoyés par l'extension **et** ceux faits à la main dans l'interface Lighter (déplacer un SL, annuler, changer le levier…).

## Non-objectifs

- Pas d'affichage du PnL (visible sur le graphique).
- Pas de trailing stop : le SL ne bouge plus après l'entrée.
- Pas de blocage à 60 : le rouge est un avertissement seulement.
- Pas de take profit, pas d'ordres limit, pas de multi-comptes.

## Anti-objectifs (échec même si « ça marche »)

- L'extension consomme elle-même des requêtes en arrière-plan (polling) et rapproche le trader de la limite.
- Un SL posé à partir d'un prix vieux de plusieurs secondes.
- La clé API lisible par la page Lighter ou par un autre site.
- Une touche qui part pendant qu'on tape dans un champ texte.

## Contraintes (doc Lighter)

- Compte Standard : 60 requêtes / minute glissante. Les lectures REST comptent aussi. Pas de pondération pour Standard.
- Limite par type de transaction : 40/min par défaut ; `L2UpdateLeverage` 40/min.
- Toute action = une transaction `sendTx` : `L2CreateOrder`, `L2CancelOrder`, `L2ModifyOrder` (déplacer un SL), `L2UpdateLeverage`, `L2CreateGroupedOrders`. Dans un `sendTxBatch`, chaque transaction compte.
- Clés API utilisables : index 4 à 254 (0 à 3 réservés aux apps Lighter). Clé enregistrée sur le compte via l'interface Lighter.
- Nonce par clé : `nextNonce` (1 requête) au démarrage, puis +1 en local à chaque envoi.
- Signature : signer WASM compilé depuis `elliottech/lighter-go` (`GOOS=js GOARCH=wasm`, Go ≥ 1.23). Pas de .wasm prêt à l'emploi publié. Fonctions : `CreateClient`, `SignCreateGroupedOrders`, `SignCreateOrder`, `SignUpdateLeverage`, `CreateAuthToken`.
- SL : ordre type 2 (stop-loss market), `reduceOnly = 1`, déclenché sur le **mark price**. `price` = pire prix accepté une fois déclenché.
- Ordre au marché : type 1, IOC, `price` = pire prix accepté (meilleur ask × 1,01 pour un achat, bid × 0,99 pour une vente).
- Un ordre reduce-only est annulé par Lighter quand la position revient à zéro (statut `canceled-reduce-only`).
- Prix en direct : WebSocket `wss://mainnet.zklighter.elliot.ai/stream`, canal `ticker/{market}` (mis à jour à chaque changement du carnet). Les messages reçus ne comptent pas dans la limite.
- Capital : canal `user_stats/{account}` (`available_balance`). Positions : `account_all/{account}`.
- Envoi : `{"type":"jsonapi/sendtx", ...}` sur le même WebSocket (pas de requête REST en plus).

## Approches envisagées

1. **API avec clé (choisie par l'utilisateur).** L'extension signe et envoie elle-même. Rapide, entrée + SL = 1 action, prix frais du WebSocket. La clé vit dans le navigateur.
2. Piloter l'interface Lighter (remplir et cliquer les champs). Pas de clé, mais lent, entrée + SL = 2 actions, casse au moindre changement d'interface. Écartée.
3. Trailing stop côté extension ou côté Lighter. Hors sujet : l'utilisateur veut un SL fixe calculé à l'appui. Écartée.

## Ce qui a été décidé par l'utilisateur

- Envoi par l'API avec une clé API.
- SL en % : **% du capital** (pas % du prix).
- Second mode de SL : écart en $ par rapport au prix au moment de l'appui.
- À 50 actions / 60 s : rouge seulement, aucun blocage.
- Touches configurables.
- Prix toujours à jour à l'appui, sans requêtes inutiles.

## Architecture (choix de Claude, à corriger si besoin)

Extension Chrome Manifest V3, JavaScript sans framework ni étape de build.

```
lighter-hotkeys/
  manifest.json
  content.js        // sur app.lighter.xyz : touches + injection de l'overlay
  page-hook.js      // monde MAIN : compte les sendTx envoyés par l'interface Lighter
  overlay.html/.js/.css  // iframe extension : réglages, compteur, WebSocket, signature
  signer/lighter-signer.wasm + wasm_exec.js
  counter.js        // fenêtre glissante 60 s (fonction pure, testée)
  sizing.js         // calcul taille + SL (fonctions pures, testées)
  tests/*.test.js   // node --test
```

- **L'overlay est une iframe de l'extension** (`chrome-extension://…/overlay.html`) posée sur la page, déplaçable. Elle tient la clé, le WebSocket et le signer. La page Lighter ne peut pas lire son contenu (origine différente).
- `content.js` écoute le clavier sur la page et transmet « long / short / close » à l'iframe. Il ignore les touches quand le focus est dans un `input`, `textarea` ou `contenteditable`.
- `page-hook.js` enveloppe `fetch` et `WebSocket.prototype.send` de la page pour repérer les envois `sendTx` / `sendTxBatch` / `jsonapi/sendtx` de l'interface Lighter. Il ne lit ni ne modifie le contenu : il compte (1 par transaction, N pour un batch) et prévient l'overlay.
- Le compteur garde les horodatages des 60 dernières secondes. Couleur : normal < 50, rouge ≥ 50.

### Démarrage (coût : environ 3 requêtes, une seule fois par onglet)

1. `GET /api/v1/orderBookDetails` → `market_id`, décimales, minimums (mis en cache).
2. `GET /api/v1/nextNonce` → nonce de départ.
3. Ouverture du WebSocket, abonnements `ticker/{market}`, `user_stats/{account}`, `account_all/{account}` (jeton d'auth créé en local par `CreateAuthToken`, sans requête).

Ces requêtes comptent aussi dans le compteur.

### Appui sur « long »

1. Prix de référence = dernier meilleur ask reçu. S'il a plus de **1 s**, refus et message « prix pas à jour ».
2. Position déjà ouverte sur ce marché ? → refus (évite de doubler par erreur). *Choix de Claude.*
3. Taille = `available_balance × levier × 0,98 / prix` (2 % de marge pour les frais et l'écart), arrondie vers le bas aux décimales du marché. *Choix de Claude.*
4. SL = prix − écart (mode % capital : écart = prix × X % / levier ; mode $ : écart = N).
5. Signature de l'OTO : enfant 1 = market buy IOC (prix max = ask × 1,01) ; enfant 2 = stop-loss sell reduce-only, même taille, `triggerPrice` = SL, `price` = SL × 0,99.
6. Envoi par WebSocket, compteur +1, nonce +1. Affichage du résultat (accepté / code d'erreur).

« Short » est le miroir (bid, SL au-dessus). « Close » : market reduce-only de la taille de la position, côté opposé. Le SL reduce-only est annulé par Lighter quand la position tombe à zéro.

### Changement de levier

Quand l'utilisateur change le levier dans l'overlay : 1 transaction `L2UpdateLeverage` (marge croisée), seulement à ce moment, pas à chaque trade. Compteur +1.

### Erreurs

- Nonce refusé (21104) : 1 requête `nextNonce`, puis l'ordre n'est **pas** renvoyé tout seul. Message à l'écran.
- 429 / 405 : message « limite atteinte, attendre ».
- WebSocket coupé : reconnexion automatique avec délai croissant. Tant que le prix n'est pas revenu, les touches sont refusées.

### Stockage de la clé

`chrome.storage.local`, lu seulement par l'iframe de l'extension. Pas de chiffrement par mot de passe (en V1). Recommandation dans l'overlay : une clé dédiée, index 4 à 254, que l'on peut révoquer depuis Lighter.

## Vérification

- Tests `node --test` : `counter.js` (fenêtre glissante, seuil 50), `sizing.js` (taille, arrondis, SL dans les deux modes, long et short).
- **Essai sur le testnet Lighter** (`api.testnet.lighter.xyz`, chain ID 300) avant le mainnet : réglage « testnet » dans l'overlay. Vérifier : ordre groupé accepté, SL visible dans l'interface, compteur qui bouge quand on déplace un SL à la main, annulation automatique du SL après close.
- Claude ne passe aucun ordre réel. Le premier ordre mainnet est fait par l'utilisateur.

## Autres choix de Claude (relecture builder)

- « Capital » = `available_balance` de `user_stats` au moment de l'appui.
- Touches par défaut : `L` long, `S` short, `C` close, modifiables. Marché = celui de l'URL (`/trade/ETH` → ETH).
- Go 1.23+ sera installé (winget) pour compiler le signer ; le `.wasm` compilé est rangé dans le dossier de l'extension.
- Installation : « Charger l'extension non empaquetée » dans `chrome://extensions` (mode développeur).

## Laissé au builder

- Format exact des messages `fetch` / WebSocket de l'interface Lighter (à observer dans l'onglet réseau).
- Détails d'intégration du signer WASM dans une page d'extension (CSP `wasm-unsafe-eval`).
- Style visuel de l'overlay (sobre, sombre, lisible d'un coup d'œil).

## Points à confirmer au premier essai (non documentés)

- Les requêtes de l'interface web comptent-elles dans le même quota de 60 que l'API ?
- Taille de l'enfant SL dans un OTO : doit-elle égaler l'entrée ?
- `user_stats` et `account_all` demandent-ils un jeton d'auth ?
- CORS : l'iframe d'extension peut-elle appeler l'API REST (sinon, passer les deux requêtes de démarrage par le service worker).
