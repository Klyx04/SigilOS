# Politique de sécurité — SigilOS

## Signaler une vulnérabilité

**Ne pas ouvrir d'issue publique.** Utiliser le canal privé GitHub :

➡️ **[Signalement privé](https://github.com/Klyx04/SigilOS/security/advisories/new)**
(*Private vulnerability reporting*, activé sur ce dépôt : l'échange reste privé entre vous et le
mainteneur, et donne lieu à un avis de sécurité publié après correctif).

À fournir : description · étapes de reproduction · impact potentiel · version/commit concerné ·
correctif suggéré le cas échéant. **Ne jamais joindre** de donnée d'exploitation réelle, de secret
ou d'export de base.

**Délais** — accusé de réception sous **48 h** · première évaluation sous **1 semaine** ·
correctif selon la gravité (critique : au plus vite · élevée : 1 semaine · moyenne : 2 semaines).

**Périmètre** : le code de ce dépôt et le service en ligne (`sigilos.fr`, `beta.sigilos.fr`).
**Hors périmètre** : le jeu Dofus et les services tiers (Ankama, DofusDB, Metamob…) — à signaler à
leurs éditeurs.

## Versions prises en charge

| Version | État |
|---|---|
| `main` | production |
| `dev` | bêta |

## Ce que ce dépôt garantit

- **Aucun secret versionné** : la configuration passe par des variables d'environnement (modèle
  `.env.example`) et les jetons d'accès sont chiffrés au repos.
- **Secrets hors de portée de l'agent** (config `opencode.json`) : `.env` est refusé en lecture comme
  en écriture, à l'outil **et** aux commandes ; `.env.example` reste seul lisible. Les dossiers de
  credentials (`~/.ssh`, `~/.aws`, `~/.config/gh`…) sont refusés et toute sortie du projet demande une
  validation. Limite assumée : sans bac à sable système, ces règles filtrent les formes directes.
- **Aucune empreinte de machine** : pas de chemin local, d'identifiant personnel, ni d'image
  porteuse de métadonnées — contrôle automatique (`node scripts/check-media-metadata.mjs`) exécuté
  dans la CI **et** avant chaque commit.
- Les actions tierces des workflows sont **épinglées par SHA complet** ; les dépendances sont
  suivies automatiquement (Dependabot) et les alertes traitées dans les délais ci-dessus.
- **Aucun script d'installation non examiné** : tout paquet du lock qui exécute du code à
  l'installation (`preinstall` / `install` / `postinstall`) doit être justifié dans
  `scripts/check-install-scripts.mjs` — contrôle **bloquant** en CI, avant toute installation.
- **Rate-limit** : les mutations authentifiées passent par **Redis** (fail-closed). Le limiteur IP du
  proxy est un **filet de second rang, en mémoire par process** : il refuse les nouvelles IP quand sa
  table est saturée, mais ne coordonne pas plusieurs instances — le plafond amont est tenu par Caddy.
- **Révocation d'accès temps réel** : un membre exclu ou banni est retiré de sa guilde côté WebSocket (canal `guild:member:revoked` + vérification d'appartenance toutes les 60 s) — il ne reçoit plus les événements de la guilde, même onglet ouvert.
- Le **rapport interne de durcissement** (mesures détaillées, état de l'infrastructure, écarts
  connus) est **volontairement non publié** : publié, il indiquerait à un attaquant où chercher.
  Une demande motivée peut être adressée par le canal privé ci-dessus.

## Écarts connus (état public au 17/12/2026)

Le détail mesuré et les plans de remédiation restent dans le rapport interne non versionné
(`docs/audits/`). Écarts ouverts à date, suivis dans `docs/ROADMAP.md` :

- la revue CODEOWNERS n'est pas encore imposée par les rulesets GitHub (`dev`/`main`) ;
- la CSP est en mode **enforce** sur la bêta ; la production doit exiger `CSP_ENFORCE=true`
  (aujourd'hui un simple avertissement au démarrage) ;
- le limiteur IP du proxy est en mémoire par process et ne gère que l'IPv4 (aucun AAAA publié à date) ;
- l'audit 360° du 17/12/2026 est en cours de traitement (rang `audit360-p1`).

> Ce dépôt est une **vitrine technique** : il n'expose ni donnée d'exploitation, ni secret, ni
> architecture de production.
