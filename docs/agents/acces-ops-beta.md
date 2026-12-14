---
description: Accès agent aux ops bêta (commande forcée SSH, déploiement, dump, vérifications)
---

# Accès agent — ops **bêta** (commande forcée)

> **Périmètre : bêta uniquement.** La prod reste manuelle et hors passerelle. Cet accès
> complète la lecture seule (`docs/agents/acces-lecture-seule.md`), il ne la remplace pas.
> La passerelle est `scripts/ops/agent-gateway.sh` : **aucun shell**, une liste fermée de
> verbes, un journal `~/backups/agent-ops.log`.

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

## 2. Alias SSH local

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
ssh sigilos-beta-ops "status"                 # dépôt serveur + /api/health bêta
ssh sigilos-beta-ops "list-beta"              # versions bêta publiées sur GHCR
ssh sigilos-beta-ops "list-beta <sha7>"       # un tag précis est-il publié ?
ssh sigilos-beta-ops "deploy-beta <sha7>"     # CI Verify & Build verte exigée, puis deploy
ssh sigilos-beta-ops "dump"                   # sauvegarde PostgreSQL bêta dans ~/backups
ssh sigilos-beta-ops "verify"                 # rush-verify + rush-combats (lecture)
ssh sigilos-beta-ops "class-watch"            # dry-run ; "class-watch --apply" pour appliquer
```

`deploy-beta <sha7>` refuse un SHA absent d'`origin/dev`, une CI non verte ou un tag non
publié sur les 4 images GHCR. `~/backups/agent-ops.log` trace chaque `START`, `END`, `rc`
et refus. **Aucun verbe prod** : `prod`, `rush-delete-archive`, `restore` et tout ce qui
n'est pas listé sont refusés.

## 4. Révocation / rotation

- Retirer la ligne de `~/.ssh/authorized_keys` (ou la déplacer) ;
- supprimer `~/.ssh/sigilos-agent-ops` sur le poste ;
- consulter `~/backups/agent-ops.log` pour l'historique.

## 5. Déploiement sans mot de passe admin

`scripts/deploy-cd.sh` détecte Docker au démarrage : `docker` direct si le groupe `docker`
est actif, sinon `sudo -n docker` (NOPASSWD), sinon `sudo docker` (invitation manuelle).
Une fois `sigiladmin` dans le groupe `docker`, le déploiement manuel **et** la passerelle ne
redemandent plus le mot de passe.
