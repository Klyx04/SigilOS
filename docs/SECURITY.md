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
- **Rate-limit & anti-abus API** : les mutations authentifiées passent par **Redis** (fail-closed). Les
  API publiques sont sous **quotas Redis pondérés** par route (coût 1..10, plafond minute + journalier par
  IP) avec un **ticket de passage éphémère** (`sigilos_public_pass`, HMAC 30 min, cookie HttpOnly
  SameSite=Lax) qui abaisse le quota sans ticket à 20 pts/min ; les appels **navigateur d'un autre site**
  (`Sec-Fetch-Site: cross-site`, Origin/Referer étrangers — hors navigation de document et robots connus)
  sont refusés sur `/api/*` et `/uploads/*`. Les abus franchissant un seuil créent une **alerte God**
  détaillée et dédupliquée (≤ 5/h par type, jamais de jeton/cookie/secret). Le limiteur IP du proxy reste
  un **filet de second rang, en mémoire par process** (table saturée = fail-closed) ; Caddy applique des
  **plafonds hauts mais non nuls** avant Node (assets/fichiers 1200/min, auth/health 120/min, notify
  30/min, reste 3000/min + burst 500/s) et garde les statiques applicatifs exempts.
- **Révocation d'accès temps réel** : un membre exclu ou banni est retiré de sa guilde côté WebSocket (canal `guild:member:revoked` + vérification d'appartenance toutes les 60 s) — il ne reçoit plus les événements de la guilde, même onglet ouvert.
- **Révocation de session immédiate** : en stratégie JWT, les suppressions/bans/déautorisations posent un marqueur Redis lu par le callback `jwt` (`src/lib/session-revocation.ts`) et `getUserContext` refuse une session dont le `User` n'existe plus ; `db.session.deleteMany` seul ne déconnecte pas.
- **Aucun e-mail Discord en base** : le mapping du profil Discord (`src/lib/discord-auth-profile.ts`) force `email: null` — même un ancien octroi `email` conservé par Discord ne réécrit plus `User.email`.
- Le **rapport interne de durcissement** (mesures détaillées, état de l'infrastructure, écarts
  connus) est **volontairement non publié** : publié, il indiquerait à un attaquant où chercher.
  Une demande motivée peut être adressée par le canal privé ci-dessus.

## Écarts connus (état public au 18/12/2026)

Le détail mesuré et les plans de remédiation restent dans le rapport interne non versionné
(`docs/audits/`). Écarts ouverts à date, suivis dans `docs/ROADMAP.md` :

- la revue CODEOWNERS n'est pas encore imposée par les rulesets GitHub (`dev`/`main`) ;
- l'hygiène des logs (`console.*` / PII), l'isolation prod/bêta et la chaîne CI/CD restent à
  traiter dans `audit360-p1` (vague 1 livrée le 18/12 : config publique, actions internes,
  route God, IPv6, CSP production bloquante).

> Ce dépôt est une **vitrine technique** : il n'expose ni donnée d'exploitation, ni secret, ni
> architecture de production.
