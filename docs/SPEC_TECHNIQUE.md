# Crypto Dashboard — Spécification technique et plan de mise en œuvre

Version 1.1 · 18/12/2026 · Complète `SPEC_FONCTIONNELLE.md`.
Portée : de la première ligne de code au déploiement de production et à l'exploitation. **Aucun code n'est écrit à ce stade.**

Les points marqués **[À VÉRIFIER]** sont des hypothèses sur des API externes que la phase 0 (spikes) doit confirmer avant de s'engager.

---

## 1. Contexte et contraintes

| Sujet | Décision / contrainte |
|---|---|
| Hébergement | **GitHub Pages** (statique uniquement, aucun serveur). Compte `jmarvillier` ; `dashboard-weex` utilise déjà Pages (précédent). `gh` est authentifié (scopes `repo`, `workflow`, `read:org`, `gist`). |
| Dépôt | Nouveau dépôt **public** `jmarvillier/crypto-bias-dashboard` (Pages gratuit sur dépôt public ; **le code est donc public : aucun secret côté client, jamais**). |
| Données | API **publiques** des bourses (REST + WebSocket) appelées directement par le navigateur. Pas de clé API. |
| Données non disponibles en direct | Historique de heatmap, liquidations/CVD historiques, flux ETF (Farside) → **collecteur** (phase 3/4, voir §8). |
| Existant réutilisable | `jmarvillier/crypto-candles` (OHLCV OKX versionné, perp USDT 2020+ et XPERP EEA) → source d'historiques profonds et de données de validation ; `jmarvillier/okx-tv-bridge` (Cloudflare Worker) → savoir-faire pour un éventuel proxy ; prototype `dashboard-prototype/index.html` → référence fonctionnelle et base de rendu canvas. |
| Utilisateur | Usage personnel, éventuellement partagé par lien. Pas de compte, pas de backend applicatif. |
| Prototype | Fichier unique ~900 lignes, vanilla JS + canvas 2D, données simulées. Il n'est **pas** la base de code finale mais son comportement fait foi. |

---

## 2. Choix techniques

| Domaine | Choix | Raison |
|---|---|---|
| Langage | **TypeScript** (mode strict) | Le prototype manipule beaucoup de séries ; les types évitent les erreurs d'unités et de formats entre bourses. |
| Build | **Vite** (+ `vite build`, sortie statique) | Rapide, ES modules, déploiement trivial sur Pages, pas de configuration lourde. |
| UI | **Vanilla TS + Web Components légers ou petites fonctions de rendu**, sans framework | Dashboard dense à mises à jour fréquentes ; le prototype montre que le canvas 2D direct suffit. Évite poids et surcoût de réconciliation. (Alternative acceptable : Preact, 4 ko.) |
| Graphiques | **Canvas 2D maison** (réutilise le code du prototype), pas de librairie | Besoins très spécifiques (tunnels remplis, murs de heatmap, pivots avec étiquettes) ; contrôle total des performances. Option à évaluer en spike : `lightweight-charts` (TradingView) pour la carte Prix si le coût de maintenance du canvas est trop élevé. |
| État | Store minimal maison (objet + abonnements typés) | Peu d'états globaux : actif, timeframe, config, séries. |
| Tests | **Vitest** (unitaires), **Playwright** (e2e/visuel), jeux de données figés (« golden files ») | Les calculs (EMA, pivots, notation) doivent être exacts et non régressifs. |
| Qualité | ESLint + Prettier + `tsc --noEmit`, hooks `pre-commit` (lint-staged), Conventional Commits | |
| CI/CD | **GitHub Actions** (lint, types, tests, build, déploiement Pages officiel `actions/deploy-pages`) | |
| Gestionnaire de paquets | `npm` (déjà présent : Node 26, git 2.56, gh 2.106) avec `package-lock.json` versionné | |

---

## 3. Architecture

### 3.1 Vue d'ensemble

```
Navigateur (GitHub Pages, fichiers statiques)
 ├─ UI (cartes, canvas, réglages)            ← lit le Store
 ├─ Core (fonctions pures, sans I/O)
 │    indicateurs (EMA, ATR, MACD, OBV, WaveTrend) · pivots · tunnels MTF
 │    règles de notation · alertes · biais global
 ├─ Store (état + séries en mémoire + cache IndexedDB)
 ├─ Data (adaptateurs bourses)  ──REST/WS──▶  OKX · Binance · Bybit · Bitget · Hyperliquid
 └─ Données collectées (JSON statiques)  ◀──  branche `data` du dépôt (écrite par GitHub Actions / collecteur)
```

Règle d'or : **le Core ne connaît ni le réseau ni le DOM**. Il prend des séries normalisées et renvoie des valeurs. C'est ce qui rend les règles testables, backtestables et portables (un futur collecteur serveur peut réutiliser le Core pour des alertes hors navigateur).

### 3.2 Arborescence cible du dépôt

```
crypto-bias-dashboard/
├─ .github/workflows/        ci.yml · deploy.yml · collect-daily.yml · collect-intraday.yml
├─ docs/                     SPEC_FONCTIONNELLE.md · SPEC_TECHNIQUE.md · ADR/ · RUNBOOK.md
├─ public/                   favicon, manifest, _headers (si hébergeur alternatif)
├─ src/
│  ├─ main.ts                bootstrap
│  ├─ config/                assets.ts (univers + mapping symboles) · thresholds.ts · defaults.ts
│  ├─ core/
│  │   ├─ types.ts           Candle, Series, Snapshot, Score, Alert…
│  │   ├─ indicators/        ema.ts · atr.ts · macd.ts · obv.ts · wavetrend.ts
│  │   ├─ vegas.ts           tunnels (basse/médiane/haute), alignement MTF
│  │   ├─ pivots.ts          pivots D/W/M/Y, niveaux P,R1-5,S1-5
│  │   ├─ scoring/           rules.ts (8 règles) · bias.ts · alerts.ts
│  │   └─ time.ts            bornes de périodes UTC
│  ├─ data/
│  │   ├─ adapters/          okx.ts · binance.ts · bybit.ts · bitget.ts · hyperliquid.ts (même interface)
│  │   ├─ ws/                manager.ts (reconnexion, backoff, heartbeat, multiplexage)
│  │   ├─ rest/              http.ts (retry, rate-limit, cache)
│  │   ├─ cache/             idb.ts (IndexedDB bougies)
│  │   ├─ collected/         fetch des JSON de la branche `data` (ETF, snapshots)
│  │   └─ hub.ts             orchestre : choisit sources, agrège, expose des flux normalisés
│  ├─ store/                 store.ts · selectors.ts · persist.ts (localStorage versionné + migrations)
│  ├─ ui/
│  │   ├─ app.ts · header.ts (actif, TF, pastille de biais, prix, sources, alertes) · biasbar.ts (verdict + familles + 8 notes + barre) · alerts-panel.ts · reading.ts
│  │   ├─ cards/             price.ts · book.ts · funding.ts · oi.ts · ls.ts · liq.ts · basis.ts · etf.ts
│  │   ├─ charts/            candles.ts · tunnels.ts · pivots.ts · heatmap.ts · bars.ts · lines.ts
│  │   ├─ settings/          panel.ts (tunnels/pivots) · persist
│  │   ├─ fullscreen.ts · tooltip.ts · popover.ts · format.ts
│  │   └─ styles/            tokens.css · layout.css · components.css
│  └─ test-utils/
├─ tests/
│  ├─ unit/                  indicateurs, pivots, tunnels, règles, biais
│  ├─ golden/                séries réelles figées + valeurs de référence TradingView
│  └─ e2e/                   Playwright (WS simulés)
├─ collector/                (phase 3/4) scripts de collecte réutilisant `core/`
├─ scripts/                  outils (génération de golden files, import crypto-candles)
├─ vite.config.ts · tsconfig.json · eslint.config.js · package.json
└─ README.md · CHANGELOG.md · LICENSE
```

### 3.3 Modèle de données normalisé (extrait)

```ts
type TF = '15m' | '1h' | '4h' | '1D' | '1W';
interface Candle { t: number /* ms, début de bougie UTC */; o: number; h: number; l: number; c: number; v: number; closed: boolean }
interface FundingPoint { t: number; rate: number /* fraction, pas % */; venue: Venue }
interface OIPoint { t: number; oiUsd: number; venue: Venue }
interface Liquidation { t: number; side: 'long' | 'short'; usd: number; price: number; venue: Venue }
interface BookLevel { price: number; usd: number }
interface Tunnel { lo: number[]; mid: number[]; hi: number[]; tf: string; ready: boolean /* historique suffisant */ }
interface ScoreResult { s: number /* -5..+5 */; why: string; inputs: Record<string, number> }
```
Conventions : prix en nombre flottant, tailles en **USD notionnel** partout (conversion contrats→USD dans les adaptateurs), temps en ms UTC, taux en fractions (0,0001 = 0,01 %).

### 3.3 bis Composants d'interface transverses
- **`popover.ts`** : gestionnaire unique des fenêtres flottantes (panneau d'alertes, liste des sources). Règles : fermeture par clic en dehors (écouteur `click` global avec `stopPropagation` sur le déclencheur et le contenu), touche Échap (écouteur en phase de capture, prioritaire sur la fermeture du plein écran) et nouveau clic sur le déclencheur ; `aria-expanded` sur le bouton, retour du focus au déclencheur à la fermeture ; fermeture automatique à l'ouverture d'une carte en plein écran.
- **`fullscreen.ts`** : classe `fs` sur la carte + voile, blocage du défilement de la page, redessin des canvases (`requestAnimationFrame`) à l'ouverture et à la fermeture ; Échap ferme d'abord les fenêtres flottantes puis le plein écran.
- **`header.ts`** : pastille de biais alimentée par le résultat de `scoreAll(snapshot, tf)` (verdict, score) ; le groupe de droite (badge, sources, alertes, notifications) passe à la ligne sur écran étroit ; en-tête `position: sticky`.
- **`biasbar.ts`** : rend dans l'ordre le bloc des notes (verdict, sous-scores des familles, 8 notes) (la barre de progression bear/neutre/bull a été retirée : redondante).

### 3.4 Interface d'un adaptateur de bourse

```ts
interface VenueAdapter {
  id: Venue;
  symbol(asset: Asset): string | null;                 // null = non listé
  candles(sym, bar, before?, limit?): Promise<Candle[]>;
  ticker$(sym): Stream<Ticker>;                         // WS
  book$(sym): Stream<BookSnapshot>;                     // WS, niveaux agrégés
  trades$(sym): Stream<Trade>;                          // WS (CVD)
  liquidations$(sym): Stream<Liquidation>;              // WS
  funding(sym): Promise<FundingPoint[]>;
  openInterest(sym, bar): Promise<OIPoint[]>;
  longShortRatio?(sym, bar): Promise<LSPoint[]>;        // optionnel selon bourse
  capabilities: Set<Capability>;                        // ce que la bourse fournit réellement
}
```
Le `hub` interroge `capabilities` pour savoir qui fournit quoi, agrège (moyenne pondérée OI pour le funding, somme pour OI/liquidations) et expose l'état de fraîcheur par flux.

---

## 4. Sources de données et correspondance avec les cartes

Les points d'API sont ceux **connus à date** ; toute ligne est à confirmer en phase 0 (CORS, limites, format).

| Carte | Donnée | Source principale | Mode | Notes |
|---|---|---|---|---|
| Prix | Bougies 15m…3D, 1W | OKX `/api/v5/market/candles` et `/history-candles` (300 / 100 par appel) | REST + WS (`candle*` sur l'endpoint *business*) | **Utiliser les barres UTC** `1Dutc`, `3Dutc`, `1Wutc` (les `1D` d'OKX s'ouvrent à 00:00 UTC+8, ce qui décalerait pivots et tunnels D/3D/W) **[À VÉRIFIER]** |
| Prix | Historique profond, validation | Dépôt `crypto-candles` (OHLCV versionné) | JSON/CSV statique | Sert aux tests golden, pas au live |
| Carnet | Order book | OKX `books5` / `books` (WS) ; Binance `@depth` ; Bybit `orderbook.50` | WS | Agrégation par pas de prix ; **historique des murs = enregistré** |
| Funding | Taux actuel + historique | OKX `/public/funding-rate(-history)` ; Binance `/fapi/v1/premiumIndex`, `/fapi/v1/fundingRate` ; Bybit `/v5/market/tickers`, `/funding/history` ; Hyperliquid `POST /info` | REST (poll 30–60 s) | Normaliser la période (1h/4h/8h) en taux annualisé ou « par 8 h » |
| OI vs prix | OI actuel + historique | OKX `/public/open-interest`, Rubik `/rubik/stat/contracts/open-interest-volume` ; Binance `/fapi/v1/openInterest`, `/futures/data/openInterestHist` ; Bybit `/v5/market/open-interest` | REST | Conversion contrats → USD par adaptateur |
| Ratio L/S | Ratio comptes long/short | OKX Rubik `long-short-account-ratio` ; Binance `/futures/data/globalLongShortAccountRatio` ; Bybit `/v5/market/account-ratio` | REST | WaveTrend calculé côté client |
| Liquidations | Flux et cumuls | OKX WS `liquidation-orders` ; Binance WS `@forceOrder` ; Bybit WS `allLiquidation` | WS | Historique = **enregistrement dès le lancement** ; sinon cumuls sur la session |
| Basis | Futures vs spot | `mark/index` OKX `/public/mark-price`, `/market/index-tickers` ; Binance `premiumIndex` | REST/WS | Basis = (futures − spot)/spot, annualisé en option |
| Flux ETF | Flux nets quotidiens BTC/ETH | **Farside Investors** (pas d'API, pas de CORS) | Collecteur planifié → JSON | Voir §8.2 |
| Prix global | Last, variation 24h | OKX `tickers` WS | WS | |

**Principes**
- Les sources sont **redondantes** : si OKX tombe, Binance prend le relais pour le prix et les bougies (même interface).
- Toute valeur agrégée garde la liste des bourses qui l'ont fournie (affichée dans l'infobulle).
- **Jamais de clé API dans le navigateur.** Si une source payante est un jour nécessaire (ex. Coinglass), elle passe par un proxy (Cloudflare Worker, secret côté Worker) — décision séparée, hors v1.

---

## 5. Calculs critiques (à implémenter avec exactitude)

### 5.1 EMA identique à TradingView
`ta.ema` de Pine s'initialise avec la **SMA des `length` premières valeurs**, puis `alpha = 2/(length+1)`. Le prototype initialise avec la première valeur : pour des périodes de 144/169 la différence s'estompe mais est visible sur peu d'historique. **Implémenter la SMA-seed** et ajouter un **échauffement** de ≥ 3 × période (≥ 5 × pour 169 en 3D) ; en dessous → `ready:false` (tunnel marqué « historique insuffisant », jamais affiché faux).

### 5.2 Tunnels MTF
- Pour un tunnel de timeframe `T` : récupérer les bougies `T` (OKX UTC), EMA144, EMA169 et EMA233 sur les **clôtures** de `T`, plus la **bougie en formation** recalculée à chaque tick (`close = last`).
- Courbes : `haute = max(EMA144, EMA169, EMA233)`, `basse = min(...)`, `médiane = EMA169` ; fond entre basse et haute. Les longueurs 144/169/233 sont **confirmées** par l'utilisateur ; le rôle de « médiane » pour l'EMA 169 reste **[À VÉRIFIER]** contre l'indicateur TradingView (voir §5.6).
- Projection sur le graphique courant : **courbe en escalier** (valeur du tunnel `T` répétée sur toutes les bougies du graphique appartenant à la même bougie `T`), sans regarder l'avenir (`lookahead` off : on utilise la valeur de la dernière bougie `T` **déjà ouverte**, avec sa valeur en formation).
- Si `T` < timeframe du graphique (ex. tunnel 3m sur graphique 1h) : utiliser la dernière valeur connue du tunnel 3m à chaque clôture de bougie 1h (comme `request.security` en mode non-repainting) ; la ligne du dernier point est mise à jour en direct.
- Si `T` == timeframe du graphique : confondu avec le tunnel natif.
- Historique requis par tunnel : voir tableau ci-dessous ; au besoin, charger plus loin avec `history-candles`.

| Tunnel | Historique minimal conseillé | Remarque |
|---|---|---|
| 3m | ~700 bougies (≈ 35 h), soit 3 × 233 | volumétrie : à charger paresseusement, seulement si activé |
| 15m / 1h / 4h | ~700 bougies | |
| 1D | ~700 jours | |
| 3D | ~700 × 3 j ≈ 5,8 ans | indisponible ou partiel pour HYPE etc. → `ready:false` |

### 5.3 Pivots
- Période précédente **complète** : `D` jour UTC précédent ; `W` semaine précédente (**lundi 00:00 UTC**) ; `M` mois précédent ; `Y` année précédente.
- Données : bougies `1Dutc` agrégées (W/M/Y) ou bougies `1Wutc`, `1Mutc` si disponibles ; H = max des highs, L = min des lows, C = dernière clôture de la période.
- Formules : voir spec fonctionnelle §5.1. Gestion de `max` périodes passées (1 à 5).
- Test : comparaison avec les pivots affichés par l'indicateur TradingView sur ≥ 3 actifs.

### 5.4 Autres indicateurs
- **ATR(14)** simple (Wilder à confirmer pour la règle de prix ; le prototype utilise la moyenne simple des (H−L)).
- **MACD 12-26-9** : EMA(12) − EMA(26) ; signal EMA(9) ; histogramme.
- **OBV** : cumul signé du volume ; le **CVD** réel (delta volume acheteur/vendeur) remplace l'OBV quand le flux de trades est disponible.
- **WaveTrend** (paramètres LazyBear standard, 10/21) appliqué à la série du ratio L/S.
- **Basis** et **déséquilibre du carnet** : formules du prototype, paramétrées dans `thresholds.ts`.

### 5.5 Notation, biais, alertes
- Les 8 règles et les seuils (§ fonctionnelle 4–5) sont **codés en fonctions pures** dans `core/scoring/`, **toutes les constantes dans `config/thresholds.ts`** avec leur justification en commentaire.
- Sortie d'une règle : `{ s, why, inputs }` (le « why » alimente l'infobulle).
- `bias.ts` : normalisation par famille, poids par carte, verdict.
- `alerts.ts` : détecte les **fronts** (faux→vrai) ; état persistant en mémoire par carte ; journal borné à 20 entrées ; notifications via `Notification API`.
- **Biais par timeframe** : `scoreAll(snapshot, tf)` est une fonction pure ; seuils et pondérations viennent de `config/thresholds.ts` (`thresholds[tf]`, valeurs par défaut mises à l'échelle de la volatilité). **Seul le timeframe consulté est calculé** (pas de calcul simultané des 5 timeframes en v1) ; le résultat alimente la pastille d'en-tête (verdict, score) et la barre de biais. Changer de timeframe recharge les séries nécessaires (bougies, OI, L/S, funding, fenêtre de liquidations) et recalcule.
- **Alertes par timeframe** : l'état de front est indexé par `(actif, timeframe, carte)` ; au changement de timeframe, l'état est réinitialisé sans déclencher de fausses alertes (état de départ = état courant).
- **Évolution possible** : le calcul est déjà pur et paramétré par timeframe, donc un bandeau multi-timeframe (5 appels de `scoreAll`, bougies des 5 timeframes déjà chargées pour les tunnels) pourra être ajouté sans refonte.
- **Vecteurs de test** : pour chaque règle, tableau d'entrées → note attendue (aux bornes, dans les zones mortes, cas dégénérés comme OI=0, ETF absent).

### 5.6 Calibrage contre TradingView (indispensable)
Le script « MTF Vegas Tunnels & Pivot Points » est protégé ; la longueur des EMA est confirmée (144/169/233) mais l'affectation basse/médiane/haute est une hypothèse. Procédure :
1. Choisir 3 actifs × 3 timeframes.
2. Sur TradingView, relever à une date fixe (survol de la barre de données du graphique) : tunnel bas/haut/médian de chaque timeframe, pivots P/R1/S1 D/W/M.
3. Calculer les mêmes valeurs avec le Core sur les mêmes bougies (golden file).
4. Écart attendu < 0,05 % ; sinon tester les variantes (médiane = EMA169, milieu géométrique du tunnel ou EMA du milieu) jusqu'à concordance ; documenter la formule retenue dans un ADR.

---

## 6. Gestion du temps réel

- **WebSocket manager** : une connexion par bourse (multiplexage des canaux), `ping/pong` selon la bourse, reconnexion avec backoff exponentiel + jitter, re-souscription automatique, détection de silence (aucun message pendant X s → reconnexion), état exposé (`connecting | live | stale | down`).
- **REST** : client avec retry (3 essais, backoff), respect des quotas (file par bourse, ≤ ~50 % de la limite documentée **[À VÉRIFIER]**), cache mémoire + `ETag` si dispo.
- **Cadence de rendu** : les messages mettent à jour le Store immédiatement, le rendu est **batché par `requestAnimationFrame`** (≤ 4 redessins/s pour les cartes lourdes, 1/s pour les cartes de données lentes), **uniquement les cartes visibles** (IntersectionObserver) ; onglet masqué : calculs et alertes continuent, rendu suspendu.
- **Bougie en formation** : mise à jour à chaque tick (dernier prix) pour tunnels et pivots ; clôture détectée par changement de `t` de bougie.
- **Changement d'actif / timeframe** : annulation des abonnements précédents (AbortController), chargement des séries nécessaires **en parallèle**, rendu progressif carte par carte.
- **Cache IndexedDB** : bougies déjà téléchargées par (actif, TF) → rechargement instantané, seul le delta est demandé.
- **Budget de performance** : rendu complet < 8 ms par carte lourde, première peinture utile < 2 s sur connexion normale, bundle JS < 200 ko gzip hors données.

---

## 7. Persistance, configuration et migrations

- `localStorage` clé `cd` + `version`. Le prototype utilise `cd2` : la v1 lit `cd2` et la migre (conserver les réglages tunnels/pivots de l'utilisateur).
- Schéma versionné (`{ v: 3, tunnels: [...], pivots: {...}, … }`) + fonctions de migration `vN → vN+1` testées.
- Fusion profonde avec les valeurs par défaut (une nouvelle option ne casse pas une config ancienne).
- URL : `#BTC-1h` (ASCII uniquement) pour partage.
- Export/import JSON de la configuration (v1.1).

---

## 8. Collecteur de données (données non disponibles en direct)

Le navigateur ne peut pas reconstituer l'**historique** de liquidations, de CVD ou de murs de carnet : il faut l'enregistrer. Trois niveaux, à n'activer que si le besoin est confirmé :

### 8.1 Niveau 0 — aucun collecteur (v1)
Liquidations/CVD/murs : **cumuls depuis l'ouverture de la page** ; la carte l'indique (« depuis 14:32 »). Les autres données utilisent directement l'historique des bourses (funding, OI, L/S, bougies).

### 8.2 Niveau 1 — GitHub Actions planifié (v1.1, sans serveur)
- Workflow `collect-daily.yml` (cron quotidien) : récupère **Farside** (BTC/ETH ETF) par scraping HTML, écrit `data/etf/btc.json`, `eth.json` sur la branche **`data`** (branche orpheline, pas de pollution de `main`).
- Workflow `collect-intraday.yml` (cron toutes les 5–15 min, **précision et ponctualité non garanties** par GitHub) : snapshots OI / funding / L/S par actif pour allonger l'historique au-delà des API.
- Le front lit `https://jmarvillier.github.io/crypto-bias-dashboard/data/...` (publié avec le site, ou `raw.githubusercontent.com` avec CORS) avec contrôle de fraîcheur.
- Contraintes : le scraping de Farside peut casser (HTML) → test de format dans le workflow + alerte (échec du job = notification GitHub) ; respect des conditions d'utilisation du site **[À VÉRIFIER]** ; quota Actions gratuit largement suffisant.

### 8.3 Niveau 2 — enregistreur continu (v2, optionnel)
Pour liquidations / CVD / historique de heatmap : un processus doit rester connecté 24/7 aux WebSocket.
Options : (a) VPS ou PC allumé (Node + Core réutilisé, écriture de fichiers compressés, push horaire vers la branche `data`) ; (b) Cloudflare Workers + Durable Objects (WS sortants) vers un stockage R2 **[À VÉRIFIER : coût et limites]**. Décision à prendre après usage réel de la v1.

---

## 9. Sécurité et conformité

- 100 % public/lecture seule : pas de clés, pas de compte, pas de données personnelles collectées. Aucun appel à des services tiers de suivi.
- **Content-Security-Policy** via `<meta>` (Pages ne permet pas d'en-têtes) : `default-src 'self'; connect-src` limité à la liste blanche des hôtes de bourses ; pas d'`unsafe-inline` si possible (feuilles de style compilées, pas de scripts inline).
- Aucune donnée distante n'est interprétée comme du HTML (tout passe par `textContent`).
- Dépendances : peu, épinglées, `npm audit` + Dependabot actif ; `package-lock.json` obligatoire ; actions GitHub épinglées par SHA.
- Mention légale dans le pied de page : outil d'information, pas un conseil financier.
- Respect des conditions d'utilisation des API (limites de requêtes, usage non commercial éventuel).

---

## 10. Stratégie de test

| Niveau | Contenu | Seuil |
|---|---|---|
| Unitaires (Vitest) | EMA (comparaison avec valeurs de référence), ATR, MACD, WaveTrend, pivots (cas limites : changement d'année/mois, semaine ISO), tunnels (échauffement, escalier, bougie en formation), chaque règle de notation (bornes, zones mortes), biais, détection de fronts d'alerte, migrations de configuration | couverture `core/` ≥ 90 % |
| Golden / calibrage | Séries réelles figées (extraites de `crypto-candles`) + valeurs relevées sur TradingView : tunnels, pivots | écart < 0,05 % |
| Adaptateurs | Réponses réelles enregistrées (fixtures) → parseur → modèle normalisé ; erreurs (champ manquant, HTTP 429, JSON invalide) | tous les cas d'erreur couverts |
| Intégration | Hub avec adaptateurs simulés : bascule de source, source coupée, donnée périmée | |
| E2E (Playwright) | Chargement, changement d'actif/TF, ouverture réglages, plein écran, alerte déclenchée via WS simulé, persistance après rechargement, absence d'erreur console | exécutés en CI |
| Visuel | Captures de référence (desktop/mobile) pour détecter les régressions de rendu | tolérance petite |
| Manuel de recette | Check-list comparant 3 actifs au graphique TradingView et à Coinglass (§12) | avant chaque release majeure |
| Validation des règles | Rejeu de l'historique : notes calculées vs rendement futur (par carte et biais global) — **vérifier que le biais a un pouvoir prédictif avant d'y faire confiance** | voir §14 |

---

## 11. Plan de mise en œuvre (de A à Z)

Estimations indicatives en jours de travail effectif d'un développeur ; ordre à respecter.

### Phase 0 — Cadrage et spikes (1–2 j)
1. Créer le dépôt `jmarvillier/crypto-bias-dashboard` (public), activer protections de branche (`main` protégée, PR + CI vertes).
2. **Spikes de faisabilité** (scripts jetables, résultats consignés en ADR) :
   - CORS et limites de débit de chaque endpoint listé au §4 depuis un navigateur ;
   - WebSocket multi-bourses stables dans un onglet pendant 1 h ;
   - barres `1Dutc/3Dutc/1Wutc` OKX et profondeur d'historique disponible par actif ;
   - lecture/ parsing de Farside et dépôt de JSON sur une branche `data` via Actions ;
   - comparaison tunnels/pivots Core vs TradingView (rôle de la courbe médiane).
3. Décisions : maintien ou non du canvas maison (vs `lightweight-charts`) ; liste définitive des bourses en v1 (recommandé : **OKX + Binance + Bybit**, Bitget/Hyperliquid en v1.1).
**Sortie** : ADR 001–005, matrice « donnée → source → fiabilité » validée.

### Phase 1 — Socle (2–3 j)
1. Initialiser le projet : Vite + TypeScript strict, ESLint, Prettier, Vitest, Playwright, `lint-staged`, `commitlint`.
2. Structure de dossiers (§3.2), `tsconfig` avec alias, scripts npm (`dev`, `build`, `test`, `lint`, `typecheck`, `preview`).
3. Workflows `ci.yml` (lint, types, tests, build sur chaque PR) et `deploy.yml` (Pages) — **déployer dès maintenant une page vide** pour valider la chaîne de bout en bout (URL, base path `/crypto-bias-dashboard/`, HTTPS).
4. Intégrer le **design system du prototype** (tokens CSS : couleurs, rayons, typographies) et la grille.
**Sortie** : « hello dashboard » en ligne sur `https://jmarvillier.github.io/crypto-bias-dashboard/` avec CI verte.

### Phase 2 — Core pur (3–4 j)
1. `core/types`, `time` (bornes UTC).
2. Indicateurs (EMA SMA-seed, ATR, MACD, OBV, WaveTrend) avec tests de référence.
3. `vegas.ts` (3 courbes, escalier, bougie en formation, `ready`), `pivots.ts` (D/W/M/Y, niveaux, `max` périodes).
4. Règles de notation, biais, alertes + vecteurs de test.
5. Calibrage TradingView (§5.6) sur golden files ; ADR de la formule retenue.
**Sortie** : `core/` couvert ≥ 90 %, écarts TV < 0,05 %.

### Phase 3 — Couche données (4–5 j)
1. `http.ts` (retry, quotas), `ws/manager.ts` (reconnexion, heartbeat, état).
2. Adaptateur **OKX** complet (candles, ticker, book, trades, liquidations, funding, OI, L/S, basis) + fixtures + tests.
3. Adaptateurs **Binance** et **Bybit** (mêmes capacités), mapping de symboles dans `config/assets.ts`.
4. `hub.ts` : agrégation multi-bourses, bascule de source, fraîcheur par flux ; cache IndexedDB des bougies.
5. Source « données collectées » (JSON statiques) avec contrôle de fraîcheur.
**Sortie** : un banc d'essai en console / page de debug affichant les flux normalisés des 4 actifs (BTC, ETH, SOL, HYPE) en direct.

### Phase 4 — Interface (5–7 j)
1. Store, persistance versionnée, routage par hash.
2. En-tête (avec **pastille de biais du timeframe consulté**), barre de biais, panneau d'alertes (par timeframe), « lecture rapide », notifications.
3. Cartes une par une dans cet ordre : **Prix** (bougies, tunnels, pivots, réglages repliables, MACD/OBV) → Funding → OI → L/S → Liquidations → Basis → Carnet/heatmap/DOM (+ survol des murs) → ETF.
4. Plein écran, infobulles, états (chargement, erreur, périmé, n/a), responsive, accessibilité.
5. Optimisations : rendu par `rAF`, cartes visibles seulement, canvases hors écran pour les couches statiques.
**Sortie** : parité fonctionnelle avec le prototype sur données réelles.

### Phase 5 — Fiabilisation (3–4 j)
1. Tests e2e (WS simulés), tests visuels, tests de charge (4 actifs, onglet ouvert 8 h : pas de fuite mémoire, reconnexions propres).
2. Gestion complète des pannes (§ fonctionnelle 9), pastilles de source, bandeau hors-ligne.
3. Audit sécurité (CSP, dépendances), audit performance (Lighthouse, budget de bundle), accessibilité (axe).
4. Recette manuelle : comparaison à TradingView et Coinglass (check-list §12).
**Sortie** : release candidate `v1.0.0-rc.1`.

### Phase 6 — Mise en production (1 j)
1. Tag `v1.0.0`, génération du `CHANGELOG`, release GitHub.
2. Déploiement via `deploy.yml` (voir §13), vérification post-déploiement (smoke test e2e contre l'URL publique).
3. Domaine personnalisé optionnel (CNAME + HTTPS forcé).
4. Rédaction du `README` (usage, sources, limites, avertissement) et du `RUNBOOK`.
5. Surveillance : activer les notifications d'échec de workflow GitHub.

### Phase 7 — v1.1 et v2 (selon besoin)
- Collecteur niveau 1 (ETF Farside + snapshots), puis niveau 2 si nécessaire.
- Bitget / Hyperliquid, seuils d'alerte réglables, export/import de config.
- **Étude de validation des règles** (§14) et recalibrage.
- Alertes hors navigateur (Telegram via Worker).

**Total indicatif v1** : ≈ 19 à 26 jours de travail (≈ 4 à 5 semaines). Le plus gros risque de dérive est la phase 3 (comportements disparates des API).

---

## 12. Recette de production (check-list à passer avant chaque release)

1. Pour BTC, ETH, SOL : tunnels 15m/1h/4h/1D/3D et pivots D/W/M identiques à TradingView (écart < 0,05 %).
2. Prix, funding, OI cohérents avec la page de la bourse correspondante (écart < 0,5 %).
3. Funding moyen et liquidations dans l'ordre de grandeur de Coinglass/Coinalyze.
4. Coupure réseau de 60 s : bandeau, pastilles rouges, reprise automatique sans rechargement.
5. Alerte provoquée (seuil abaissé en test) : une seule entrée au journal, notification reçue.
6. 8 h d'onglet ouvert : mémoire stable, aucune dérive d'horloge ni de bougie.
7. Rechargement : configuration conservée ; migration `cd2` → v1 OK.
8. Mobile (iOS Safari, Android Chrome) : lisibilité, plein écran, infobulles tactiles.
9. Aucune erreur de console, aucune requête bloquée par la CSP.

---

## 13. Déploiement et exploitation

### 13.1 Dépôt et branches
- `main` : production (protégée). Développement par branches `feat/*`, `fix/*`, PR obligatoires, CI verte, **squash merge**.
- `data` : branche orpheline écrite uniquement par les workflows de collecte.
- Versionnage sémantique, tags `vX.Y.Z`, releases GitHub avec changelog généré.

### 13.2 Pipeline
- **`ci.yml`** (sur PR et push) : `npm ci` → `lint` → `typecheck` → `test` → `build` → Playwright (e2e sur le build) → artefact.
- **`deploy.yml`** (sur push de `main` ou tag) : `build` → `actions/upload-pages-artifact` → `actions/deploy-pages` ; environnement `github-pages` ; étape finale de **smoke test** sur l'URL publique.
- Paramètres Pages : **Source = GitHub Actions**. `vite.config.ts` : `base: '/crypto-bias-dashboard/'` (ou `/` avec domaine personnalisé).
- Permissions minimales du workflow (`contents: read`, `pages: write`, `id-token: write`), actions épinglées par SHA, cache `npm`.

### 13.3 Environnements
- **Production** : Pages.
- **Prévisualisation** : GitHub Pages ne propose pas d'aperçu par PR ; options — build artefact téléchargeable depuis la CI, ou second dépôt/branche `preview` déployé à la demande, ou Cloudflare Pages en parallèle (aperçu automatique par PR). Recommandation : artefact CI + déploiement `preview` manuel.

### 13.4 Retour arrière
Redéployer le tag précédent (`workflow_dispatch` avec le tag en entrée) : < 5 minutes. La configuration utilisateur étant versionnée, un retour arrière ne casse pas les données locales (les migrations sont ascendantes seulement : ne pas supprimer de clés).

### 13.5 Exploitation
- **Santé** : page de debug interne (`#debug`) affichant état des flux, latence, âge des données collectées.
- **Veille des API** : un test planifié hebdomadaire (workflow) appelle chaque endpoint critique et échoue si le format change → notification GitHub (email).
- **Dépendances** : Dependabot hebdomadaire ; revue mensuelle.
- **Documentation** : `RUNBOOK.md` (panne d'une bourse, format Farside cassé, rotation du collecteur, restauration), ADR pour chaque décision structurante.

---

## 14. Risques et mitigations

| Risque | Impact | Mitigation |
|---|---|---|
| CORS refusé ou limites de débit strictes sur une API | Source inutilisable en direct | Spike phase 0 ; repli sur autre bourse ; proxy Worker en dernier recours |
| Une API change de format | Carte cassée | Tests de contrat hebdomadaires ; parseurs défensifs ; carte grisée plutôt que fausse |
| Farside change son HTML / interdit le scraping | Flux ETF absent | Test de format dans le job ; carte « n/a » ; source alternative (SoSoValue, etc.) à évaluer |
| Tunnels/pivots différents de TradingView | Perte de confiance | Calibrage §5.6 + golden tests ; ADR documentant la formule retenue |
| Historique insuffisant pour 3D/1W sur actifs récents | Tunnels faux | `ready:false` + message ; jamais de valeur silencieusement approximée |
| Heatmap/liquidations sans historique | Cartes moins riches au lancement | Indiquer « depuis HH:MM » ; collecteur niveau 2 si utile |
| Onglet ouvert longtemps (fuite mémoire, WS zombies) | Dérive, plantage | Test de soak 8 h ; watchdog de silence WS ; séries bornées |
| Notation sans pouvoir prédictif | Fausse confiance | **Étude de validation** : rejouer l'historique (via `crypto-candles`, funding/OI historiques des API), mesurer le rendement futur par décile de note ; le biais reste présenté comme « lecture de règles », avec avertissement |
| Dépôt public | Code visible | Aucun secret, aucune donnée personnelle ; config utilisateur uniquement en local |
| Dérive de périmètre | Retards | Phasage strict ; v1 = parité prototype sur vraies données, le reste en v1.1+ |

---

## 15. Décisions à prendre avant de coder

1. Nom du dépôt et éventuel **domaine personnalisé** (sinon `jmarvillier.github.io/crypto-bias-dashboard`).
2. Bourses en v1 : OKX + Binance + Bybit (recommandé) ou OKX seul pour aller vite.
3. Canvas maison ou `lightweight-charts` pour la carte Prix (à trancher après le spike).
4. Besoin réel d'**historique** de liquidations/heatmap : si oui, prévoir le niveau 2 du collecteur (VPS ou Worker).
5. Alertes hors navigateur nécessaires (Telegram) ? Détermine l'ajout d'un Worker.
6. Périmètre des actifs en v1 : **BTC, ETH, SOL, HYPE** (décidé) ; mécanisme pour en ajouter plus tard. Vérifier en phase 0 la présence de chaque actif sur chaque bourse (HYPE : natif Hyperliquid, couverture OKX/Binance/Bybit variable).
7. Le biais global doit-il être validé historiquement **avant** la mise en production, ou après la v1 ?

---

## 16. Historique des modifications
| Version | Changements |
|---|---|
| 1.0 | Première version. |
| 1.1 | Périmètre : 4 actifs (BTC, ETH, SOL, HYPE) · tunnels MTF = EMA 144/169/233 (historique minimal porté à ~700 bougies) · notation et biais calculés par timeframe consulté (`scoreAll(snapshot, tf)`) · composants d'interface transverses documentés (`popover.ts`, `fullscreen.ts`, `header.ts`, `biasbar.ts`) · alertes indexées par (actif, timeframe, carte). |
