# 🧠 CONTEXT — SigilOS (Contexte global à fournir à chaque prompt)

> **Point d’entrée du contexte projet — VERSION CONDENSÉE (mise à jour 2026-12-21, après audit 360° et refonte des plans ; rapport détaillé local non versionné dans `docs/audits/`).**
> ⚠️ L’historique détaillé des sessions (avant le 21/08/2026) était archivé **hors dépôt** : ces archives
> ont été **supprimées le 20/09/2026**, en clôture de la purge d'historique (constat et inventaire des
> lots : `docs/arbo/ARCHIVES-TEMP-2026-09.md`). NON relu par les prompts.
> 📌 **État actuel & prochaines priorités** : `docs/agents/activeContext.md` — c'est la référence pour
> « où on en est ».
> Les sections ci-dessous décrivent l'**architecture & le produit** (stables) ; l'état du chantier évolue :
> suivez `docs/agents/activeContext.md`.

---

## 👉 À fournir pour chaque prompt (démarrage rapide)

- **Rien à coller** : l'amorce des assistants vit à la racine du dépôt — **`AGENTS.md`**, lu automatiquement
  par Cline, Cursor, Copilot, Codex… Elle route vers les sources de vérité et rappelle les invariants.
- **Ce fichier (`docs/CONTEXT.md`) décrit l'architecture et le produit** — il n'est **pas** à lire par
  défaut. L'IA ouvre ensuite selon le sujet (sécurité → `docs/SECURITY.md`, conventions → `docs/RULES.md`,
  infra → `docs/MAINTENANCE.md`, SEO → `docs/plans/SEO_REPRISE.md`).
- **Ne pas** déverser tout le dépôt dans le prompt : `AGENTS.md` + la source du sujet suffisent.

## 🏗️ Vue d’ensemble

- **Produit** : Bot Discord + Dashboard web pour la gestion de guildes Dofus (missions, ladder, calendrier, services, jeux, etc.).
- **Stack** : Next.js 16 (App Router + Server Actions + RSC) · React 19 · TypeScript 5 · Prisma 7 · PostgreSQL · Redis (BullMQ) · Discord.js v14 · Socket.IO · Tailwind 4.
- **Archi** : Server-first + App Router ; **multi-tenant** (une app pour toutes les guildes, données scopées par `guildId`).
- **Auth** : Auth.js v5 (Discord OAuth, JWT, cookies `httpOnly`/`SameSite`/`__Secure-*` en prod).
- **Infra** : VPS Docker (app, bot, workers, ws, db, redis, monitoring) orienté **Caddy** reverse proxy · **Cloudflare Workers** (proxies ladder/dofusbook) · Prometheus interne + God « Système & Infra » · Sentry · Backups GPG → Cloudflare R2.
- **CI/CD** : GitHub Actions (`dev`→beta, `main`→prod), `npm audit`, Semgrep, Trivy, Gitleaks. Déploiement CD (build GitHub → images GHCR → VPS `scripts/deploy-cd.sh`, ~30s). Fallback historique `scripts/deploy.sh` ; rollback `scripts/deploy-cd.sh <env> <sha7>` (les images par SHA restent sur GHCR), `scripts/rollback.sh` seulement pour les images locales de l'ancien `deploy.sh`. Voir `docs/MAINTENANCE.md`.

## 🧭 Chantier global — backlog unique

> 📌 Pour les prompts, lire **`docs/ROADMAP.md`** : c'est LA source unique des demandes ouvertes
> (blocs de session + entrées de module + priorités).
> L'historique annoté complet (toutes demandes depuis 2026, mémos, plans de chantier) était **hors dépôt** :
> ces archives ont été **supprimées le 20/09/2026** (cf. `docs/arbo/ARCHIVES-TEMP-2026-09.md`).

### 🔴 Résilience Discord long terme — chantier #223 (suivi dans `docs/ROADMAP.md`)
> ✅ **P0 + P1 + P2 + fix CodeQL FAIT + MERGÉ (PR #520, `6e5a779a3`)** — anti-obfuscation (name nullable, UI « Salon masqué ») · signature Ed25519 UNIFIÉE (anti-replay ±300 s, clé 64 hex, fail-closed 401) · route webhook au FORMAT RÉEL (PING→204, `APPLICATION_AUTHORIZED`/`DEAUTHORIZED` ; handlers Gateway morts supprimés — Gateway = source de vérité) · fetch membres centralisés · invite SANS `permissions=8` (bitmask 6356836904068) · User-Agent `DiscordBot (url, version)` · doc intents · **fix CodeQL SSRF** (barrière regex ancrée). Vérifs : tsc 0 · lint 0 · **283/283** · build OK · **CodeQL vert**.
> 🟢 **Reste (P3 + finition + veille)** : outbox BullMQ/Redis écritures Discord · révocation de session Auth.js sur `APPLICATION_DEAUTHORIZED` · rapatrier les fetch directs restants (`dungeon-finder-actions`, `service-actions`, `profile-actions`, `god-discord-actions`) · **veille mensuelle changelog Discord** (jour J 16/11/2026 : checklist `docs/agents/discord-jour-j-2026-11-16.md`).
> 📄 Checklist jour J Discord + veille liée : `docs/agents/discord-jour-j-2026-11-16.md` · suivi backlog : `docs/ROADMAP.md` · historique : `docs/agents/journal-sessions-2026.md`. Les plans maîtres externes d'août 2026 ne sont plus dans le dépôt (archivés hors dépôt).
> 🔒 Consignes stabilité long terme (plan maître §5) : couche anti-corruption unique, IDs only (jamais de noms), name nullable, v10 explicite, UA, signature + timestamp, **pas d’upgrade v11 sans preuve changelog**.

### Sessions récentes

Voir `docs/agents/activeContext.md` (6 dernières sessions) et `docs/agents/journal-sessions-2026.md` (historique complet, à la demande). Ce fichier ne recopie pas l'historique : il décrit l'architecture et le produit.

## 🎨 Assets disponibles (réutilisables dans tout chantier)

- **Design / directions UI (maquettes HTML à plat)** : **archivées hors dépôt le 19/09/2026** → `A:\SigilOS--temp-archive-2026-09-19\lot4-src-temp-avant-vidage\` (`sigilos-home-direction-2026.html`, `test.html`, `refonte-rush-sylvestre-2026.html`, `refonte-marche/maquette-lot-multiple.html` — recherche par nom de fichier). Cf. `docs/arbo/ARCHIVES-TEMP-2026-09.md`.
- **Landing / vitrine** : `public/assets/landing/` → `bg-guild.jpg` (hero), `icone-dofus.png`, `mission-preview.png`, `songes-preview.png` · `public/assets/icons/dofus_landing.png` · `public/hall-guilde.jpg` · `public/noise.svg`. **Landing publique (Gouache Wakfu, 20/12/2026)** : composants `src/components/landing/wakfu/*` dans la portée `[data-da="wakfu"].da-public` (passerelle de tokens dans `globals.css`, styles `da-landing-*` dans `da-wakfu.css`) — **plus aucune capture PNG depuis le 20/09/2026** ; anciennes maquettes `landing/registre/*` supprimées : `src/lib/landing-figures.ts`, son test et les 4 visuels `public/assets/screenshots/{dashboard-guilde,calendrier-sorties,missions-guilde,guide-sylvestre}.png` ont été supprimés. Image de partage social : `public/assets/landing/bg-guild.jpg` (1250×639, référencée par `public/maintenance.html`). **Captures de `public/assets/screenshots/`** : les 14 captures des **docs des modules** ont été **retirées le 12/10/2026** (obsolètes — elles ne sont plus référencées par `src/lib/docs-catalog.ts`, et les 13 fichiers ont été supprimés). Restent `map-monde.png` (**embed du bot** `GeoguesserManager`) et `tableau-de-bord.png` (cité par des notes). Le harnais `scripts/capture-screenshots.mjs` peut les régénérer. L'interface God `/god/landing` (feature #140, table `LandingScreen`) a été **retirée le 17/09/2026**.
- **Icônes Dofus** : `public/module-dofus/Dofus_*.png` (28 fichiers, dont `Dofus_Dofoozbz.png`). **Classes** : `public/assets/dofus/classes/<n>.png` (19 fichiers) — passer par `DOFUS_CLASSES`/`getClass()` (`src/lib/dofus-assets.ts`), jamais par une URL écrite à la main. **Serveurs Unity** : `DOFUS_UNITY_SERVERS` (`src/lib/presentation-constants.ts`, groupés Monocompte/Classique/Pionnier mono/Pionnier/Épique) — il n'existe **pas** d'icône de serveur dans le dépôt (nom seul).
- **Ambiance audio Dofus (archivé, **hors dépôt** depuis le ménage du 17/09/2026)** : les 8 mp3 (`Dofus_{Ebene,Emeraude,Ivoire,Nébuleux,Ocre,Pourpre,Turquoise,Vulbis}.mp3`) sont dans `A:\SigilOS--temp-archive-2026-09-17\lot5\ambiance-dofus\` ; la spec reste à `archive/media/ajout-ambiance-Dofus/spec-audio-dofus-dashboard.md` (+ `LISEZ-MOI.md`).
- **Divers (archivé)** : `archive/media/` → `fuji-dofensive.png`, `fuji-sigilos.png`, `map-servitude.png`.
- **Uploads (`/api/upload`, super-admin only)** : l'écriture va dans `private_uploads/<scope>/` et l'URL publique est `/uploads/<scope>/<uuid>.webp`, réécrite par `src/proxy.ts` vers `/api/storage/<scope>/…`. **Le scope décide de la visibilité** : `docs` (défaut) exige une session, tandis que `guides` et `assets` sont servis **publiquement** (`isPublicPresentationAsset` dans `src/app/api/storage/[...path]/route.ts`). Un visuel affiché sur une page publique (image de bloc de guide, bandeau) doit donc être uploadé avec `uploadImageFile(file, "guides")` — sinon l'image répond **401** aux visiteurs anonymes. ⚠️ Le scope `landing` a existé pour la feature #140 : il a été **retiré le 17/09/2026** avec le reste du pilotage God de la landing.
- **Progression invitée (guide public, sans compte)** : tout vit dans `localStorage`, sous `sigil_guest_<slug>_…` et **la clé décide du personnage** — `sigil_guest_<slug>_completed_ms|steps|bookmarks` (visiteur **sans** personnage déclaré, clés historiques) ou `sigil_guest_<slug>_c_<pseudo>-<idServeur>_…` (personnage déclaré : classe + pseudo + serveur, tous facultatifs). Passer **toujours** par `src/lib/guest-progress.ts` (`guestProgressPrefix`, `readGuestProgress`, `readGuestCharacter`, `adoptAnonymousGuestProgress`) : c'est ce module qui garde la page publique **et** `GuideOverlayClient` sur le même emplacement (`guestStoragePrefix`), et qui évite d'écrire une clé à la main (donc de perdre la progression d'un visiteur).
- **Encodage des fichiers (règle dure)** : tout fichier du dépôt est en **UTF-8 sans BOM**. **Ne jamais** réécrire un fichier source avec `Get-Content` / `Set-Content` / `Out-File` / `>` de **PowerShell 5.1** : il *lit* l'UTF-8 en Windows-1252, donc un simple aller-retour transforme `↗` en `↗` (U+00E2 U+2020 U+2014), `é` en `é`, `─` en `─` — c'est un **double encodage silencieux** (déjà arrivé sur `src/app/globals.css`, ~450 chaînes ; les formes fautives sont montrées ici **exprès**). Éditer avec les outils de l'IDE, et contrôler après toute retouche massive : `node scripts/scan-mojibake-all.mjs` doit afficher **0 fichier** (réparation : `fix-mojibake.mjs`).

## 🔒 Non-négociables (résumé — détail : `docs/RULES.md` + `docs/SECURITY.md`)

1. **Auth sur chaque action** : `auth()` / `getUserContext(guildId)` en début.
2. **Guild isolation** : toute requête BDD filtrée par `guildId`.
3. **Fail-closed, jamais fail-open** : si une API tierce échoue → REFUSER.
4. **Pas de secret en dur ni de fallback** : `process.env.*` uniquement.
5. **Comparaison de secrets en temps constant** (`timingSafeEqual`).
6. **Validation & bornes** : Zod sur toutes les entrées ; borner les valeurs externes.
7. **Vérifier l’appartenance à la guilde** avant toute écriture multi-tenant.
8. **Pas de `console.log` en prod** → `logger` de `@/lib/logger`.
9. **Rapports d’audit JAMAIS commités** (`docs/audits/`, `AUDIT_*.md`, `src/audit-*`).
10. **Secrets jamais commités** (`.env*`).

## 📚 Références détaillées

| Fichier | Rôle |
|---------|------|
| **`docs/CONTEXT.md`** | Ce fichier — point d’entrée (condensé) |
| [`RULES.md`](./RULES.md) | Conventions + règles sécu non-négociables + patterns copy-paste |
| [`SECURITY.md`](./SECURITY.md) | Politique de sécurité **publique** : signalement privé, périmètre, garanties |
| [`MAINTENANCE.md`](./MAINTENANCE.md) | Infra VPS : backups, monitoring, déploiement, urgence ; ops en attente (fenêtre VPS, tickets) |
| [`ROADMAP.md`](./ROADMAP.md) | Feuille de route unique : backlog, ordre, décisions en attente |
| [`plans/PLAN-DONNEES-JEU-CLIENT.md`](./plans/PLAN-DONNEES-JEU-CLIENT.md) | Données de jeu : client Dofus primaire, fiches encyclopédie, 6 onglets Ressources, éjection providers, placements §5 |
| [`plans/PLAN-GUIDES-AUTONOMES.md`](./plans/PLAN-GUIDES-AUTONOMES.md) | Guides autonomes DofusPlanet, zones/Dofus, parcours, réfugiés |
| [`plans/PLAN-STATS-MEMBRE.md`](./plans/PLAN-STATS-MEMBRE.md) | Stats membre, présences/no-show, vocal/co-présence, entraide, checklist essai |
| [`plans/PLAN-PUBLIC-V2.md`](./plans/PLAN-PUBLIC-V2.md) | Landing V2, `/boss`, `/bestiaire`, annuaire `/guilds`, illustrations |
| [`plans/PLAN-REFONTE-BONUS.md`](./plans/PLAN-REFONTE-BONUS.md) | Module Bonus + sélecteur de rôles (DA Gouache) |
| [`DEVELOPPEMENT.md`](./DEVELOPPEMENT.md) | **Mise en route locale** : prérequis, les 3 fichiers `.env`, démarrage, commandes npm, tests, déploiement, dépannage (le `README.md` racine est une **vitrine publique**, sans détail technique) |
| [`DECISION-OUVERTURE-LANDING.md`](./plans/DECISION-OUVERTURE-LANDING.md) | **Décision ouverture prod & landing immersive** : vitrine `maintenance.html` vs `page.tsx`, checklist ouverture, statut CTA contrasté |
| [`prisma/schema.prisma`](../prisma/schema.prisma) | Schéma BDD (source de vérité) |
| [`docs/agents/discord-jour-j-2026-11-16.md`](./agents/discord-jour-j-2026-11-16.md) | Chantier #223 : checklist jour J Discord et veille liée (16/11/2026) |
| archives externes | Historiques complets + mémos/amorces/média — **hors dépôt, supprimées le 20/09/2026** (plus rien à consulter) |

## ⚙️ Règles d’interaction avec l’IA

0. **Terminal local = PowerShell** (séparateur `;`, pas `&&` ; `Remove-Item -Recurse -Force`).
1. **Ne jamais modifier** `docs/audits/`, `src/audit-*`, `AUDIT_*.md`.
2. **Respecter** `docs/RULES.md` (fail-closed, validation, guild isolation, logger).
3. **Avant tout commit** : pas de secret, pas d’audit, `npm run test:run` + `npm run build`.
4. **Nommer les findings** F-xx + fichier précis.
5. **Pousser** sur une branche, puis PR vers `dev`.
6. **Scripts `.ps1` de refactoring ponctuel = HORS GIT** (seuls les scripts de build/déploiement/maintenance sont commités).
7. **Captures d'écran** : pour tout retour visuel (UI, maquette, bug d'affichage, rendu carte/donjon/quête), **demander au user une capture d'écran** plutôt que de deviner.

## 📚 Système de Documentation Intégré (DocDrawer)

> Source de vérité : la base `DocPage` (éditée via `/god/docs`, groupée par module,
> recherche + filtre Membres/Staff). `src/lib/docs-catalog.ts` est une **référence figée**
> (secours + garde-fous de tests) — plus aucun sync, seed ou bouton ne peut écraser les fiches.

### Architecture du système

| Fichier | Rôle |
|---------|------|
| `/god/docs` + `_components/docs-library.tsx` | Bibliothèque God : recherche, portée, groupes par module, opérations voir/modifier/supprimer |
| `src/lib/docs-modules.ts` | Rangements purs : ordre canonique, groupement, slug → route dashboard · contrat `MODULE_DOC_COVERAGE` (un module = une fiche, même vide — testé) |
| `src/components/editor/advanced-editor.tsx` | TipTap : collage Markdown converti, import `.html`, callouts, images |
| `src/components/doc/doc-drawer.tsx` | Slide-over contextuel (TOC auto, scroll-spy, plein écran) |
| `src/components/doc/doc-drawer-context.tsx` | Context React global `openDoc(slug, title)` / `closeDoc()` |
| `src/components/doc/module-help-actions.tsx` | Bouton `[ 📖 Documentation ]` + `[ ❓ Tutoriel ]` à placer dans chaque header de module |
| `src/app/docs/layout.tsx` | Page de documentation complète avec sidebar catégorisée |
| `src/app/docs/[...slug]/_components/doc-viewer.tsx` | Rendu d'une page doc avec TOC latérale droite |
| `src/server/actions/doc-actions.ts` | RBAC : filtre les docs selon `isAdmin`/`isMember`/`PUBLIC` |
| `src/components/doc/doc-content.tsx` | Sanitisation HTML + classes CSS (`callout-tip`, `callout-info`...) |

### Intégration dans un module

```tsx
// Dans le header de chaque page de module (next to tour button)
import { ModuleHelpActions } from "@/components/doc/module-help-actions";

<ModuleHelpActions
    docSlug="mon-module"          // Slug de la fiche en base (créée via /god/docs)
    docTitle="Titre du Module"    // Affiché dans le drawer
    tourPhase="monModuleTour"     // Phase du tour interactif
/>
```

### Niveaux d'accès (RBAC)

| `accessLevel` | Visible par |
|---------------|-------------|
| `PUBLIC` | Tout visiteur non connecté |
| `MEMBER` | Membres connectés avec accès dashboard |
| `ADMIN` | Staff et administrateurs uniquement |

### Classes CSS disponibles dans le contenu HTML

```html
<div class="callout callout-tip">💡 Astuce</div>
<div class="callout callout-info">ℹ️ Information</div>
<div class="callout callout-important">⚠️ Important</div>
<div class="callout callout-warning">🚨 Attention</div>
<table>...</table>   <!-- Tableaux stylés automatiquement -->
<ol class="steps">   <!-- Liste d'étapes numérotées -->
```

### Déploiement VPS

Rien à faire : la doc vit en base et suit les sauvegardes — aucun seed, aucun sync au déploiement.

---

## 🗂️ Archives (tout est conservé, rien n'est supprimé)

- Historique complet des sessions : `archive/contexte/CONTEXT-historique-complet-2026-08-21.md`
- Historique complet du chantier (toutes demandes annotées) : `archive/contexte/chantier-historique-complet-2026-08-21.md`
- Mémos anciens : `archive/memos/` · Amorces anciennes : `archive/amorces/` · Média : `archive/media/`
