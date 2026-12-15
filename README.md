<div align="center">

# ⌨️ Lighter Hotkeys

**Trade sur [Lighter](https://app.lighter.xyz) au clavier : une touche = long, short ou close, stop loss compris.**

<br>

<a href="https://github.com/TinderFinder/lighter-hotkeys/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20%20T%C3%89L%C3%89CHARGER%20L'EXTENSION-2b6cff?style=for-the-badge" height="56" alt="Télécharger l'extension"></a>

<sub>Gratuit · Chrome, Brave, Edge · 2 minutes</sub>

</div>

## 🚀 Installer en 2 minutes

| | |
|---|---|
| **1** | Clique le bouton bleu **TÉLÉCHARGER L'EXTENSION** ci-dessus. Un fichier `lighter-hotkeys-main.zip` se télécharge. |
| **2** | Fais clic droit sur le ZIP → **Extraire tout**. Range le dossier obtenu dans un endroit où il restera (ex. `Documents`). **Ne le supprime jamais** : Chrome lit l'extension dedans. |
| **3** | Dans Chrome, colle `chrome://extensions` dans la barre d'adresse et appuie sur Entrée. |
| **4** | En haut à droite, active **Mode développeur**. |
| **5** | Clique **Charger l'extension non empaquetée**, ouvre le dossier extrait et sélectionne le sous-dossier **`extension`**. |
| **6** | Va sur [app.lighter.xyz/trade/ETH](https://app.lighter.xyz/trade/ETH) et appuie sur **F5**. L'overlay apparaît en haut à droite. ✅ |

Il reste à le brancher sur ton compte : ouvre **⚙ Réglages** dans l'overlay et suis [**Trouver ton index de compte**](#2-trouver-ton-index-de-compte) puis [**Créer ta clé API**](#3-créer-ta-clé-api) (5 minutes).

> Pourquoi pas un bouton « Installer » direct ? Chrome n'autorise l'installation en un clic que depuis le Chrome Web Store. Hors Web Store, le mode développeur est obligatoire.

> ⚠️ Cette extension passe de **vrais ordres**, sans confirmation, avec par défaut 98 % de ton capital × le levier. Commence avec un petit montant. Ce n'est pas un conseil financier ; tu es seul responsable de tes trades.

**Mettre à jour** : quand une nouvelle version sort, un bandeau bleu apparaît en bas de l'overlay.
1. Clique **Mettre à jour**. Un petit fichier `Mettre-a-jour-Lighter-Hotkeys.bat` se télécharge (si Chrome demande, clique **Conserver**).
2. Ouvre-le. Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires** → **Exécuter quand même**. Le script retrouve tout seul le dossier de l'extension (il le lit dans ton profil Chrome / Edge / Brave), vérifie que c'est bien Lighter Hotkeys, télécharge la dernière version depuis GitHub et remplace les fichiers. Tes réglages sont gardés.
3. Quand la fenêtre affiche « Termine », clique **Appliquer** dans le bandeau : l'extension et la page se rechargent.

Si le script échoue, à la main : `chrome://extensions` → **Détails** → ligne **« Chargée depuis »** → copie le dossier `extension` du ZIP à cet endroit → ↻ → F5.

---

<br>

# 📖 Documentation

## 1. Ce que fait l'extension

- **Une touche = un trade** : long, short ou close, au marché. Le stop loss part **dans le même ordre** que l'entrée.
- **Compteur d'actions** sur 60 secondes glissantes. Il devient rouge à 50. Lighter limite les comptes Standard à 60 requêtes par minute.
- Capital disponible, PnL de la position en direct ($ et %), horloge à la seconde calée sur le serveur Lighter.
- Levier et stop loss réglables en un clic.
- Fenêtre déplaçable, redimensionnable, et qu'on peut fermer.
- Fond qui change selon que le trade gagne ou perd.
- Bandeau de mise à jour, fenêtre « Nouveautés » après chaque mise à jour, et bouton **📝 Notes** pour l'historique des versions.

---

## 2. Trouver ton index de compte

Lighter identifie ton compte par un numéro, l'**index du compte**.

1. Copie l'adresse de ton wallet, celle qui commence par `0x`.
   - Sur `app.lighter.xyz`, elle s'affiche en haut à droite une fois connecté.
   - Dans **Phantom**, clique sur le nom du compte et prends l'adresse **Ethereum**, qui commence par `0x`. Pas l'adresse Solana.
2. Ouvre cette adresse dans Chrome, en remplaçant `TON_ADRESSE` par la tienne :
   ```
   https://mainnet.zklighter.elliot.ai/api/v1/accountsByL1Address?l1_address=TON_ADRESSE
   ```
3. Dans la réponse, repère `"index":` suivi d'un nombre, par exemple `"index":123456`. Ce nombre est ton **index du compte**.
   - Si tu vois plusieurs comptes (des sous-comptes), prends celui qui a `"account_type":0`.

---

## 3. Créer ta clé API

L'extension signe les ordres avec une **clé API**, pas avec ton wallet. Cette clé agit sur ton compte Lighter : protège-la comme un mot de passe.

1. Sur `app.lighter.xyz`, va dans les paramètres de ton compte, section **API Keys**.
2. Crée une nouvelle clé :
   - coche **ECDSA** ;
   - choisis un **index entre 4 et 254**, par exemple 4 ou 5. Les index 0 à 3 sont réservés à Lighter.
3. Ton wallet te demande de signer : accepte.
4. Lighter affiche la **clé privée** de la clé API. **Copie-la tout de suite.**
   - Une clé ECDSA fait **64 caractères** (chiffres et lettres a-f), avec ou sans `0x` devant.
   - Si tu as copié 42 caractères commençant par `0x`, c'est l'adresse publique de la clé, pas la clé privée.

🔒 **Ne partage jamais cette clé privée**, ni sur Discord, ni dans un chat, ni dans une capture d'écran. Si elle fuit, supprime la clé dans Lighter, section API Keys, et crée-en une nouvelle.

---

## 4. Régler l'overlay

Dans l'overlay, ouvre **⚙ Réglages** :

| Champ | Quoi mettre |
|---|---|
| Réseau | `mainnet` (le testnet est un compte séparé) |
| Index du compte | le nombre trouvé à l'étape 2 |
| Index clé API | l'index choisi à l'étape 3 (ex. `4`) |
| Clé privée API | colle la clé privée de l'étape 3 |
| Touches long / short / close / reverse | par défaut `L`, `S`, `C`, `R` |

Clique **Enregistrer et connecter**. Si tout est bon :
- « **Prêt.** » s'affiche en bas ;
- le prix bouge ;
- « Capital » montre ton capital total (avant le trade) ; pendant un trade, le gain en $ s'affiche à côté et « Si clôture » donne ton capital si tu fermais maintenant ;
- la ligne réseau indique « mainnet · connecté ».

La clé privée reste **uniquement dans ton navigateur** (`chrome.storage.local`). Elle n'est envoyée nulle part : l'extension s'en sert seulement pour signer les ordres sur ton PC.

### Messages d'erreur fréquents

| Message | Solution |
|---|---|
| « la clé privée ne correspond pas à la clé n°X » | Mauvaise clé collée, ou mauvais index. Recrée une clé et colle la clé privée tout de suite. |
| « aucune clé API à l'index X » | L'index ne correspond à aucune clé de ton compte. Vérifie l'index dans Lighter. |
| `code 21120 invalid signature` | Même cause : la clé ou l'index est faux. |
| « Prix pas à jour : ordre non envoyé » | Le prix reçu a plus de 1 s. Attends que la connexion revienne. |
| « limite Lighter atteinte » | Plus de 60 requêtes en une minute. Attends que le compteur redescende. |

---

## 5. Utilisation

- **L** : long au marché, avec le stop loss posé dans le même ordre (1 action).
- **S** : short au marché, avec le stop loss (1 action).
- **C** : ferme toute la position au marché (1 action). Lighter annule le stop loss automatiquement.
- **R** : reverse. Ferme la position et ouvre aussitôt le sens inverse, avec **ses propres réglages** (rang « Reverse » : mise, levier, stop loss). 2 actions, 3 si le levier du reverse diffère de celui chez Lighter. Le trade suivant en L/S remet ton levier normal (1 action de plus).
- Les touches marchent partout sur la page Lighter, même après un clic sur le graphique, sauf pendant que tu écris dans un champ texte.
- Elles sont refusées si une position est déjà ouverte sur le marché (pour éviter de doubler par erreur), si le prix n'est pas à jour, ou si le capital est trop faible.

**Mise** : le curseur choisit le % du capital disponible mis dans chaque trade (100 % par défaut). **Taille** = capital disponible × % misé × levier × 0,98 / prix. Les 2 % restants servent de marge pour les frais et l'écart de prix.

**Levier** : boutons − / +. Le nouveau levier est envoyé à Lighter 1,5 s après ton dernier clic, ce qui coûte 1 action. Le levier est propre à chaque marché chez Lighter : renvoie-le si tu changes de marché.

**Stop loss**, deux modes (bouton à droite de la valeur) :
- `% cap` : tu perds X % de ton capital si le SL est touché. À levier 50, 1 % du capital correspond à un mouvement de prix de 0,02 %, ce qui est très serré.
- `$` : le SL est placé à N dollars du prix d'entrée.

La ligne « SL à ±… $ du prix » montre où tomberait le SL à cet instant.

**⚡ SL rapide** (bouton à côté de « Stop loss », orange = activé) : Lighter déclenche son SL sur le *prix mark*, qui suit le carnet avec du retard (lissage sur 8 min, prix des autres plateformes) : le prix peut traverser ton SL pendant plus d'une seconde sans fermer. Avec le SL rapide, l'extension ferme elle-même au marché dès que le carnet touche ton SL (meilleur acheteur pour un long, meilleur vendeur pour un short), en 1 action. Le SL Lighter reste posé en secours (PC éteint, onglet fermé) ; le premier qui se déclenche ferme, l'autre est annulé. Marche pour les trades ouverts avec L / S / R, sur le marché affiché, tant que l'onglet Lighter est ouvert.

**Sessions de trading** : automatiques. Une session **démarre toute seule à ton premier trade** (capital noté juste avant) et **se termine toute seule après 30 min sans trade et sans position ouverte**, coupée à la clôture de ton dernier trade : le temps passé ailleurs ne compte pas, et un trade d'une heure ne coupe jamais la session. Ça marche aussi si tu fermes Lighter ou éteins le PC : la session est rangée au retour. Les boutons **▶ Démarrer** / **■ Terminer** restent là pour forcer à la main. Une session sans aucun trade n'est pas gardée. **Seuls les trades ouverts au marché comptent** (touches L/S, ou ordre au marché / IOC dans Lighter) : un ordre limite ou stop posé à l'avance (ex. acheter si le BTC tombe à 40 000) ne démarre pas de session et ne la prolonge pas quand il se déclenche. Il reste dans l'historique, en grisé.
- Résultat d'une session = capital de fin − capital de départ − dépôts + retraits. Ajouter ou retirer de l'argent ne compte donc jamais comme gain ou perte.
- Les dépôts et retraits sont détectés tout seuls quand aucune position n'est ouverte et que l'overlay est ouvert. Un dépôt fait pendant un trade ou pendant que Lighter est fermé n'est pas détecté.

**👤 Profil** (bouton 👤 sous l'overlay, ou dans le Journal) : ta page de joueur. Pseudo (✎), ancienneté, style (Scalpeur, Day trader…), capital, niveau. Sur la période choisie (1J, 7J, 30J, Tout ou dates perso) : PnL réalisé et ROI, winrate, PnL latent, calendrier du mois, trades gagnants / perdants, volume long / short, durées médianes, levier médian, ROI médian, meilleur trade, graphique du PnL cumulé ou du capital, répartition des trades par résultat, marchés les plus tradés, discipline (trades de moins de 30 s, série de pertes, pire trade), et un tableau par marché. Onglets Activité (tous les trades) et Positions (ouvertes).

**🏆 Classement** (bouton 🏆 sous l'overlay, ou dans le Profil) : tous les joueurs inscrits, triables par chaque colonne (PnL $, PnL %, winrate, trades, volume, profit factor, meilleur / pire trade, gain moyen, série gagnante, jours verts, temps en trade, durée moyenne, temps de jeu), sur le jour, la semaine, le mois ou le total. Podium des 3 premiers en cartes de joueur. Clic sur un joueur : son profil complet.
- **Pas de compte à créer** : ton compte Lighter est ton identité. Pour t'inscrire : overlay → ⚙ → **🏆 Classement : rejoindre** (mainnet, connecté). Lighter confirme que le compte est à toi ; ta clé API ne quitte jamais ton PC.
- Au moment de rejoindre, tu choisis ton pseudo, puis : **garder tes stats** ou **repartir de zéro** (tout est effacé, avec une confirmation).
- Ensuite tes trades sont envoyés tout seuls. **Sur un autre PC** : remets ta clé API et rejoins à nouveau avec « Oui, les garder » : ton historique revient.
- ✓ à côté du PnL : confirmé par Lighter. ⚠ : écart entre les trades envoyés et le PnL lu chez Lighter.
- **Quitter le classement** (⚙) supprime tes données du serveur.

**📒 Journal** : ouvre une page avec le calendrier de toute l'année (chaque jour en vert ou rouge avec son gain ou sa perte en $ et en % du capital du début de journée ; par mois : total, temps en trade, % gagnants avec le nombre de gagnants et de perdants), tes chiffres clés (dont le plus long trade, la durée moyenne d'un trade, le nombre de gagnants et de perdants, le temps de trading de l'année et le temps total, toutes sessions additionnées, et le **temps passé en trade**, position ouverte, par mois, sur l'année et au total), la liste des sessions, et le détail des trades quand tu cliques sur un jour ou une session. **⬇ Exporter en Excel** crée un fichier avec 5 onglets : Calendrier (mois × jours), Sessions, Jours, Trades, Dépôts et retraits.

**10 derniers trades** : cachés par défaut, affichés en bas de l'overlay quand tu appuies sur **Tab** (touche modifiable dans ⚙ Réglages : clique dans le champ puis appuie sur n'importe quelle touche, Échap pour annuler ; case « bascule » cochée = un appui affiche, un autre cache ; décochée = visible tant que la touche est maintenue). Chaque trade fermé avec son sens, sa mise (marge engagée = taille × prix / levier), son levier, sa durée, sa performance en % de la mise et son PnL réel (variation du capital entre l'ouverture et la fermeture, frais compris). L'overlay les enregistre lui-même à partir des positions qu'il reçoit déjà : aucune action Lighter en plus, mais un trade ouvert et fermé pendant que Lighter n'est pas ouvert n'apparaît pas.

**Compteur** : il compte tes ordres, les requêtes de l'extension, et ce que tu fais à la main dans Lighter (déplacer un SL, annuler…). Il devient rouge à 50 et ne bloque rien. Il ne compte pas les lectures que fait l'interface Lighter elle-même.

**Fenêtre** :
- déplace-la par la barre du haut ;
- agrandis-la ou rétrécis-la par le coin bleu en bas à droite : elle garde toujours la même forme et tout son contenu grandit ou rétrécit avec elle ;
- ferme-la avec ✕, et rouvre-la avec le bouton **LH** au bord droit de l'écran. Quand elle est fermée, les touches restent actives.

**Fond** : l'image `extension/img/win.jpg` apparaît en fondu quand le trade gagne, et `extension/img/lose.jpg` quand il perd. Remplace ces fichiers par tes propres images si tu veux, en gardant les mêmes noms.

---

## Développement

**Publier une version** : ajoute une entrée en haut de `extension/changelog.json`, mets le même numéro dans `extension/manifest.json` (`"version"`), puis pousse sur `main`. Les overlays déjà installés vérifient GitHub à chaque chargement de Lighter et affichent le bandeau. `npm test` vérifie que les deux numéros correspondent.

```
npm test        # counter, sizing, PnL, signer (hors ligne)
```

Le signer `extension/signer/lighter-signer.wasm` est compilé depuis [elliottech/lighter-go](https://github.com/elliottech/lighter-go) (commit `b1223ce`, Go 1.27.5), avec le patch `signer-patch/signer-getapikeypublic.patch` appliqué :

```
git apply signer-getapikeypublic.patch
GOOS=js GOARCH=wasm go build -trimpath -o lighter-signer.wasm ./wasm/
```

`wasm_exec.js` doit venir de la même version de Go. Le patch ajoute `GetApiKeyPublic`, qui sert à vérifier à la connexion que la clé collée est bien celle enregistrée chez Lighter.

Design et plan : `docs/superpowers/`.
