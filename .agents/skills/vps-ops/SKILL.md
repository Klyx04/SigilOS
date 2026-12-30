---
name: vps-ops
description: Utiliser pour toute action sur le VPS (lire ou mesurer la bêta, déployer la bêta après CI verte, dump, archive Rush, vérification). Interdit la clé admin myvps et docker compose exec app-* ; impose les clés dédiées à commande forcée (sigilos-agent-ro2 lecture seule, sigilos-agent-ops passerelle bêta), IdentitiesOnly=yes, le dry-run avant --apply, la sauvegarde et la preuve avant/après, et le journal agent-ops.log.
---
# Ops VPS & accès agent

## Règle d'or

L'agent n'utilise **jamais** la clé admin (`myvps`, `id_ed25519`, `sudo`). Il passe uniquement par
les **deux clés dédiées à commande forcée** installées sur `sigiladmin` (expiration **14/03/2027**) :

| Usage | Clé locale | Commande forcée VPS | Verbes |
|---|---|---|---|
| **Lecture seule bêta** | `~/.ssh/sigilos-agent-ro2` | `~/.sigilos-agent/agent-ro.sh` | `status` · `ps` · `logs <app\|worker\|ws\|bot\|db\|redis\|caddy>` · `migrations` · `counts` · `items [id\|nom]` · `monsters [nom]` · `quests [id\|nom]` · `crons` · `csp` · `dofusdex` · `guides` · `game` · `volumes` |
| **Ops bêta** | `~/.ssh/sigilos-agent-ops` | `~/SigilOS/scripts/ops/agent-gateway.sh` | `status` · `list-beta [sha7]` · `deploy-beta <sha7>` · `dump` · `verify` · `class-watch [--apply]` · `rush-fix-added [--apply]` · `rush-audit [--apply]` · `game-reconcile [--apply] [a\|b\|c\|d\|e\|f\|all]` |

```powershell
# Toujours IdentitiesOnly=yes : sinon une clé admin chargée dans ssh-agent répond avant et
# donne un shell non restreint (piège mesuré le 14/12/2026).
ssh -i "$env:USERPROFILE\.ssh\sigilos-agent-ro2" -o IdentitiesOnly=yes -o BatchMode=yes -p 2222 sigiladmin@213.32.18.129 "<verbe>"
ssh -i "$env:USERPROFILE\.ssh\sigilos-agent-ops" -o IdentitiesOnly=yes -o BatchMode=yes -p 2222 sigiladmin@213.32.18.129 "<verbe>"
```

- **Aucun shell, aucun tunnel, aucun `sudo`, aucune prod** : `deploy-beta` refuse un SHA hors
  `origin/dev`, une CI `Verify & Build` non verte ou un tag absent des 4 images GHCR.
- **Journal** : chaque verbe ops et chaque refus sont tracés dans `~/backups/agent-ops.log`
  (START / END / rc) ; les verbes RO sont dans syslog (`sigilos-agent-ro`).
- Le rôle Postgres `sigil_ro` est `SELECT` seul sur les tables jeu/guides (jamais `Account`,
  `Session`, `User`, `Profile`).

## Déploiement bêta (systématique après CI verte)

1. Après merge sur `dev`, attendre les workflows **`Verify & Build`** ET **`Build & Push`** verts
   sur le commit de merge (`gh pr checks` / onglet Actions).
2. Si le lot touche le code applicatif (pas seulement docs, tests ou scripts ops) **et** n'embarque
   pas de migration non validée : `ssh …sigilos-agent-ops "deploy-beta <sha7>"`.
3. Vérifier `status` (santé `/api/health`) et l'annoncer dans le rapport final : **sha déployé +
   résultat**. En cas d'échec : coller la fin de la sortie, ne pas masquer ; proposer le retour au
   SHA précédent (`deploy-beta <sha-précédent>`) après accord.
4. **Jamais de déploiement prod** par l'agent : la prod reste humaine.

## Écriture contrôlée (runbook `scripts/ops/vps.sh`)

Un outil d'administration ne tourne **jamais** dans l'image applicative (`app-beta` / `app-prod`) : elle est standalone et n'embarque pas les dépendances (mesuré le 20/11/2026 : `@prisma/driver-adapter-utils`, puis `postgres-array`). Il tourne dans `ops-beta` / `ops-prod` (stage `ops` du Dockerfile).

1. **Sauvegarde** : `./scripts/ops/vps.sh dump <beta|prod>` — refuser si le fichier est vide.
2. **Dry-run** : `./scripts/ops/vps.sh rush-archive <env>` — coller la sortie.
3. **Appliquer** : `./scripts/ops/vps.sh rush-archive <env> --apply`.
4. **Prouver** : `./scripts/ops/vps.sh rush-verify <env>` (avant et après).
5. **Rollback** : l'archive `rush-sylvestre-archive-*` reste en place ; ne jamais la supprimer avant validation.

## Interdits

- `ssh myvps`, `ssh -i ~/.ssh/id_ed25519 …`, `ssh-add` de la clé admin pendant une session agent.
- `ssh` sans `-o IdentitiesOnly=yes` et `-i` vers une des deux clés dédiées.
- `docker compose exec app-* node scripts/…`
- `npm install` / `npm pack` dans un conteneur applicatif
- une commande SQL ad hoc hors `scripts/ops/vps.sh` (sauf incident déclaré, avec dump préalable)
- tout verbe prod ou toute écriture prod via la passerelle.

Détail : `docs/agents/acces-ops-beta.md` · `docs/agents/vps-read-only.md` · `docs/agents/vps-ops.md`.
