# 📚 Documentation SigilOS — index

Toute la documentation du projet vit ici. Un seul point d'entrée, une seule arborescence :
plus aucun `.md` de documentation n'est éparpillé ailleurs (hors `docs/`, il n'y a que `AGENTS.md`
— l'amorce lue automatiquement par les assistants IA —, `README.md` à la racine, et les `README.md`
colocalisés d'un sous-projet autonome).

## Par où commencer

| Tu veux… | Ouvre |
|---|---|
| **Travailler avec un assistant IA** (amorce obligatoire) | [`../AGENTS.md`](../AGENTS.md) |
| Comprendre le projet (vitrine publique) | [`../README.md`](../README.md) |
| Lancer le projet en local | [`DEVELOPPEMENT.md`](./DEVELOPPEMENT.md) |
| Le contexte technique condensé (archi, modules, pièges) | [`CONTEXT.md`](./CONTEXT.md) |
| Coder aux conventions du projet (sécu, patterns) | [`RULES.md`](./RULES.md) |
| La posture sécurité réelle | [`SECURITY.md`](./SECURITY.md) |
| Exploiter le VPS (cron, déploiement, incidents) | [`MAINTENANCE.md`](./MAINTENANCE.md) |
| Savoir quoi faire et dans quel ordre | [`ROADMAP.md`](./ROADMAP.md) — feuille de route unique |
| Comprendre l'arborescence fichier par fichier | [`arbo/CARTE-DU-PROJET.md`](./arbo/CARTE-DU-PROJET.md) |

## L'arborescence

```
docs/
├── README.md                      ← ce fichier (index)
├── CONTEXT.md                     point d'entrée technique (architecture & état, condensé)
├── DEVELOPPEMENT.md               mise en route locale (prérequis, env, commandes, dépannage)
├── RULES.md                       conventions de code + règles de sécurité non négociables
├── SECURITY.md                    politique de sécurité (découverte par GitHub dans docs/)
├── MAINTENANCE.md                 ops : cron, déploiement, incidents, procédures
├── ROADMAP.md                     feuille de route unique : backlog + ordre
│
├── agents/                        consignes données aux assistants IA
│   │                              (amorce lue automatiquement : `AGENTS.md`, à la RACINE)
│   ├── harnais.md                 harnais agentique : règles, skills, garde-fous, mesure
│   ├── rules/                     règles de zone (01-server … 07-vps), routées par AGENTS.md
│   ├── mutation-testing.md        mesurer un test (Stryker), pilote sur une règle pure
│   ├── vps-read-only.md           accès agent au VPS : clé SSH à commande forcée, lecture seule (bêta)
│   ├── journal-sessions-2026.md   archive des 171 blocs de session (à la demande)
│   ├── archive/                   anciennes sources d'ordre (FILE-EXECUTION, BRIEF, amorce)
│   ├── activeContext.md           journal de session (état réel entre deux sessions)
│   ├── zone-volatile.md           règle de la zone de brouillons `src/temp/` (recréée au besoin)
│   ├── git-push.md                procédure de push / PR
│   ├── prisma-schema-change.md    procédure de changement de schéma
│   ├── add-cron-task.md           ajouter une tâche cron
│   ├── discord-module.md          module Discord (embeds, interactions)
│   ├── dev-local.md               environnement de dev local
│   ├── deploy-vps.md              déploiement VPS
│   ├── acces-lecture-seule.md     accès SSH + Postgres **lecture seule** de l'assistant (mesures bêta)
│   ├── disaster-recovery.md       reprise après sinistre
│   ├── dofus-quest-compile.md     compilation des quêtes Dofus
│   ├── siphon-worldmap.md         siphon de la worldmap
│   └── sync-game-assets.md        synchronisation des assets de jeu
│
├── ops/                           procédures d'exploitation (runbooks)
│   └── GUIDE-DEPLOIEMENT-PROD-JOUR-J.md
│
├── plans/                         chantiers produit (en cours / à venir)
│   ├── (l'ordre et l'état vivent dans ../ROADMAP.md ; aucune amorce : références de module uniquement)
│   ├── PLAN-ROLES-ANCIENNETE.md   chantier Y : rôles automatiques par ancienneté (paliers `jours → rôles`, annonce)
│   ├── PLAN-ROLES-SUCCES.md        chantier S : rôles par points de succès ladder (paliers `points → rôles`)
│   ├── PLAN-MOTEUR-ROLES-MULTI-SOURCES.md  chantier Y+ : moteur unique ancienneté + vocal + contribution (garde-fous, 1 migration)
│   ├── PLAN-COMMANDES-SLASH.md     chantier Z : commandes slash personnalisées (catalogue ∪ guilde, payloads dérivés)
│   ├── PLAN-ACTIVITE-GUILDE.md     chantier N : activité de guilde enrichie & notifications (aucune migration)
│   ├── PLAN-DEMO-PUBLIQUE.md       chantier S : démo publique en lecture seule (trace ; /demo retirée le 20/12/2026)
│   ├── PLAN-GUILDES-CYCLE-DE-VIE.md  cycle de vie d'une guilde : décisions D-A→D-E, preuves, glossaire
│   ├── PLAN-SOUVERAINETE-IMAGES.md  souveraineté des visuels : S1→S4, critères vérifiables
│   ├── PLAN-DESLOP-ANNUAIRE.md     deslop de l'annuaire (volet membres de M-1)
│   ├── PLAN-RACCORD-DOFUSDB.md     raccord DofusDB (données de combat + visuels)
│   ├── PLAN-REFONTE-OBJECTIF-DOFUS.md  Objectif Dofus : hub, fiches, DofusDex ISO, entraide, Ganymède, sûreté de progression
│   ├── PLAN-GUIDES-AUTONOMES.md     guides autonomes DofusPlanet, zones/Dofus, parcours, réfugiés (rang 71)
│   ├── PLAN-DONNEES-JEU-CLIENT.md   pipeline client Dofus, fiches encyclopédie, 6 onglets Ressources, éjection providers (rangs 31/70)
│   ├── PLAN-STATS-MEMBRE.md         stats membre, présences/no-show, vocal/co-présence, entraide, essai (rang 72)
│   ├── PLAN-REFONTE-BONUS.md        module Bonus + sélecteur de rôles DA Gouache (rang 74)
│   ├── PLAN-PUBLIC-V2.md            landing V2, /boss, /bestiaire, annuaire /guilds, illustrations (rang 69)
│   ├── PLAN-REFONTE-PROFIL-DASHBOARD.md profil dashboard : déslop, accent, onglets (reste P2-ter)
│   ├── PLAN-REFONTE-RUSH-SYLVESTRE.md  refonte du rush Sylvestre (T-1 → T-6)
│   ├── ARCHITECTURE-ALIGNEMENT-RUSH-SYLVESTRE.md  rush : architecture d'alignement
│   ├── MAPPING-RUSH-SYLVESTRE.md  rush : mapping des données
│   ├── RUSH-DEVELOPPEMENT-SUITE.md  **rush : fiche unique des restes (section ⚡)** puis blocs S0→S6
│   ├── PERF-WEB.md                  perf : mesure de charge, diagnostic, lots P0→P3
│   ├── PLAN-SOLVEURS-TACTIQUES.md solveurs tactiques (à cadrer)

│   ├── PLAN-REFONTE-ONBOARDING.md
│   ├── PLAN-REFONTE-TICKETS-V2.md  module Tickets : état mesuré + ce qui reste pour le boucler
│   ├── PLAN-REFONTE-GOD-GUILDES.md refonte God « Guildes & Users » : 12 chantiers, 7 lots
│   ├── PLAN-TICKETS-GOD.md        module tickets d'exploitation : `?tab=tickets`, UI à refondre, `ticket-bot` à revoir (brief 08/11/2026)
│   ├── PLAN-RETENTION-TELEMETRIE-JOURNAUX.md  rétention : télémétrie 90 j + activité 365 j, `cleanup-logs` + janitor (go-ahead attendu)
│   ├── PLAN-GOD-TELEMETRIE-OVERVIEW.md  God : télémétrie lisible (filtre guilde, chemins complets) + vue d'ensemble allégée

│   ├── PLAN-RAID.md                raid : clôture/no-show, strat, overlay, données (relevé mesuré 01/10/2026)
│   ├── PLAN-INSCRIPTIONS-CREATEUR.md  inscriptions par le créateur (rang 67) : règles, garde-fous, preuves
│   ├── MODULE-RUSH-SYLVESTRE.md    module Rush Sylvestre : carte des fichiers + chantiers (agrégateur)
│   ├── REFONTE-EDITEUR-RUSH.md    éditeur God Rush : audit UX mesuré + lots E1→E5 (studio 3 panneaux)
│   ├── PLAN-ESPACE-VISITEUR.md     chantier PV : compte Discord public, profil visiteur, progression en base, annuaire par serveur (RGPD)
│   ├── PLAN-SALONS-VOCAUX.md       module « salons vocaux » : cahier produit/technique V2.1 (à cadrer)
│   ├── DECISION-OUVERTURE-LANDING.md
│   └── SEO_REPRISE.md
│
├── reference/                     références stables
│   ├── GALERIE-DOFUSBOOK-RELAIS.md
│   ├── I18N_GUIDE.md
│   ├── GLOSSARY-EN.md
│   ├── FACTS_GUILDE_2026.md
│   ├── OCR_STRATEGY_2026.md
│   ├── METAMOB-API.md             API Metamob mesurée (routes, matches, veille)
│   ├── TOUGLI-API.md              API Tougli mesurée (guides, objectives, `choice`/`condition`)
│   ├── DOFUSDEX.md                 DofusDex officiel du client (31 progressions, 116 étapes, 793 objectifs)
│   ├── QUEST-PREREQUISITES.md      prérequis entre quêtes (Tougli 430/530, client 990/1 984)
│   └── REDIS-OCR-SETUP.md
│
├── arbo/                          état et journal de l'arborescence
│   ├── CARTE-DU-PROJET.md         « c'est quoi ce fichier ? » + méthode de tri
│   ├── AUDIT-ARBO-2026-09.md      audit chiffré + registre des suppressions
│   └── ARCHIVES-TEMP-2026-09.md   où est passé l'ancien `src/temp`
│
└── audits/                        rapports d'audit (NON versionnés, locaux par choix)
```

## Règles de la documentation

1. **Un sujet = un fichier.** Une doc périmée est corrigée ou supprimée, jamais laissée à dériver.
2. **Tout nouveau `.md` va dans `docs/`** (jamais à la racine de `src/`, `scripts/` ou autre). Seule
   exception : `AGENTS.md`, à la racine — le standard impose cet emplacement pour être lu
   automatiquement par les assistants IA.
3. **Jamais de rapport d'audit versionné** : il va dans `docs/audits/` (ignoré par git).
4. **Un chemin cité doit exister.** Avant de renommer/déplacer un fichier, mettre à jour ses citations
   (`git grep -n "nom-du-fichier"`).
5. **Une seule zone volatile** : `src/temp/` (brouillons de session, **jamais versionnée** ; règle :
   [`agents/zone-volatile.md`](./agents/zone-volatile.md)). Le corpus d'audit du 20/09 a été **déplacé**
   dans `src/temp/archive/audit-2026-09/` le 19/10/2026 (aucune suppression).
