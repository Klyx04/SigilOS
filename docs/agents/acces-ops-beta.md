---
description: Accès agent aux ops bêta (commande forcée SSH, déploiement, dump, vérifications)
---

# Accès agent — ops **bêta** (commande forcée)

> **Périmètre : bêta uniquement.** La prod reste manuelle et hors passerelle. Cet accès
> complète la lecture seule (`docs/agents/vps-read-only.md`), il ne la remplace pas.
> La passerelle est `scripts/ops/agent-gateway.sh` : **aucun shell**, une liste fermée de
> verbes, un journal `~/backups/agent-ops.log`.
>
> **Clé admin interdite à l'agent** : `myvps`, `id_ed25519` et `sudo` ne servent jamais à
> l'agent. Toujours `-i <clé dédiée> -o IdentitiesOnly=yes` : mesuré le 14/12/2026, sans
> `IdentitiesOnly=yes`, la clé admin chargée dans `ssh-agent` répond avant et ouvre un shell
> non restreint.

## 1. Préparer le compte VPS (une fois)

L'agent se connecte avec une **clé dédiée** à `sigiladmin`, dont la ligne
`authorized_keys` force la passerelle (`restrict` coupe PTY et redirections). Il n'obtient
ni shell interactif, ni prod, ni secret.

```bash
# 1) Docker sans mot de passe pour les scripts de déploiement (sigiladmin est déjà admin)
sudo usermod -aG docker sigiladmin
# puis se reconnecter (ou `newgrp docker`) pour que le groupe soit actif

# 2) Fichier d'environnement GHCR (lu par la passerelle, jamais loggé)
install -d -m 700 ~/.config/sigilos
cat > ~/.config/sigilos/agent-ops.env <<'EOF'
GHCR_TOKEN=ghp_xxx            # token read:packages uniquement
GHCR_USER=klyx04
GHCR_TOKEN_EXPIRY=2027-01-31  # optionnel
EOF
chmod 600 ~/.config/sigilos/agent-ops.env
```

Sur le poste, générer une clé **dédiée** (hors dépôt) :

```powershell
ssh-keygen -t ed25519 -a 100 -C "sigilos-agent-ops (beta)" -f "$env:USERPROFILE\.ssh\sigilos-agent-ops"
Get-Content "$env:USERPROFILE\.ssh\sigilos-agent-ops.pub"
```

Sur le VPS, ajouter **une ligne** dans `~/.ssh/authorized_keys` de `sigiladmin` (remplacer
`<PUBKEY>` et la date d'expiration, 90 jours) :

```
restrict,command="/home/sigiladmin/SigilOS/scripts/ops/agent-gateway.sh",expiry-time="20270314" <PUBKEY> sigilos-agent-ops
```

Vérifier que le script est exécutable (`chmod +x ~/SigilOS/scripts/ops/agent-gateway.sh`).

## 2. Connexion depuis le poste

L'alias SSH est facultatif ; la commande complète utilisée par l'agent est :

```powershell
ssh -i "$env:USERPROFILE\.ssh\sigilos-agent-ops" -o IdentitiesOnly=yes -o BatchMode=yes -p 2222 sigiladmin@213.32.18.129 "status"
```

Si tu ajoutes un alias, il doit porter `IdentitiesOnly yes` (sinon la clé admin de
`ssh-agent` peut répondre à la place) :

```sshconfig
Host sigilos-beta-ops
  HostName 213.32.18.129
  Port 2222
  User sigiladmin
  IdentityFile ~/.ssh/sigilos-agent-ops
  IdentitiesOnly yes
  BatchMode yes
```

## 3. Verbes autorisés

```bash
ssh …sigilos-agent-ops "status"                 # dépôt serveur + /api/health bêta
ssh …sigilos-agent-ops "list-beta"              # versions bêta publiées sur GHCR
ssh …sigilos-agent-ops "list-beta <sha7>"       # un tag précis est-il publié ?
ssh …sigilos-agent-ops "deploy-beta <sha7>"     # CI Verify & Build verte exigée, puis deploy
ssh …sigilos-agent-ops "dump"                   # sauvegarde PostgreSQL bêta dans ~/backups
ssh …sigilos-agent-ops "verify"                 # rush-verify + rush-combats (lecture)
ssh …sigilos-agent-ops "class-watch"            # dry-run ; "class-watch --apply" pour appliquer
ssh …sigilos-agent-ops "rush-fix-added"         # dry-run ; "rush-fix-added --apply" pour appliquer
ssh …sigilos-agent-ops "rush-audit"             # dry-run ; "rush-audit --apply" pour appliquer (dump préalable)
ssh …sigilos-agent-ops "game-reconcile"          # dry-run réconciliation bêta (snapshot stable → base)
ssh …sigilos-agent-ops "game-reconcile --apply a" # applique la passe a|b|c|d|e|f|all (dump préalable obligatoire)
```

`game-reconcile` est **bêta uniquement**, dry-run par défaut, passes `a` (référentiels),
`b` (panoplies), `c` (quêtes), `d` (objets & recettes), `e` (bestiaire : `MonsterStat` + `Monster`/`MonsterFamily` existants) ; aucune suppression et journal `GameDataChangeLog` pour chaque écriture.
Le conteneur `ops-beta` monte le volume bêta `uploads-beta-data` pour lire les snapshots et partager le **verrou fichier** de réconciliation avec le worker.

`deploy-beta <sha7>` refuse un SHA absent d'`origin/dev`, une CI non verte ou un tag non
publié sur les 4 images GHCR. `~/backups/agent-ops.log` trace chaque `START`, `END`, `rc`
et refus. **Aucun verbe prod** : `prod`, `rush-delete-archive`, `restore` et tout ce qui
n'est pas listé sont refusés.

## 4. Déploiement bêta — règle de l'agent

- **Systématique après CI verte** : après le merge sur `dev`, l'agent attend que
  **`Verify & Build`** ET **`Build & Push`** soient verts sur le commit de merge.
- **Lots applicatifs** (code/config qui change le runtime) : l'agent lance
  `deploy-beta <sha7>`, vérifie la santé (`status` / `/api/health`) et l'écrit dans son rapport
  final : **sha déployé + heure + résultat**. Les lots purement docs/tests/scripts ops ne
  redéploient pas l'application.
- **Migration en attente** : accord humain obligatoire avant de déployer (le déploiement joue
  les migrations).
- **Échec** : sortie collée, pas de masquage ; retour au SHA précédent via
  `deploy-beta <sha-précédent>` seulement après accord.
- **Permissions des fichiers publics** : la passerelle tourne en `umask 077` ; `deploy-cd.sh` exécute `git pull` en `umask 022` puis remet `a+r` sur les fichiers suivis de `public/` (parents `a+rx`) — sans ça, un `worldmap.json` réécrit arrive en `0600` et Caddy répond **403** sur `/game-data/*` (mesuré le 16/12/2026).
- **Comment le mainteneur contrôle** : `~/backups/agent-ops.log` (une ligne `START` / `END
  rc=` par verbe, avec le SHA), `status` (santé bêta), et le rapport final de l'agent.
  Limite connue : `status` affiche le HEAD du dépôt serveur et non le tag de l'image qui tourne ;
  le SHA déployé fait foi dans le log et dans le rapport.

## 5. Révocation / rotation

- Les deux clés agent expirent le **14/03/2027** : ajouter la nouvelle clé, tester, puis retirer
  l'ancienne ligne de `~/.ssh/authorized_keys` (sauvegarde préalable) ;
- supprimer `~/.ssh/sigilos-agent-ops` sur le poste ;
- `ssh-add -d` de la clé admin si elle a été chargée dans `ssh-agent` pour une session agent ;
- consulter `~/backups/agent-ops.log` pour l'historique.

## 6. Déploiement sans mot de passe admin

`scripts/deploy-cd.sh` détecte Docker au démarrage : `docker` direct si le groupe `docker`
est actif, sinon `sudo -n docker` (NOPASSWD), sinon `sudo docker` (invitation manuelle).
Une fois `sigiladmin` dans le groupe `docker`, le déploiement manuel **et** la passerelle ne
redemandent plus le mot de passe.
