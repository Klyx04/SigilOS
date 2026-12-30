#!/bin/bash
# Audit de durcissement VPS SigilOS — lecture seule, avec assertions et code de
# sortie non nul si un contrôle de sécurité échoue.
set -uo pipefail
export LC_ALL=C

FAILURES=0
WARNINGS=0

as_root() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command -v sudo >/dev/null 2>&1; then
        sudo "$@"
    else
        "$@"
    fi
}

pass() { echo "✅ $*"; }
fail() { echo "❌ $*"; FAILURES=$((FAILURES + 1)); }
warn() { echo "⚠️  $*"; WARNINGS=$((WARNINGS + 1)); }

echo "=== AUDIT VPS SIGILOS ==="
echo ""

# 1. SSH — configuration effective + drop-in + écoute sur 2222.
echo "1. SSH (sshd -T, drop-in, port)"
echo "───────────────────────────────"
SSHD_HARDENING_DROPIN="/etc/ssh/sshd_config.d/10-sigilos-hardening.conf"
if command -v sshd >/dev/null 2>&1; then
    if as_root sshd -t; then
        pass "sshd -t : syntaxe valide"
    else
        fail "sshd -t : configuration invalide"
    fi
    SSHD_EFFECTIVE="$(as_root sshd -T 2>/dev/null || true)"
    if [ -z "$SSHD_EFFECTIVE" ]; then
        fail "sshd -T : sortie illisible"
    else
        for expected in "port 2222" "passwordauthentication no" "permitrootlogin no" "pubkeyauthentication yes"; do
            if printf '%s\n' "$SSHD_EFFECTIVE" | grep -qix "$expected"; then
                pass "sshd -T : $expected"
            else
                fail "sshd -T : '$expected' attendu"
            fi
        done
    fi
else
    fail "sshd introuvable"
fi
if [ -f "$SSHD_HARDENING_DROPIN" ]; then
    DROPIN_CONTENT="$(as_root cat "$SSHD_HARDENING_DROPIN")"
    for directive in "Port 2222" "PasswordAuthentication no" "PermitRootLogin no" "PubkeyAuthentication yes"; do
        pattern="${directive// /[[:space:]]+}"
        if printf '%s\n' "$DROPIN_CONTENT" | grep -qiE "^[[:space:]]*${pattern}[[:space:]]*$"; then
            pass "drop-in SSH : $directive"
        else
            fail "drop-in SSH : '$directive' absent de $SSHD_HARDENING_DROPIN"
        fi
    done
else
    fail "drop-in SSH absent : $SSHD_HARDENING_DROPIN"
fi
if command -v ss >/dev/null 2>&1; then
    if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE '[:.]2222$'; then
        pass "sshd écoute sur le port 2222"
    else
        fail "aucune écoute sur le port 2222"
    fi
else
    warn "ss introuvable : écoute du port 2222 non vérifiée"
fi

# 2. Firewall UFW — actif, deny incoming, 2222/80/443 autorisés.
echo ""
echo "2. FIREWALL UFW"
echo "───────────────"
UFW_STATUS="$(as_root ufw status verbose 2>/dev/null || true)"
if printf '%s\n' "$UFW_STATUS" | grep -q '^Status: active'; then
    pass "UFW actif"
else
    fail "UFW inactif"
fi
if printf '%s\n' "$UFW_STATUS" | grep -qiE '^Default: deny \(incoming\)'; then
    pass "UFW : politique entrante deny"
else
    fail "UFW : politique entrante 'deny (incoming)' attendue"
fi
for port in "2222/tcp" "80/tcp" "443/tcp"; do
    if printf '%s\n' "$UFW_STATUS" | grep -qiE "^${port}[[:space:]]+ALLOW IN"; then
        pass "UFW : $port autorisé"
    else
        fail "UFW : règle ALLOW IN manquante pour $port"
    fi
done

# 3. fail2ban — service actif + jail sshd sur 2222.
echo ""
echo "3. FAIL2BAN"
echo "───────────"
if systemctl is-active --quiet fail2ban 2>/dev/null; then
    pass "service fail2ban actif"
else
    fail "service fail2ban inactif"
fi
if as_root fail2ban-client status sshd >/dev/null 2>&1; then
    pass "jail fail2ban sshd active"
else
    fail "jail fail2ban sshd absente ou inactive"
fi
FAIL2BAN_DROPIN="/etc/fail2ban/jail.d/sigilos-sshd.local"
if [ -f "$FAIL2BAN_DROPIN" ] && grep -qiE '^[[:space:]]*port[[:space:]]*=[[:space:]]*2222' "$FAIL2BAN_DROPIN"; then
    pass "jail sshd configurée sur le port 2222"
else
    fail "port 2222 absent de la jail sshd ($FAIL2BAN_DROPIN)"
fi

# 4. Ports Docker — Postgres jamais exposé publiquement, db-beta en loopback.
echo ""
echo "4. PORTS DOCKER"
echo "───────────────"
DOCKER_PS="$(as_root docker ps --format '{{.Names}}|{{.Ports}}' 2>/dev/null || true)"
if [ -z "$DOCKER_PS" ]; then
    warn "aucun conteneur Docker visible (ou docker inaccessible)"
else
    printf '%s\n' "$DOCKER_PS" | sed 's/^/   /'
fi
if command -v ss >/dev/null 2>&1; then
    if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE '^(0\.0\.0\.0|\*|\[::\]|\+):5432$'; then
        fail "PostgreSQL écoute publiquement sur 5432"
    else
        pass "aucune écoute publique sur 5432"
    fi
fi
if printf '%s\n' "$DOCKER_PS" | grep -qE '(0\.0\.0\.0|\[::\]|:::):5432'; then
    fail "un conteneur publie 5432 sur toutes les interfaces"
else
    pass "aucun conteneur ne publie 5432 sur toutes les interfaces"
fi
if printf '%s\n' "$DOCKER_PS" | grep -qE '^sigilos-db-beta[|].*5432'; then
    if printf '%s\n' "$DOCKER_PS" | grep -qE '^sigilos-db-beta[|].*127\.0\.0\.1:5432->5432'; then
        pass "db-beta publiée uniquement en boucle locale (127.0.0.1:5432)"
    else
        fail "db-beta publiée hors boucle locale"
    fi
fi

# 5. MPTCP / tcp_migrate_req — CVE-2026-98432 (voie d'exploitation fermée).
echo ""
echo "5. MPTCP / TCP_MIGRATE_REQ"
echo "──────────────────────────"
MPTCP_ENABLED="$(sysctl -n net.mptcp.enabled 2>/dev/null || echo missing)"
if [ "$MPTCP_ENABLED" = "0" ]; then
    pass "net.mptcp.enabled = 0"
else
    fail "net.mptcp.enabled = ${MPTCP_ENABLED} (attendu 0)"
fi
TCP_MIGRATE_REQ="$(sysctl -n net.ipv4.tcp_migrate_req 2>/dev/null || echo missing)"
if [ "$TCP_MIGRATE_REQ" = "0" ]; then
    pass "net.ipv4.tcp_migrate_req = 0"
else
    fail "net.ipv4.tcp_migrate_req = ${TCP_MIGRATE_REQ} (attendu 0)"
fi
SYSCTL_CONF="/etc/sysctl.d/99-sigilos-security.conf"
if [ -f "$SYSCTL_CONF" ] \
    && grep -qE '^[[:space:]]*net\.mptcp\.enabled[[:space:]]*=[[:space:]]*0' "$SYSCTL_CONF" \
    && grep -qE '^[[:space:]]*net\.ipv4\.tcp_migrate_req[[:space:]]*=[[:space:]]*0' "$SYSCTL_CONF"; then
    pass "sysctl persistant ($SYSCTL_CONF)"
else
    fail "sysctl persistant incomplet dans $SYSCTL_CONF"
fi
if command -v ss >/dev/null 2>&1; then
    MPTCP_SOCKETS="$(ss -M -H 2>/dev/null | wc -l | tr -d ' ')"
    if [ "${MPTCP_SOCKETS:-0}" -eq 0 ]; then
        pass "aucun socket MPTCP ouvert"
    else
        fail "$MPTCP_SOCKETS socket(s) MPTCP ouvert(s)"
    fi
fi

# 6. Mises à jour automatiques de sécurité.
echo ""
echo "6. MAJ AUTO (unattended-upgrades)"
echo "─────────────────────────────────"
if dpkg -s unattended-upgrades >/dev/null 2>&1; then
    pass "unattended-upgrades installé"
else
    fail "unattended-upgrades non installé"
fi
AUTO_UPGRADES="/etc/apt/apt.conf.d/20auto-upgrades"
if [ -f "$AUTO_UPGRADES" ] \
    && grep -q 'APT::Periodic::Unattended-Upgrade "1";' "$AUTO_UPGRADES" \
    && grep -q 'APT::Periodic::Update-Package-Lists "1";' "$AUTO_UPGRADES"; then
    pass "périodicité APT activée ($AUTO_UPGRADES)"
else
    fail "$AUTO_UPGRADES absent ou incomplet"
fi
CUSTOM_CONF="/etc/apt/apt.conf.d/50unattended-upgrades-custom"
if [ -f "$CUSTOM_CONF" ] \
    && grep -q 'distro_codename}-security' "$CUSTOM_CONF" \
    && grep -q 'Automatic-Reboot "false";' "$CUSTOM_CONF" \
    && grep -q 'docker-ce' "$CUSTOM_CONF"; then
    pass "règles sécurité + blacklist Docker + reboot manuel ($CUSTOM_CONF)"
else
    fail "$CUSTOM_CONF absent ou incomplet"
fi
if systemctl is-active --quiet apt-daily.timer 2>/dev/null \
    && systemctl is-active --quiet apt-daily-upgrade.timer 2>/dev/null; then
    pass "timers apt-daily actifs"
else
    fail "timers apt-daily inactifs"
fi

# 7. Reboot requis — un correctif noyau n'est actif qu'après redémarrage.
echo ""
echo "7. REBOOT REQUIS"
echo "────────────────"
if [ -f /var/run/reboot-required ]; then
    fail "redémarrage requis : $(tr '\n' ' ' < /var/run/reboot-required 2>/dev/null)"
    if [ -f /var/run/reboot-required.pkgs ]; then
        echo "   Paquets : $(tr '\n' ' ' < /var/run/reboot-required.pkgs 2>/dev/null)"
    fi
else
    pass "aucun redémarrage requis"
fi

# 8. Informations (lecture seule, sans assertion).
echo ""
echo "8. CRON JOBS"
echo "────────────"
crontab -l 2>/dev/null || echo "(crontab vide ou illisible)"
echo ""
echo "9. ESPACE DISQUE"
echo "────────────────"
df -h | grep -E "Filesystem|/$" || true
echo ""
echo "10. DOCKER CONTAINERS"
echo "─────────────────────"
as_root docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Size}}" 2>/dev/null || true
echo ""
echo "11. DOCKER CLEANUP (Gain Potentiel)"
echo "──────────────────────────────────"
as_root docker system df 2>/dev/null || true
echo ""
if [ "$FAILURES" -gt 0 ]; then
    echo "=== ❌ AUDIT ÉCHOUÉ : $FAILURES contrôle(s) en échec ($WARNINGS avertissement(s)) ==="
    exit 1
fi
echo "=== ✅ AUDIT RÉUSSI : durcissement conforme ($WARNINGS avertissement(s)) ==="
exit 0
