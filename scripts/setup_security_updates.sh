#!/bin/bash
set -euo pipefail

# =============================================================================
# 🛡️ SigilOS - Setup Automated Security Updates
# =============================================================================
# Installe et configure 'unattended-upgrades' de façon non interactive et
# idempotente : origines -security uniquement, Docker blacklisté (pas de
# redémarrage surprise de la stack), Automatic-Reboot "false".

export DEBIAN_FRONTEND=noninteractive

run_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    else
        sudo "$@"
    fi
}

AUTO_UPGRADES="/etc/apt/apt.conf.d/20auto-upgrades"
CUSTOM_CONF="/etc/apt/apt.conf.d/50unattended-upgrades-custom"

echo "🛡️ Installation de unattended-upgrades..."
run_root apt-get update -qq
run_root apt-get install -y unattended-upgrades apt-listchanges

echo "⚙️ Configuration des mises à jour de sécurité..."
run_root tee "$AUTO_UPGRADES" >/dev/null <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::AutocleanInterval "7";
APT::Periodic::Unattended-Upgrade "1";
EOF

run_root tee "$CUSTOM_CONF" >/dev/null <<'EOF'
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}-security";
    "${distro_id}ESMApps:${distro_codename}-apps-security";
    "${distro_id}ESM:${distro_codename}-infra-security";
};

Unattended-Upgrade::Package-Blacklist {
    "docker-ce";
    "docker-ce-cli";
    "containerd.io";
};

Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF

# Vérification de la syntaxe APT + des directives critiques.
if ! run_root apt-config dump >/dev/null; then
    echo "❌ Configuration APT invalide après écriture des fichiers unattended-upgrades." >&2
    exit 1
fi
if ! grep -q 'APT::Periodic::Unattended-Upgrade "1";' "$AUTO_UPGRADES"; then
    echo "❌ $AUTO_UPGRADES ne contient pas APT::Periodic::Unattended-Upgrade \"1\"." >&2
    exit 1
fi
if ! grep -q 'APT::Periodic::Update-Package-Lists "1";' "$AUTO_UPGRADES"; then
    echo "❌ $AUTO_UPGRADES ne contient pas APT::Periodic::Update-Package-Lists \"1\"." >&2
    exit 1
fi
if ! grep -q 'distro_codename}-security' "$CUSTOM_CONF" \
    || ! grep -q 'Automatic-Reboot "false";' "$CUSTOM_CONF" \
    || ! grep -q 'docker-ce' "$CUSTOM_CONF"; then
    echo "❌ $CUSTOM_CONF incomplet (origines sécurité / blacklist Docker / reboot manuel)." >&2
    exit 1
fi

run_root systemctl enable unattended-upgrades.service >/dev/null 2>&1 || true
run_root systemctl enable --now apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1 || true

echo "✅ Automatic Security Updates enabled!"
echo "ℹ️ Logs are available in /var/log/unattended-upgrades/"
