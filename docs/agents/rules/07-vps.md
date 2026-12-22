---
paths:
  - "scripts/agent-ro.sh"
  - "scripts/ops/agent-gateway.sh"
  - "docs/agents/vps-read-only.md"
  - "docs/agents/acces-ops-beta.md"
  - "docs/agents/vps-ops.md"
  - "docs/MAINTENANCE.md"
---

# Règle VPS — accès agent borné, bêta uniquement

- **Deux clés dédiées à `command=` forcé** (expiration 14/03/2027), jamais la clé admin :
  - `sigilos-agent-ro2` → `scripts/agent-ro.sh` (lecture seule bêta) ;
  - `sigilos-agent-ops` → `scripts/ops/agent-gateway.sh` (ops bêta fermées).
- **Toujours** `ssh -i <clé> -o IdentitiesOnly=yes -p 2222 sigiladmin@213.32.18.129 "<verbe>"`.
  Sans `IdentitiesOnly=yes`, une clé admin chargée dans `ssh-agent` passe avant et ouvre un shell
  non restreint (piège mesuré le 14/12/2026). **`myvps` et `id_ed25519` sont interdits à l'agent.**
- **Aucun shell, aucun tunnel, aucun `sudo`** avec ces clés ; toute commande hors liste est
  refusée et journalisée. Aucun argument libre n'est passé à un shell.
- **Verbes RO** : `status`, `ps`, `logs <svc>`, `migrations`, `counts`, `items`, `monsters`,
  `quests`, `crons`, `csp`, `dofusdex`, `guides`, `game`, `volumes`.
- **Verbes ops bêta** : `status`, `list-beta [sha7]`, `deploy-beta <sha7>`, `dump`, `verify`,
  `class-watch [--apply]`, `rush-fix-added [--apply]`, `rush-audit [--apply]`. `deploy-beta` exige un SHA sur `origin/dev`,
  `Verify & Build` verte et les 4 tags GHCR publiés ; chaque verbe est tracé dans
  `~/backups/agent-ops.log`.
- **Déploiement bêta** : après merge sur `dev`, CI `Verify & Build` **et** `Build & Push` vertes,
  l'agent déploie la bêta via `deploy-beta <sha7>` pour tout lot applicatif, vérifie la santé et
  l'annonce (sha + résultat). Une migration en attente impose l'accord humain avant déploiement.
- **Prod** : toujours manuelle et hors passerelle. Aucun verbe prod.
- **Base** : le rôle `sigil_ro` est `SELECT` seulement (tables jeu/guides uniquement). Le mot de
  passe vit dans `/home/sigiladmin/.sigilos-ro.pgpass` (600), jamais dans le dépôt.
- **Changement de capacité** : revue + mise à jour de `docs/agents/vps-read-only.md` /
  `docs/agents/acces-ops-beta.md` + test de la matrice (`status`, `logs`, `migrations`,
  `whoami` refusé).
- **Pas de secret dans les sorties** : les commandes autorisées ne lisent ni `.env`, ni
  token, ni snowflake ; `csp` ne renvoie qu'un booléen.
