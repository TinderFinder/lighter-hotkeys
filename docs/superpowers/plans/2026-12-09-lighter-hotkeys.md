# Lighter Hotkeys Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extension Chrome MV3 : touches long/short/close avec SL groupé (1 action) et compteur d'actions 60 s glissantes, rouge à 50.

**Architecture:** Iframe d'extension (overlay) qui tient clé, WebSocket Lighter et signer WASM. `content.js` relaie les touches ; `page-hook.js` (monde MAIN) compte les sendTx de l'interface Lighter. Logique pure (`counter.js`, `sizing.js`) testée avec `node --test`.

**Tech Stack:** JS vanilla (ES modules), Chrome MV3, WASM signer de `elliottech/lighter-go` (Go ≥ 1.23), Node 22+ pour les tests.

**Spec:** `docs/superpowers/specs/2026-12-09-lighter-hotkeys-design.md`

## Global Constraints

- Aucune requête en arrière-plan : seulement `orderBookDetails` + `nextNonce` au démarrage, et `nextNonce` après une erreur 21104.
- Prix de référence refusé s'il a plus de 1000 ms.
- Rouge à ≥ 50 actions sur 60 000 ms ; jamais de blocage.
- Taille = `available_balance × leverage × 0.98 / price`, arrondie vers le bas à `size_decimals`.
- Clé API seulement dans `chrome.storage.local`, lue seulement par l'iframe.
- Hosts : mainnet `https://mainnet.zklighter.elliot.ai` / `wss://mainnet.zklighter.elliot.ai/stream` chain 304 ; testnet `https://api.testnet.lighter.xyz` / `wss://api.testnet.lighter.xyz/stream` chain 300.

## Review Focus

- Touche pressée pendant la saisie dans un champ (input, textarea, contenteditable) → aucune action.
- `available_balance` à 0 ou taille sous `min_base_amount` → refus avec message, rien envoyé.
- SL en % capital avec levier 1 → écart = prix × X %, pas de division par 0 si levier vide (levier invalide → refus).
- `sendTxBatch` de l'interface avec N transactions → compteur +N.
- WebSocket coupé → touches refusées jusqu'au prochain prix frais.

---

### Task 1: counter.js

**Files:** Create `extension/counter.js`, Test `tests/counter.test.js`

**Interfaces — Produces:** `createCounter(windowMs = 60000)` → `{ add(n = 1, now = Date.now()), count(now = Date.now()), level(now) }` ; `level` renvoie `'ok'` (< 50) ou `'red'` (≥ 50).

- [ ] Tests : 3 ajouts → count 3 ; ajouts à t=0 puis count à t=60001 → 0 ; `add(5)` → 5 ; 50 ajouts → `'red'`, 49 → `'ok'`.
- [ ] `node --test tests/` échoue, implémenter, repasse.

### Task 2: sizing.js

**Files:** Create `extension/sizing.js`, Test `tests/sizing.test.js`

**Interfaces — Produces:**
- `computeOrder({ side, bid, ask, balance, leverage, slMode, slValue, sizeDecimals, priceDecimals, minBase })` → `{ ok: true, baseAmount, price, slTrigger, slPrice, entryLimit }` (entiers mis à l'échelle) ou `{ ok: false, reason }`.
- `side` ∈ `'long'|'short'` ; `slMode` ∈ `'capitalPct'|'usd'`.
- Référence : ask pour long, bid pour short. Écart SL : `capitalPct` → `ref × slValue/100 / leverage` ; `usd` → `slValue`. Long : SL = ref − écart ; short : ref + écart. `entryLimit` = ref × 1.01 (long) / 0.99 (short). `slPrice` = SL × 0.99 (long) / 1.01 (short).
- Refus : levier ≤ 0, balance ≤ 0, taille < minBase, SL ≤ 0.

- [ ] Tests : balance 1000, lev 50, ask 2000, sizeDecimals 4 → base 24.5 ETH → `baseAmount` 245000 ; capitalPct 1 → SL 1999.6 ; usd 5 short bid 2000 → SL 2005 ; balance 0 → `ok:false`.
- [ ] Échoue, implémenter, repasse.

### Task 3: signer WASM

**Files:** Create `extension/signer/lighter-signer.wasm`, `extension/signer/wasm_exec.js`, `extension/signer.js`

**Interfaces — Produces:** `loadSigner()` → objet global avec `CreateClient`, `SignCreateGroupedOrders`, `SignCreateOrder`, `SignUpdateLeverage`, `CreateAuthToken` (args : voir spec).

- [ ] Cloner `elliottech/lighter-go`, `GOOS=js GOARCH=wasm go build -trimpath -o lighter-signer.wasm ./wasm/`, copier `wasm_exec.js` de la même version de Go.
- [ ] Vérif : script Node qui charge le wasm et appelle `CreateClient("", <clé de test générée>, 300, 4, 0)` sans erreur de chargement.

### Task 4: extension (manifest, content, page-hook, overlay)

**Files:** Create `extension/manifest.json`, `content.js`, `page-hook.js`, `overlay.html`, `overlay.js`, `overlay.css`, `lighter.js` (REST + WS + envoi).

- `manifest.json` : MV3, matches `https://app.lighter.xyz/*`, `page-hook.js` en `world: "MAIN"`, `storage`, host_permissions des 2 hosts API, CSP `script-src 'self' 'wasm-unsafe-eval'`, `overlay.html` web-accessible pour app.lighter.xyz seulement.
- `page-hook.js` → `window.postMessage({ src: 'lh-hook', n })` pour chaque sendTx (fetch `/sendTx` = 1, `/sendTxBatch` = taille de `tx_types`, WS `jsonapi/sendtx` = 1, `jsonapi/sendtxbatch` = taille).
- `content.js` → injecte l'iframe, relaie `lh-hook` et les touches (`{ type: 'key', action }`) à l'iframe ; ignore les champs de saisie.
- `overlay.js` → réglages (clé, index, compte, réseau, levier, mode/valeur SL, touches), compteur affiché toutes les 250 ms, envoi des ordres via `lighter.js`.

- [ ] Vérif : charger l'extension non empaquetée dans Chrome, ouvrir app.lighter.xyz/trade/ETH : overlay visible, compteur à jour, aucune erreur console. Ordres testés seulement sur testnet par l'utilisateur.
