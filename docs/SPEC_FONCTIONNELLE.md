# Crypto Dashboard — Spécification fonctionnelle

Version 1.1 · 18/12/2026 · Source de vérité : le prototype `dashboard-prototype/index.html` (données simulées).
Ce document décrit **ce que fait le produit** du point de vue de l'utilisateur. Le « comment » est dans `SPEC_TECHNIQUE.md`.

---

## 1. Objectif et périmètre

### 1.1 Objectif
Donner en **un seul écran** une lecture rapide et chiffrée du contexte de marché d'un crypto-actif sélectionnable : tendance, positionnement des acteurs, flux et liquidité. Chaque indicateur est résumé par une **note en étoiles** (−5 à +5) et l'ensemble par un **biais global** (% baissier / neutre / haussier).

### 1.2 Utilisateur cible
Un trader discrétionnaire swing / intraday (timeframes 15m à 1W) qui aujourd'hui consulte 6 à 8 sites et onglets (TradingView, Coinglass, Coinalyze, Farside, heatmap d'order book…) et veut les regrouper, avec une lecture homogène. Usage personnel d'abord ; partage par lien possible ensuite.

### 1.3 Hors périmètre (v1)
- Aucune exécution d'ordres, aucune clé API privée, aucun accès au compte.
- Pas de conseil en investissement : le biais est un **résumé mécanique de règles**, pas une recommandation.
- Pas de timeframes < 15m (la recherche personnelle de l'utilisateur montre que le scalping 1–5m ne survit pas aux frais).
- Pas de backtest intégré (voir §12 Évolutions).

### 1.4 Principes de conception
1. **Lisibilité en 5 secondes** : couleur et étoiles avant les chiffres.
2. **Chaque note est explicable** : survol d'une note = règle, valeurs d'entrée, contribution.
3. **Honnêteté des données** : toute donnée absente, périmée ou approximée est signalée, jamais inventée.
4. **Fidélité à TradingView** pour les tunnels Vegas et les pivots (mêmes couleurs, mêmes lignes, mêmes paramètres).
5. **Sobre et dense** : thème sombre, pas de décoration inutile.

---

## 2. Vue d'ensemble de l'écran

```
┌────────────────────────────────────────────────────────────────────────┐
│ EN-TÊTE  [Actif ▾] [TF ▾] [Biais TF] Prix Var 24h │ Sources · ⚡ Alertes · 🔔 │
├────────────────────────────────────────────────────────────────────────┤
│ BIAIS DU TIMEFRAME : verdict · sous-scores famille · 8 notes des cartes │
│ puis BARRE DE PROGRESSION bear | neutre | bull (pleine largeur)        │
│ « Lecture rapide » : puces résumant chaque indicateur                  │
├────────────────────────────────────────────────────────────────────────┤
│ GRILLE DE 8 CARTES (12 colonnes, responsive)                           │
│  Prix/Vegas/Pivots │ Carnet/Heatmap/DOM │ Funding │ OI vs prix         │
│  Ratio L/S │ Liquidations │ Basis │ Flux ETF                           │
├────────────────────────────────────────────────────────────────────────┤
│ PIED : tableau des sources de données                                  │
└────────────────────────────────────────────────────────────────────────┘
```

Chaque carte : titre + ⓘ (infobulle d'explication) · éventuel ⚡ (alerte) · note en étoiles · badge de source (WS live / calculé / J-1) · bouton ⛶ plein écran.

---

## 3. En-tête et sélecteurs

| Élément | Comportement |
|---|---|
| **Actif** | Liste déroulante : BTC, ETH, SOL, HYPE (périmètre actuel ; extensible par configuration). Changer d'actif recharge toutes les cartes. |
| **Biais du timeframe** | Pastille à côté du sélecteur : « Biais 1h · Haussier · +26 », colorée selon le verdict (§4.5). |
| **Timeframe** | 15m, 1h (défaut), 4h, 1D, 1W. Pas de 5m (voir §1.3). Change l'échelle de toutes les cartes sauf les flux ETF (quotidiens par nature). |
| **Prix et variation 24h** | Prix last en grand, variation sur 24 h colorée (vert / rouge). |
| **Badge « SIMULÉ »** | Présent seulement tant que les données sont simulées. Disparaît en production. |
| **Sources** | Une pastille compacte « Sources ●●●● » ; le survol ouvre la liste détaillée (OKX, Binance, Bybit, Farside…). Point vert = flux vivant, jaune = dégradé (polling / donnée J-1), rouge = coupé. Info-bulle : latence et dernière mise à jour. |
| **⚡ Alertes** | Bouton dans l'en-tête, à droite, avec le nombre d'alertes actives ; ouvre le panneau d'alertes (voir §4.3). À côté, case « 🔔 notifications » pour les notifications navigateur. L'en-tête reste visible en défilant (sticky), donc les alertes sont accessibles en permanence. |

**Disposition** : à gauche, identité de la vue (actif, timeframe, biais, prix) ; à droite, état et alertes (badge simulé, sources, alertes, notifications). Sur écran étroit, le groupe de droite passe à la ligne sous le groupe de gauche.

**Fenêtres flottantes (panneau d'alertes, liste des sources)** : la liste des sources s'ouvre au survol ou au focus clavier, le panneau d'alertes au clic. Elles se ferment par clic en dehors, touche Échap, ou nouveau clic sur leur bouton ; un clic à l'intérieur du panneau d'alertes ne le ferme pas. Ouvrir une carte en plein écran referme tout panneau ouvert. Le bouton Alertes indique son état (ouvert/fermé) aux technologies d'assistance.

Les choix (actif, timeframe) sont mémorisés entre deux visites et reflétés dans l'URL (`#BTC-1h`) pour pouvoir envoyer un lien.

---

## 4. Système de notation

### 4.1 Note par carte
- Échelle **−5 … +5**, affichée en étoiles arrondies : `▲ ★★★☆☆` (haussier, vert), `▼ ★★☆☆☆` (baissier, rouge), `● ☆☆☆☆☆` (neutre, blanc/gris).
- Le survol de la note affiche : valeur exacte, libellé (neutre / haussier / baissier), règle appliquée et valeurs d'entrée (« pourquoi »).
- **Fond de la carte** : dégradé diagonal rouge → blanc → vert proportionnel à la note ; bordure renforcée à partir de |note| ≥ 2,5.
- Si l'indicateur n'est pas applicable à l'actif (ex. flux ETF pour SOL ou HYPE) : « n/a », pas de couleur, exclu du biais.

### 4.2 Biais global
- Chaque carte appartient à une **famille** ; les familles pèsent autant l'une que l'autre :

| Famille | Cartes | Poids interne |
|---|---|---|
| Tendance | Prix / Vegas | 1 |
| Positionnement | Funding, OI vs prix, Ratio L/S, Basis | 1 chacune |
| Flux & liquidité | Liquidations, Flux ETF, Carnet | 1, 1, **0,5** (le carnet est manipulable : spoofing) |

- Pour chaque famille : somme pondérée des étoiles haussières et baissières, normalisée sur 5. Moyenne des familles → **% haussier**, **% baissier**, **% neutre = 100 − les deux**.
- **Score net** = % haussier − % baissier (−100…+100). Verdict : ≥ 40 *Haussier fort* · ≥ 15 *Haussier* · entre −15 et 15 *Neutre* · ≤ −15 *Baissier* · ≤ −40 *Baissier fort*.
- Affichage, dans cet ordre : **(1) bloc des notes**, regroupant le verdict du timeframe (« Biais 1h · Haussier · +26 / 100 »), les 3 sous-scores de famille et les **8 notes des cartes** (nom + étoiles colorées, « n/a » si non applicable) ; **(2) barre de progression** pleine largeur sous ce bloc : segments rouge (% baissier) / gris clair (% neutre) / vert (% haussier).

### 4.3 Alertes ⚡
- Une alerte est un **état booléen** par carte, **distinct de la note** (une note peut être neutre avec une alerte : événement ponctuel).
- Règles d'alerte :

| Carte | Déclencheur |
|---|---|
| Prix | Cassure du tunnel 144/169/233 du timeframe courant (clôture de l'une des 3 dernières bougies de l'autre côté du tunnel) |
| Funding | |funding moyen| > 0,03 % |
| OI | |Δ OI| > 4 % sur 24 bougies |
| L/S | WaveTrend |WT| > 75 |
| Liquidations | Liquidation unique > 0,07 % de l'OI, datant de moins de 8 s |
| Basis | |basis| > 0,06 % |
| ETF | Flux du jour > 1,1× le flux « normal » de l'actif |
| Carnet | Mur de score > 0,85 à moins de 0,15 % du prix |

- **Détection de front** : le journal enregistre l'alerte au passage faux → vrai uniquement (pas de répétition tant qu'elle reste active).
- Panneau « ⚡ Alertes » (ouvert depuis le bouton de l'en-tête, fermeture : voir §3) : alertes en cours (point jaune) + journal horodaté des 20 dernières ; compteur sur le bouton (« (1 actives) »).
- **Notifications navigateur** : case à cocher ; demande de permission au premier cochage ; fonctionne tant que l'onglet reste ouvert.
- Les seuils sont paramétrables en configuration (pas encore dans l'interface en v1).

### 4.4 « Lecture rapide »
Ligne de puces sous la zone de biais : une phrase courte par indicateur (ex. « Funding 0,0074 % · neutre »), colorée selon le sens. Sert de synthèse textuelle sans scroller.

### 4.5 Biais par timeframe
**Décision** : le biais **dépend du timeframe**. Un actif peut être baissier en 1h et haussier en 1D ou 1W ; ce sont deux lectures valides.

- **On affiche le biais du timeframe consulté, à côté de l'actif** : une pastille dans l'en-tête, juste après les sélecteurs actif / timeframe, indique « Biais 1h · Haussier · +26 ». Elle est colorée (vert / gris / rouge) selon le verdict, et son infobulle rappelle le timeframe et le score. Elle se met à jour avec le timeframe choisi.
- La zone de biais détaillée (verdict, sous-scores par famille, notes des 8 cartes, barre de progression) décrit **ce même timeframe** ; son libellé rappelle le timeframe (« BIAIS 1H »).
- Changer de timeframe recalcule **toutes les notes** avec les données et les seuils de ce timeframe : bougies, tunnels, MACD, WaveTrend, variation d'OI et de prix, fenêtre de liquidations, historique de funding.
- **Seuils par timeframe** : paramétrables à terme (un funding de +0,02 % est significatif en 15m, banal en 1W). En v1, jeu de seuils du prototype mis à l'échelle de la volatilité du timeframe.
- **Données non liées au timeframe** (flux ETF quotidiens, funding et basis instantanés, carnet) : même valeur d'entrée quel que soit le timeframe ; leurs pondérations selon l'horizon restent à fixer (ETF surtout pertinent en 1D/1W, carnet surtout en 15m/1h/4h).
- **Alertes** : détection de fronts **par timeframe** ; le message précise le timeframe (« 1h · Funding extrême »).
- **Hors v1 (évolution possible)** : vue comparant les biais des 5 timeframes en même temps, détection de divergences court/long terme, score de confluence. Non retenus pour l'instant : l'utilisateur ne veut que le biais du timeframe consulté.

---

## 5. Détail des cartes

### 5.1 Prix · MTF Vegas Tunnels & Pivot Points
**Contenu**
- Bougies du timeframe choisi (≈150 visibles), EMA 12 (blanche), volume en bas, volume sous-graphiques **MACD 12-26-9** et **OBV**.
- **Tunnels Vegas multi-timeframe** — reproduction de l'indicateur TradingView « MTF Vegas Tunnels & Pivot Points » :
  - 6 tunnels réglables : **3m, 15m, 1h, 4h, 1D, 3D** (timeframe, couleur, opacité du fond modifiables ; liste de timeframes proposés : 1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 12h, 1D, 3D).
  - **Définition** : chaque tunnel est formé de **3 EMA, de longueurs 144, 169 et 233, calculées sur les bougies de son propre timeframe** (un tunnel 4h = EMA 144/169/233 des bougies 4h). Il est tracé avec ses 3 courbes (basse, médiane, haute) et un fond semi-transparent entre les courbes extrêmes. La courbe médiane est l'EMA 169 ; la basse et la haute sont la plus petite et la plus grande des trois EMA à chaque instant.
  - Couleurs par défaut : 3m turquoise `#40E0D0`, 15m blanc, 1h orange `#E65100`, 4h rouge `#B71C1C`, 1D jaune `#FFEB3B`, 3D cyan `#00CED1`.
  - Étiquette du timeframe en bord droit ; si le tunnel est hors de l'écran, il est listé en haut/bas avec ▲ ▼ et son prix.
  - Sur chaque bouton de tunnel : ▲ (prix au-dessus), ▼ (en dessous), ◆ (dedans).
  - Si le timeframe d'un tunnel est identique à celui du graphique, il se confond avec le tunnel 144/169/233 natif du graphique.
- **Pivots** — niveaux calculés sur la **période précédente** (jour, semaine, mois, année) :
  - Jeux : Daily (blanc), Weekly (violet), Monthly (blanc 40 %), Yearly (rouge 40 %, désactivé par défaut).
  - Niveaux : P, R1–R5, S1–S5, activables un par un. Défaut : P, R1, S1.
  - Options : afficher le nom, afficher le prix, position (droite / gauche), épaisseur, nombre de périodes passées affichées par jeu (1 à 5).
  - Formules classiques : P = (H+L+C)/3 ; R1 = 2P−L ; S1 = 2P−H ; R2 = P+(H−L) ; S2 = P−(H−L) ; R3 = H+2(P−L) ; S3 = L−2(H−P) ; R4 = H+3(P−L) ; S4 = L−3(H−P) ; R5 = H+4(P−L) ; S5 = L−4(H−P).
  - Les niveaux hors de la zone de prix sont listés avec ▲ ▼ ; case « échelle automatique » pour tout inclure.
- **Paramètres repliables** : section « Paramètres · Tunnels Vegas & Pivots », **fermée par défaut**. Contient : boutons rapides d'activation (tunnels, pivots), commutateurs globaux (Vegas Tunnels / Pivot Points), par tunnel (actif, timeframe, couleur, opacité du fond), jeux de pivots (actif, couleur, opacité), niveaux, options d'affichage, échelle automatique.
- Le tunnel 576/676 a été **retiré** du produit (jugé source de confusion).

**Notation (Prix)** : somme de trois termes, bornée à ±5.
1. Position du prix par rapport au tunnel 144/169/233 du graphique : écart au centre (EMA médiane = centre du tunnel) en multiples d'ATR(14), z/3 borné ±1, × 3 → −3…+3.
2. Alignement multi-timeframe : +1 si plus de tunnels actifs sont sous le prix qu'au-dessus, −1 dans le cas inverse, 0 à égalité.
3. MACD : +1 si l'histogramme est positif, −1 sinon.

### 5.2 Carnet d'ordres · heatmap · DOM
- **Heatmap** : 80 dernières bougies du timeframe courant (bougies, pas une ligne), échelle de prix adaptée à la fourchette récente (et non à tout le carnet), **murs de liquidité** en jaune (épaisseur et opacité ∝ taille).
- **Survol d'un mur** (infobulle) : côté (acheteur/vendeur), prix, taille en M$, distance au prix actuel en %, bourse, ancienneté et durée d'activité, indicateur « touché par le prix / vierge », courte interprétation. Le mur survolé est surligné et prolongé par une ligne pointillée.
- **DOM** : 8 niveaux vendeurs (rouge), prix médian + spread, 8 niveaux acheteurs (vert), avec taille et barre proportionnelle.
- **Notation (Carnet)** : déséquilibre acheteurs/vendeurs sur 8 niveaux × 8, borné ±5. Poids ×0,5 dans le biais.

### 5.3 Funding
- Funding actuel par bourse (OKX, Binance, Bybit, Bitget, Hyperliquid), moyenne, mini-historique (le nombre de points suit le timeframe).
- **Règle contrarienne** : funding moyen > +0,01 % = longs surchargés (baissier, jusqu'à −5 vers +0,05 %) ; < −0,005 % = shorts surchargés (haussier, jusqu'à +5 vers −0,035 %) ; entre les deux : neutre.

### 5.4 OI vs prix
- Deux courbes superposées : prix (bleu) et open interest (gris) sur la même fenêtre ; Δ prix et Δ OI sur 24 bougies.
- **Quatre cas** et leur lecture :
  | Prix | OI | Lecture | Note |
  |---|---|---|---|
  | ↑ | ↑ | Nouveaux longs (tendance saine) | + (pleine) |
  | ↓ | ↑ | Nouveaux shorts | − (pleine) |
  | ↑ | ↓ | Short squeeze, mouvement fragile | + (×0,4) |
  | ↓ | ↓ | Capitulation / clôtures de positions | + (×0,3), rebond possible |
- Intensité normalisée par la volatilité habituelle de l'actif ; en dessous de 0,5 σ sur les deux axes → neutre.

### 5.5 Ratio L/S — WaveTrend
- Oscillateur **WaveTrend** appliqué au ratio long/short des comptes (rôle d'un indicateur de sentiment de foule) ; zones ±40 (alerte) et ±80 (extrême).
- **Règle contrarienne** : WT > +40 = trop de longs (baissier) ; < −40 = trop de shorts (haussier) ; ±80 = 5 étoiles.

### 5.6 Liquidations
- Histogramme longs / shorts liquidés par bougie sur la période « 24 bougies », flux des dernières liquidations (6 lignes : sens, montant, prix, bourse).
- La fenêtre suit le timeframe (titre dynamique : « Liquidations 24 h », « 6 j », etc.).
- **Règle** : le côté qui subit les liquidations domine ; longs liquidés en force = baissier. Zone morte si déséquilibre < 10 %. Note = −6 × déséquilibre, bornée ±5.

### 5.7 Basis (futures vs spot)
- Courbe du basis en % et écart entre bourses.
- **Règle** : négatif = baissier (jusqu'à −5 vers −0,05 %) ; 0 à 0,08 % = demande saine (haussier jusqu'à +2,5) ; au-delà de 0,08 % = surchauffe qui redevient baissier (de +2,5 à −2,5 vers 0,18 %).

### 5.8 Flux ETF
- Barres de flux nets quotidiens (M$) sur 12 jours pour BTC et ETH ; **n/a** pour les autres actifs.
- Donnée **J-1** (publiée une fois par jour) ; en timeframe 1W, valeurs cumulées hebdomadaires.
- **Règle** : somme des 5 dernières périodes ; entrées = haussier, sorties = baissier, normalisé par le flux « normal » de l'actif.

---

## 6. Plein écran
Chaque carte possède un bouton ⛶ qui l'ouvre en popup quasi plein écran sur fond assombri ; les graphiques se redessinent à la nouvelle taille (graphe de prix ≈ 50 % de la hauteur de la fenêtre). Fermeture : ✕, clic sur le fond ou touche Échap (si une fenêtre flottante est ouverte, le premier Échap ne ferme qu'elle). Le contenu (réglages, infobulles, survols) reste pleinement utilisable. Le défilement de la page est bloqué pendant l'ouverture.

## 7. Infobulles ⓘ
Chaque carte a une infobulle expliquant ce que mesure l'indicateur, comment le lire et la règle de notation. Elles restent à l'intérieur de la fenêtre (même sur écran étroit) et sont accessibles au clavier (focus).

## 8. Paramètres et persistance
- Mémorisés localement (navigateur) : actif, timeframe, toute la configuration tunnels/pivots, état des notifications.
- Pas de compte, pas de serveur, pas de synchronisation entre appareils en v1 (export/import de la configuration en JSON prévu en v1.1).
- Un changement de version de l'application ne doit jamais perdre la configuration de l'utilisateur (migration).

## 9. États, erreurs et qualité des données
| Situation | Comportement attendu |
|---|---|
| Chargement initial | Squelettes dans chaque carte ; les cartes se remplissent au fur et à mesure (pas d'attente globale). |
| Source coupée | Pastille rouge, carte concernée grisée avec « données indisponibles depuis HH:MM », exclue de la note et du biais. |
| Donnée dégradée (polling au lieu de WebSocket, J-1) | Pastille jaune, badge de fraîcheur sur la carte. |
| Historique insuffisant pour un tunnel (ex. 3D sur un actif récent) | Tunnel marqué « historique insuffisant » ou affiché en précision réduite avec avertissement ; jamais calculé silencieusement faux. |
| Actif non listé sur une bourse | La bourse est absente des comparaisons (funding, basis) ; les moyennes se font sur les bourses disponibles. |
| Onglet en arrière-plan | Les mises à jour continuent (alertes), le rendu est suspendu. |
| Hors ligne | Bandeau « hors ligne » et reprise automatique. |

## 10. Responsive et accessibilité
- Grille 12 colonnes : 2 à 3 cartes par ligne sur bureau, une colonne sur mobile ; graphiques en largeur 100 %.
- Contraste conforme (texte clair sur fond sombre) ; l'information n'est jamais portée par la seule couleur (étoiles, flèches ▲▼◆, libellés).
- Navigation au clavier pour infobulles, plein écran et panneau de réglages ; libellés ARIA sur les boutons-icônes. Le bouton Alertes expose son état (aria-expanded) ; les fenêtres flottantes se referment à Échap et rendent le focus à leur déclencheur.

## 11. Fonctionnement en production vs prototype
| Sujet | Prototype | Production |
|---|---|---|
| Données | Simulées (aléatoire déterministe par actif/timeframe) + tick 1 s | Réelles (bourses, voir spec technique) |
| Tunnels MTF | EMA à périodes mises à l'échelle (approximation) | Vraies bougies de chaque timeframe, bougie en formation mise à jour en direct |
| Pivots | Périodes précédentes simulées | Calculés sur les vraies bougies D/W/M/Y (UTC) |
| Heatmap | Murs simulés | Carnet réel en temps réel ; historique des murs = enregistrement à partir du lancement |
| Liquidations, CVD | Simulés | Flux WebSocket (bourses) ; historique = enregistrement à partir du lancement |
| ETF | Simulés | Farside (J-1) via collecte planifiée |

## 12. Évolutions envisagées (hors v1)
- Réglage des seuils d'alerte et des poids de familles dans l'interface.
- Alertes poussées hors navigateur (Telegram / mobile).
- Validation historique des règles de notation (pouvoir prédictif réel) et recalibrage.
- Autres actifs, liste personnalisée, comparaison multi-actifs (tableau de biais de tous les actifs).
- Export de la configuration, thèmes, vues enregistrées.
- Zones de liquidation estimées (heatmap de liquidations façon Coinglass) si une source fiable est trouvée.

## 13. Questions ouvertes
1. **Courbe médiane et ordre des EMA** : la définition (EMA 144, 169, 233 sur les bougies de chaque timeframe) est confirmée par l'utilisateur ; reste à valider visuellement que la courbe médiane tracée par l'indicateur TradingView est bien l'EMA 169 (et non le milieu géométrique du tunnel).
2. ~~Longueurs d'EMA des tunnels MTF~~ : **résolu** — 144, 169 et 233.
3. **Tunnel daily absent sur le graphique TradingView de l'utilisateur** : cause non identifiée (autoscale ? historique ? réglage ?). À élucider avant de comparer pixel à pixel.
4. **Pondération du biais** : familles à poids égaux = choix initial, à valider par l'usage puis par les données historiques.
5. ~~Le biais doit-il dépendre du timeframe ?~~ **Résolu : oui, et on n'affiche que le biais du timeframe consulté** (§4.5). Reste à fixer les pondérations des données non liées au timeframe (ETF, carnet, funding instantané).

## 14. Critères d'acceptation (extraits)
- Changer d'actif ou de timeframe met à jour les 8 cartes en moins de 2 s avec des données réelles.
- Les tunnels et pivots d'un actif donné sont **identiques à ceux de TradingView** (écart de prix < 0,05 % sur 5 actifs × 3 timeframes), couleurs et styles repris.
- Une alerte ne se déclenche qu'une fois par épisode et apparaît dans le journal avec son horodatage.
- Aucune carte n'affiche une valeur périmée sans badge de fraîcheur.
- Une source coupée ne bloque pas le reste du tableau de bord.
- Configuration conservée après rechargement et après une mise à jour de version.

---

## 15. Historique des modifications
| Version | Changements |
|---|---|
| 1.0 | Première version, d'après le prototype. |
| 1.1 | Actifs limités à BTC, ETH, SOL, HYPE · tunnels Vegas = EMA 144/169/233 sur les bougies de chaque timeframe (tunnel 576/676 supprimé) · biais par timeframe, pastille de biais dans l'en-tête · zone de biais réorganisée (notes puis barre de progression) · alertes et sources déplacées dans l'en-tête, en-tête allégé · fermeture des fenêtres flottantes (clic extérieur, Échap) · survol des murs de la heatmap · plein écran des cartes. |
