# Crypto Bias Dashboard

Tableau de bord de biais de marché pour **BTC, ETH, SOL, HYPE** : 8 cartes (Prix/Vegas/Pivots, Carnet, Funding, OI, L/S, Liquidations, Basis, Flux ETF), chacune notée de −5 à +5, résumées en un biais par timeframe (15m, 1h, 4h, 1D, 1W).

Site : <https://jmarvillier.github.io/crypto-bias-dashboard/>

> Outil d'information : le biais est un résumé mécanique de règles, **pas un conseil financier**.

## Documentation
- [`docs/SPEC_FONCTIONNELLE.md`](docs/SPEC_FONCTIONNELLE.md) — ce que fait le produit
- [`docs/SPEC_TECHNIQUE.md`](docs/SPEC_TECHNIQUE.md) — architecture, sources de données, plan
- [`docs/prototype/index.html`](docs/prototype/index.html) — prototype de référence (données simulées)

## Développement
```
npm ci
npm run dev          # http://localhost:5173/crypto-bias-dashboard/        (données réelles)
                     # http://localhost:5173/crypto-bias-dashboard/?sim=1  (données simulées, hors ligne)
npm run lint && npm run typecheck && npm test && npm run build
npm run test:e2e     # Playwright (Chromium), build de production en ?sim=1, avec CSP
```

## Architecture
`src/core` (fonctions pures : indicateurs, tunnels Vegas, pivots, notation — sans réseau ni DOM) · `src/data` (adaptateurs OKX / Binance / Bybit, REST + WebSocket, hub d'agrégation, simulateur) · `src/store` (état, persistance `localStorage`, routage `#BTC-1h`) · `src/ui` (shell et cartes, canvas 2D).

## Sources et limites
- API publiques appelées directement par le navigateur : aucune clé, aucun backend, aucun secret.
- Le prix, le funding et les bougies viennent d'OKX en priorité, avec repli sur Binance puis Bybit. L'OI et le ratio L/S viennent de Binance et Bybit : l'endpoint Rubik d'OKX n'envoie pas d'en-tête CORS (activable via `createOkxAdapter({ rubik: true })` derrière un proxy).
- Bybit n'a pas de bougies 3D : le tunnel 3D se rabat sur une autre bourse.
- Liquidations, murs du carnet : enregistrés à partir de l'ouverture de la page (pas d'historique).
- Flux ETF : nécessite un JSON collecté (`data/etf/btc.json`, `eth.json`), prévu en v1.1 ; sinon la carte affiche « n/a ».
- Les tunnels et pivots n'ont pas encore été calibrés contre TradingView (SPEC_TECHNIQUE §5.6) : la courbe médiane = EMA 169 reste à valider.

## Déploiement
GitHub Pages via `.github/workflows/deploy.yml` (push sur `main`). La CSP est injectée au build (`vite.config.ts`).
