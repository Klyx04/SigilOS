#!/bin/bash
set -euo pipefail

# =============================================================================
# 🛡️ SigilOS - Script de Durcissement VPS (Hardening)
# =============================================================================
# Idempotent : peut être relancé sans couper l'accès SSH ni casser UFW.
# Usage: sudo ./scripts/secure_vps.sh

SSH_PORT=2222
USER_NAME="sigiladmin"
SSHD_HARDENING_DROPIN="/etc/ssh/sshd_config.d/10-sigilos-hardening.conf"
FAIL2BAN_DROPIN="/etc/fail2ban/jail.d/sigilos-sshd.local"
SYSCTL_CONF="/etc/sysctl.d/99-sigilos-security.conf"

if [ "$(id -u)" -ne 0 ]; then
    echo "❌ Ce script doit être lancé en root : sudo ./scripts/secure_vps.sh" >&2
    exit 1
fi

echo "🚀 Démarrage de la sécurisation 'Expert 2026'..."

export DEBIAN_FRONTEND=noninteractive

# 1. Mise à jour système et installation des outils
echo "📦 Mise à jour des paquets et outils de base..."
apt-get update
apt-get upgrade -y
apt-get install -y ufw fail2ban curl git unzip software-properties-common ca-certificates gnupg lsb-release htop openssh-server

# 2. Hardening Réseau (Sysctl)
echo "🔒 Application des protections réseau (Anti-Flood/Spoof/CVE)..."
cat > "$SYSCTL_CONF" <<'EOF'
# Désactiver l'acceptation de redirection ICMP (évite les attaques MITM)
net.ipv4.conf.all.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
# Protection contre le SYN Flood
net.ipv4.tcp_syncookies = 1
net.ipv4.tcp_max_syn_backlog = 2048
net.ipv4.tcp_synack_retries = 2
net.ipv4.tcp_syn_retries = 5
# Désactiver le Forwarding IP si non nécessaire (sauf Docker qui s'en occupe)
net.ipv4.ip_forward = 1
# Désactiver l'écoute de l'adresse Source (Anti IP Spoofing)
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
# Fermer MPTCP (multipath TCP) : aucun service du VPS ne l'utilise (mesure du 04/11/2026,
# `ss -M` vide) et c'est le vecteur de la chaîne d'exploitation CVE-2026-98432
# (use-after-free IPv4, fuite KASLR via un listener MPTCP). Repli TCP transparent :
# un client MPTCP retombe sur TCP normal, aucun service n'est dégradé.
# ⚠️ À reposer AVANT tout rebuild d'un binaire Go ≥ 1.24 (MPTCP activé par défaut).
net.mptcp.enabled = 0
# Second chemin de la même CVE : migration de request socket (mptcp/tcp).
net.ipv4.tcp_migrate_req = 0
EOF
sysctl -p "$SYSCTL_CONF" >/dev/null

# 3. Création de l'utilisateur de gestion (si inexistant)
if ! id "$USER_NAME" &>/dev/null; then
    echo "👤 Création de l'utilisateur : $USER_NAME"
    adduser --disabled-password --gecos "" "$USER_NAME"
    usermod -aG sudo "$USER_NAME"
    echo "$USER_NAME ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/$USER_NAME"
    chmod 440 "/etc/sudoers.d/$USER_NAME"
fi

# 4. Hardening SSH — drop-in idempotent, validé AVANT tout rechargement.
echo "🔑 Sécurisation SSH (Port $SSH_PORT)..."
# Préserver l'accès : ne jamais désactiver le mot de passe sans clé publique posée.
HAS_SSH_KEY=0
for keyfile in "/home/$USER_NAME/.ssh/authorized_keys" "/root/.ssh/authorized_keys"; do
    if [ -s "$keyfile" ] && grep -vE '^[[:space:]]*#' "$keyfile" | grep -qE '(^|[[:space:]])(ssh-|ecdsa-|sk-)'; then
        HAS_SSH_KEY=1
    fi
done
if [ "$HAS_SSH_KEY" -ne 1 ]; then
    echo "❌ Aucune clé publique dans authorized_keys ($USER_NAME ou root)." >&2
    echo "   Refus de désactiver PasswordAuthentication : poser une clé SSH puis relancer." >&2
    exit 1
fi

# Le drop-in n'est lu que si sshd_config inclut sshd_config.d (défaut Ubuntu 24.04).
if ! grep -qE '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config\.d/\*\.conf' /etc/ssh/sshd_config; then
    cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.sigilos.bak
    { printf 'Include /etc/ssh/sshd_config.d/*.conf\n\n'; cat /etc/ssh/sshd_config.sigilos.bak; } > /etc/ssh/sshd_config
fi
# Une ancienne ligne `Port` active dans sshd_config serait cumulée avec le drop-in
# (OpenSSH accepte plusieurs Port) : on la neutralise, le drop-in devient la seule source.
if grep -qE '^[[:space:]]*Port[[:space:]]+' /etc/ssh/sshd_config; then
    cp -a /etc/ssh/sshd_config /etc/ssh/sshd_config.sigilos.bak
    sed -i -E 's/^([[:space:]]*Port[[:space:]]+)/# [sigilos drop-in] \1/' /etc/ssh/sshd_config
fi

mkdir -p /etc/ssh/sshd_config.d
SSHD_DROPIN_BACKUP=""
if [ -f "$SSHD_HARDENING_DROPIN" ]; then
    SSHD_DROPIN_BACKUP="$(mktemp)"
    cp -a "$SSHD_HARDENING_DROPIN" "$SSHD_DROPIN_BACKUP"
fi
cat > "$SSHD_HARDENING_DROPIN" <<EOF
# Géré par scripts/secure_vps.sh — ne pas éditer à la main.
Port $SSH_PORT
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
KbdInteractiveAuthentication no
EOF

if ! sshd -t; then
    echo "❌ Configuration sshd invalide — rollback du drop-in." >&2
    if [ -n "$SSHD_DROPIN_BACKUP" ]; then
        cp -a "$SSHD_DROPIN_BACKUP" "$SSHD_HARDENING_DROPIN"
    else
        rm -f "$SSHD_HARDENING_DROPIN"
    fi
    rm -f "$SSHD_DROPIN_BACKUP"
    exit 1
fi
rm -f "$SSHD_DROPIN_BACKUP"

# Vérification de la configuration EFFECTIVE avant de toucher au firewall.
SSHD_EFFECTIVE="$(sshd -T)"
for expected in "port $SSH_PORT" "passwordauthentication no" "permitrootlogin no" "pubkeyauthentication yes"; do
    if ! printf '%s\n' "$SSHD_EFFECTIVE" | grep -qix "$expected"; then
        echo "❌ sshd -T ne confirme pas « $expected » — abandon avant UFW/reload." >&2
        exit 1
    fi
done
echo "✅ sshd -t et sshd -T conformes (port $SSH_PORT, clés uniquement, root interdit)."

# 5. Firewall UFW — ouvrir 2222 AVANT de recharger SSH (accès préservé même si UFW est déjà actif).
echo "🧱 Configuration Firewall (Ports: HTTP, HTTPS, SSH:$SSH_PORT)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow "$SSH_PORT/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp

# Recharger SSH seulement après validation, puis prouver l'écoute sur 2222.
echo "🔁 Rechargement SSH (sshd -t validé)..."
systemctl reload ssh 2>/dev/null || systemctl reload sshd
SSH_LISTENING=0
for _ in 1 2 3 4 5; do
    if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${SSH_PORT}$"; then
        SSH_LISTENING=1
        break
    fi
    sleep 1
done
if [ "$SSH_LISTENING" -ne 1 ]; then
    echo "❌ sshd n'écoute pas sur le port $SSH_PORT après reload — UFW n'est PAS (ré)activé." >&2
    exit 1
fi
echo "✅ SSH écoute sur le port $SSH_PORT."

# L'ancienne ouverture 22/tcp n'a plus lieu d'être une fois 2222 prouvé.
ufw --force delete allow 22/tcp >/dev/null 2>&1 || true
ufw --force enable
echo "✅ Firewall UFW actif (22 fermé, $SSH_PORT/80/443 autorisés)."

# 6. Fail2ban — jail sshd explicitement sur 2222.
echo "🛡️ Configuration fail2ban (jail sshd sur le port $SSH_PORT)..."
mkdir -p /etc/fail2ban/jail.d
cat > "$FAIL2BAN_DROPIN" <<EOF
[sshd]
enabled = true
port = $SSH_PORT
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
EOF
if ! fail2ban-client -t >/dev/null 2>&1; then
    echo "❌ Configuration fail2ban invalide — retrait du drop-in." >&2
    rm -f "$FAIL2BAN_DROPIN"
    exit 1
fi
systemctl enable fail2ban >/dev/null 2>&1 || true
systemctl restart fail2ban
sleep 1
if ! fail2ban-client status sshd >/dev/null 2>&1; then
    echo "❌ Jail fail2ban sshd non active après redémarrage." >&2
    exit 1
fi
echo "✅ fail2ban actif (jail sshd sur $SSH_PORT)."

# 7. Installation de Docker (Standard 2026)
if ! [ -x "$(command -v docker)" ]; then
    echo "🐳 Installation de Docker Engine..."
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL -m 60 https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
    chmod a+r /etc/apt/keyrings/docker.gpg
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" | tee /etc/apt/sources.list.d/docker.list > /dev/null
    apt-get update
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    usermod -aG docker "$USER_NAME"
fi

echo "✅ Sécurisation terminée !"
echo "⚠️  IMPORTANT : vérifiez votre accès sur le port $SSH_PORT avant de fermer cette session :"
echo "    ssh -p $SSH_PORT $USER_NAME@<votre-domaine>"
