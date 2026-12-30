#!/bin/bash

# maintenance.sh - Le concierge haute-performance de SigilOS (2026)
# Ce script nettoie les ressources inutilisées et alerte en cas de saturation.

# 1. Config & Context
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
export LC_ALL=C # sorties `free`/`df`/`docker` stables pour les analyses awk/grep

# 🛡️ SAFER ENV LOADING
load_env() {
    local env_file=$1
    if [ -f "$env_file" ]; then
        echo "[Config] Loading $env_file"
        set -a
        source "$env_file"
        set +a
    fi
}

# Environnement cible : argument optionnel `beta|prod` (explicite), sinon on déduit
# de GOD_NOTIFY_BASE/NEXT_PUBLIC_APP_URL (défaut beta = cas courant du cron).
TARGET_ARG="${1:-}"
if [ -n "$TARGET_ARG" ]; then
    case "$TARGET_ARG" in
        beta)
            ENV_FILE=".env.beta"
            FALLBACK_URL="https://beta.sigilos.fr"
            ;;
        prod)
            ENV_FILE=".env.prod"
            FALLBACK_URL="https://sigilos.fr"
            ;;
        *)
            echo "Usage: $0 [beta|prod]" >&2
            exit 2
            ;;
    esac
else
    TARGET_BASE="${GOD_NOTIFY_BASE:-${NEXT_PUBLIC_APP_URL:-}}"
    if [ -n "$TARGET_BASE" ] && [[ "$TARGET_BASE" == *"sigilos.fr"* ]] && [[ "$TARGET_BASE" != *"beta."* ]]; then
        ENV_FILE=".env.prod"
        FALLBACK_URL="https://sigilos.fr"
    else
        ENV_FILE=".env.beta"
        FALLBACK_URL="https://beta.sigilos.fr"
    fi
fi
if [ "$ENV_FILE" = ".env.prod" ]; then
    TARGET_SUFFIX="prod"
else
    TARGET_SUFFIX="beta"
fi

# 🔒 Verrou par environnement : beta et prod ne s'excluent pas mutuellement, mais
# deux exécutions d'un même environnement se marcheraient dessus (prune, janitor,
# rotation). Répertoire système sans monde-écriture ouvert en root ; fallback privé
# 700 si /run/lock et /var/lock ne sont pas accessibles. `-n` ne bloque jamais le cron.
LOCK_BASE=""
for candidate in /run/lock /var/lock; do
    if [ -d "$candidate" ] && [ -w "$candidate" ]; then
        LOCK_BASE="$candidate"
        break
    fi
done
if [ -z "$LOCK_BASE" ]; then
    LOCK_BASE="${XDG_RUNTIME_DIR:-$HOME/.local/state/sigilos}"
    mkdir -p "$LOCK_BASE"
    chmod 700 "$LOCK_BASE"
fi
LOCK_FILE="${MAINTENANCE_LOCK_FILE:-$LOCK_BASE/sigilos-maintenance-${TARGET_SUFFIX}.lock}"
if [ -L "$LOCK_FILE" ] || [ -d "$LOCK_FILE" ]; then
    echo "❌ Verrou invalide (lien symbolique ou répertoire) : $LOCK_FILE" >&2
    exit 1
fi
if [ ! -e "$LOCK_FILE" ]; then
    ( umask 022; set -C; : > "$LOCK_FILE" ) 2>/dev/null || true
fi
if [ -r "$LOCK_FILE" ]; then
    exec 9<"$LOCK_FILE" || { echo "❌ Impossible d'ouvrir le verrou $LOCK_FILE" >&2; exit 1; }
else
    exec 9>"$LOCK_FILE" || { echo "❌ Impossible d'ouvrir le verrou $LOCK_FILE" >&2; exit 1; }
fi
if ! flock -n 9; then
    echo "⏳ Maintenance ${TARGET_SUFFIX} déjà en cours (verrou $LOCK_FILE) — sortie sans modifier le VPS."
    exit 0
fi

load_env "$ROOT_DIR/$ENV_FILE"

# Nova API God Notify (Cloudflare proxy URL or internal if app is up)
# → priorité à GOD_NOTIFY_BASE (surcharge par env), sinon NEXT_PUBLIC_APP_URL, sinon FALLBACK_URL.
GOD_NOTIFY_BASE="${GOD_NOTIFY_BASE:-${NEXT_PUBLIC_APP_URL:-$FALLBACK_URL}}"
if [[ "$GOD_NOTIFY_BASE" == *"localhost"* ]]; then
    GOD_NOTIFY_BASE="$FALLBACK_URL"
fi
export GOD_NOTIFY_URL="$GOD_NOTIFY_BASE/api/god/notify"

# Fallback for discord webhook if not set globally
DISCORD_WEBHOOK_URL="${DISCORD_ADMIN_WEBHOOK:-}"

send_alert() {
    local message=$1
    if [ -z "$DISCORD_WEBHOOK_URL" ]; then
        # ⚠️ Mesure du 04/11/2026 : `DISCORD_ADMIN_WEBHOOK` était présent dans `.env` et
        # `.env.prod` mais **absent de `.env.beta`** — or le cron charge `.env.beta` par défaut
        # (`TARGET_BASE` vide en cron). Résultat : les 5 alertes infra (disque, Redis >60 %,
        # Redis sans plafond, maintenance échouée, reboot-required) étaient **silencieuses**.
        # On ne peut pas deviner que le canal manque : on le dit dans le log.
        echo "⚠️  DISCORD_ADMIN_WEBHOOK absent de $ENV_FILE : alerte NON envoyée → $message"
        return
    fi
    curl -sS -m 10 -X POST -H "Content-Type: application/json" -d "{\"content\": \"🚨 **[SigilOS Infra]** $message\"}" "$DISCORD_WEBHOOK_URL" >/dev/null || true
}

send_god_notif() {
    local title=$1
    local message=$2
    local type=$3
    local success=$4
    local metadata=$5

    echo "[$(date)] 📣 Sending God Notification: $title..."

    if [ -z "$CRON_SECRET" ]; then
        echo "⚠️  CRON_SECRET is missing. Notification skipped."
        return
    fi

    local response=$(curl -s -m 15 -o /dev/null -w "%{http_code}" -X POST "$GOD_NOTIFY_URL" \
        -H "Authorization: Bearer $CRON_SECRET" \
        -H "Content-Type: application/json" \
        -d "{
            \"title\": \"$title\",
            \"message\": \"$message\",
            \"type\": \"$type\",
            \"success\": $success,
            \"metadata\": $metadata
        }")

    if [ "$response" -eq 200 ]; then
        echo "✅ Notification sent!"
    else
        echo "❌ Notification failed (HTTP $response). Check your .env CRON_SECRET and GOD_NOTIFY_URL ($GOD_NOTIFY_URL)."
    fi
}

echo "--------------------------------------------------"
echo "📅 Date : $(date '+%Y-%m-%d %H:%M:%S')"
echo "🧹 Purification du VPS en cours..."

# 1. Nettoyage Docker (Stockage SSD Long Terme)
echo "📦 Nettoyage Docker..."

# ⚠️ `docker image prune -a` supprimerait TOUTES les images non utilisées par un
# conteneur (dont `sigilos-caddy:rollback`, `sigilos-ops:latest`, les tags locaux).
# On ne nettoie donc à l'aveugle que les images "dangling" (sans aucun tag).
docker image prune --force

# Rotation des images GHCR taguées par SHA : la CI publie 4 images par déploiement
# (app/worker/ws/discord-bot) avec le tag court du commit ; deploy-cd.sh les
# télécharge et ne les supprime jamais. On garde les IMAGE_KEEP dernières versions
# par dépôt (rollback rapide local) ; les plus anciennes restent sur GHCR et se
# re-téléchargent avec `./scripts/deploy-cd.sh <env> <sha7>`.
# Garde-fous : on ne cible QUE `ghcr.io/<owner>/sigilos-{app,worker,ws,discord-bot}-{beta,prod}:<sha7>`
# (jamais `latest`, jamais les tags locaux `sigilos-*`), et `docker rmi` SANS `-f`
# refuse de supprimer une image utilisée par un conteneur.
IMAGE_KEEP="${IMAGE_KEEP:-3}"
for repo in $(docker image ls --format '{{.Repository}}' \
    | grep -E '^ghcr\.io/[a-z0-9_-]+/sigilos-(app|worker|ws|discord-bot)-(beta|prod)$' \
    | sort -u); do
    docker image ls "$repo" --format '{{.Tag}}|{{.CreatedAt}}' \
        | grep -E '^[0-9a-f]{7}\|' \
        | sort -t'|' -k2 -r \
        | tail -n +$((IMAGE_KEEP + 1)) \
        | cut -d'|' -f1 \
        | while IFS= read -r tag; do
            if docker rmi "${repo}:${tag}" >/dev/null 2>&1; then
                echo "🧹 Image retirée : ${repo}:${tag}"
            else
                echo "⚠️  Image conservée (utilisée par un conteneur ?) : ${repo}:${tag}"
            fi
        done
done

# Cache de build : 100 % récupérable, ne touche ni aux images ni aux conteneurs.
docker builder prune -a --force

# ⛔ Aucun prune de volumes ici : après un incident, un volume non monté
# (db-prod/db-beta, uploads, redis, caddy) serait détruit définitivement.
# Un volume orphelin se vérifie à la main : `docker volume ls -f dangling=true`.

# 2. Nettoyage Système (APT & Logs)
echo "📟 Nettoyage Système..."
# ⚠️ En cron, `sudo` ne peut PAS demander de mot de passe (pas de TTY) → on passe `-n` pour ne JAMAIS bloquer.
# Requiert un droit sudo NOPASSWD pour sigiladmin (visudo). Sinon on saute (non critique) au lieu de pendre.
if sudo -n apt-get update -q 2>/dev/null; then
    sudo -n apt-get autoremove -y 2>/dev/null || true
    sudo -n apt-get autoclean 2>/dev/null || true
else
    echo "⚠️  sudo non interactif indisponible (NOPASSWD requis). Étapes APT sautées."
fi
# Vacuum journald **hors** de la condition apt : un dépôt APT en échec ne doit pas
# laisser grossir le journal système sans limite.
sudo -n journalctl --vacuum-time=7d 2>/dev/null || true

# 3. Rotation des Logs Locaux (SigilOS)
echo "📜 Rotation des logs locaux..."
LOG_DIR="$(dirname "$0")/../logs"
# Troncature sur place (copytruncate) : le cron qui écrit encore dans le fichier
# continue d'écrire dans le même inode au lieu de remplir le `.old` orphelin.
for logfile in "$LOG_DIR"/*.log; do
    [ -f "$logfile" ] || continue
    size_bytes=$(stat -c%s "$logfile" 2>/dev/null || echo 0)
    if [ "$size_bytes" -gt 10485760 ]; then
        cp "$logfile" "${logfile}.old" 2>/dev/null || true
        truncate -s 0 "$logfile" 2>/dev/null || true
    fi
done
find "$LOG_DIR" -name "*.old" -mtime +7 -delete

# Rotation simple pour backup.log (Garder les 2000 dernières lignes)
if [ -f "$LOG_DIR/backup.log" ]; then
    tail -n 2000 "$LOG_DIR/backup.log" > "$LOG_DIR/backup.log.tmp" && mv "$LOG_DIR/backup.log.tmp" "$LOG_DIR/backup.log"
fi

# 4. Vérification de l'espace disque
# Seuil à 80 % (au lieu de 85 %) : à 82 % on avait déjà 59 Go d'images accumulées ;
# mieux vaut être prévenu avant que la marge ne devienne critique.
DISK_ALERT_PCT="${DISK_ALERT_PCT:-80}"
DISK_USAGE=$(df / | tail -1 | awk '{print $5}' | sed 's/%//')
if [ "$DISK_USAGE" -gt "$DISK_ALERT_PCT" ]; then
    echo "⚠️ Alerte : Disque saturé à $DISK_USAGE% (seuil $DISK_ALERT_PCT%)"
    send_alert "Attention ! L'espace disque du VPS est saturé à **$DISK_USAGE%** (seuil d'alerte : ${DISK_ALERT_PCT}%). Un nettoyage manuel ou un agrandissement du disque est recommandé."
fi

# 4a. Santé de l'hôte : RAM, swap, load, OOM récent et conteneurs dégradés.
# Alertes légères (un message Discord par anomalie, seuils surchargeables par env).
RAM_ALERT_PCT="${RAM_ALERT_PCT:-90}"
SWAP_ALERT_PCT="${SWAP_ALERT_PCT:-80}"
LOAD_ALERT_FACTOR="${LOAD_ALERT_FACTOR:-2}"

RAM_USED_PCT="$(free | awk '/^Mem:/ { if ($2 > 0) printf "%d", $3 * 100 / $2 }')"
if [ -n "$RAM_USED_PCT" ] && [ "$RAM_USED_PCT" -ge "$RAM_ALERT_PCT" ]; then
    echo "⚠️  RAM à $RAM_USED_PCT% (seuil $RAM_ALERT_PCT%)"
    send_alert "RAM élevée sur le VPS : **${RAM_USED_PCT}%** utilisés (seuil ${RAM_ALERT_PCT}%)."
fi

SWAP_TOTAL_MB="$(free -m | awk '/^Swap:/ { print $2 }')"
SWAP_USED_MB="$(free -m | awk '/^Swap:/ { print $3 }')"
if [ "${SWAP_TOTAL_MB:-0}" -gt 0 ]; then
    SWAP_USED_PCT=$(( SWAP_USED_MB * 100 / SWAP_TOTAL_MB ))
    if [ "$SWAP_USED_PCT" -ge "$SWAP_ALERT_PCT" ]; then
        echo "⚠️  Swap à $SWAP_USED_PCT% (seuil $SWAP_ALERT_PCT%)"
        send_alert "Swap élevé sur le VPS : **${SWAP_USED_PCT}%** (${SWAP_USED_MB} Mo / ${SWAP_TOTAL_MB} Mo)."
    fi
fi

LOAD1="$(awk '{print $1}' /proc/loadavg 2>/dev/null || echo 0)"
NPROC="$(nproc 2>/dev/null || echo 1)"
LOAD_HIGH="$(awk -v l="$LOAD1" -v n="$NPROC" -v f="$LOAD_ALERT_FACTOR" 'BEGIN { print (l > n * f) ? 1 : 0 }')"
if [ "$LOAD_HIGH" = "1" ]; then
    echo "⚠️  Load average élevée : $LOAD1 (seuil $NPROC × $LOAD_ALERT_FACTOR)"
    send_alert "Load average élevée sur le VPS : **$LOAD1** pour $NPROC CPU (seuil ${LOAD_ALERT_FACTOR}×)."
fi

OOM_COUNT="$(sudo -n journalctl -k --since '24 hours ago' --no-pager 2>/dev/null | grep -ciE 'Out of memory|oom-kill|Killed process' || true)"
if [ "${OOM_COUNT:-0}" -gt 0 ]; then
    echo "⚠️  OOM détecté $OOM_COUNT fois dans le noyau (24 h)"
    send_alert "$OOM_COUNT événement(s) **OOM** détecté(s) dans le noyau sur les dernières 24 h (\`journalctl -k\`)."
fi

BAD_CONTAINERS="$(docker ps --format '{{.Names}}\t{{.Status}}' 2>/dev/null | grep -Ei 'unhealthy|restarting' || true)"
if [ -n "$BAD_CONTAINERS" ]; then
    echo "⚠️  Conteneur(s) unhealthy/restarting :"
    printf '%s\n' "$BAD_CONTAINERS"
    BAD_SUMMARY="$(printf '%s' "$BAD_CONTAINERS" | tr '\n' ';' | sed 's/; */; /g; s/; $//')"
    send_alert "Conteneur(s) **unhealthy/restarting** : $BAD_SUMMARY"
fi

# 4e. Fraîcheur de la sauvegarde locale (backup_db.sh → backups/db/sigilos_*.sql.gz.gpg).
BACKUP_MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-36}"
BACKUP_DIR="$ROOT_DIR/backups/db"
if [ -d "$BACKUP_DIR" ]; then
    LATEST_BACKUP="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'sigilos_*.sql.gz.gpg' -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 1 | cut -d' ' -f2- || true)"
    if [ -z "$LATEST_BACKUP" ]; then
        echo "⚠️  Aucune sauvegarde locale dans $BACKUP_DIR"
        send_alert "Aucune sauvegarde locale trouvée dans \`backups/db\` — vérifier le cron \`backup_db.sh\`."
    else
        BACKUP_AGE_H=$(( ( $(date +%s) - $(stat -c %Y "$LATEST_BACKUP") ) / 3600 ))
        if [ "$BACKUP_AGE_H" -gt "$BACKUP_MAX_AGE_HOURS" ]; then
            echo "⚠️  Dernière sauvegarde : il y a ${BACKUP_AGE_H} h (seuil ${BACKUP_MAX_AGE_HOURS} h)"
            send_alert "Dernière sauvegarde locale vieille de **${BACKUP_AGE_H} h** (seuil ${BACKUP_MAX_AGE_HOURS} h) : \`$(basename "$LATEST_BACKUP")\`."
        fi
    fi
fi

# 4b. Contrôle de la mémoire Redis — le seul conteneur plafonné depuis le 15/10/2026.
# Pourquoi : avant le plafond (`--maxmemory 512mb`, `docker-compose.prod.yml`), Redis pouvait
# grossir jusqu'à tuer l'hôte. **Politique `noeviction`** : au-delà de 100 % du plafond, Redis
# **refuse les écritures** — donc les files BullMQ s'arrêtent. On veut le savoir à 60 %, pas le
# découvrir en production.
# ⚠️ Le mot de passe est injecté au **parse du compose** : il n'est pas dans l'environnement du
# conteneur, on le relit dans sa ligne de commande — **jamais affiché** (transmis par REDISCLI_AUTH).
REDIS_CONTAINER="sigilos-redis-beta"
if [ "$ENV_FILE" = ".env.prod" ]; then
    REDIS_CONTAINER="sigilos-redis"
fi
if docker ps --format '{{.Names}}' | grep -qx "$REDIS_CONTAINER"; then
    REDIS_PASS="$(docker inspect "$REDIS_CONTAINER" --format '{{range .Config.Cmd}}{{.}} {{end}}' 2>/dev/null | sed -n 's/.*--requirepass \([^ ]*\).*/\1/p')"
    if [ -n "$REDIS_PASS" ]; then
        REDIS_INFO="$(docker exec -e REDISCLI_AUTH="$REDIS_PASS" "$REDIS_CONTAINER" redis-cli INFO memory 2>/dev/null || true)"
        REDIS_USED=$(printf '%s\n' "$REDIS_INFO" | awk -F: '/^used_memory:/{print $2+0}')
        REDIS_MAX=$(printf '%s\n' "$REDIS_INFO" | awk -F: '/^maxmemory:/{print $2+0}')
        if [ -n "$REDIS_USED" ] && [ -n "$REDIS_MAX" ] && [ "$REDIS_MAX" -gt 0 ]; then
            REDIS_PCT=$(( REDIS_USED * 100 / REDIS_MAX ))
            echo "🧠 Redis ($REDIS_CONTAINER) : $((REDIS_USED / 1048576)) Mo / $((REDIS_MAX / 1048576)) Mo (${REDIS_PCT}%)"
            if [ "$REDIS_PCT" -gt 60 ]; then
                send_alert "Redis ($REDIS_CONTAINER) est à **${REDIS_PCT}%** de son plafond mémoire ($((REDIS_USED / 1048576)) Mo sur $((REDIS_MAX / 1048576)) Mo). Politique \`noeviction\` : à 100 %, les écritures sont **refusées** et les files BullMQ s'arrêtent — vérifier la taille des files (jobs en attente) avant qu'elles ne grossissent."
            fi
        elif [ "$REDIS_MAX" = "0" ]; then
            send_alert "Redis ($REDIS_CONTAINER) n'a **aucun plafond mémoire** (\`maxmemory 0\`). Le correctif attendu est dans \`docker-compose.prod.yml\` : \`--maxmemory 512mb --maxmemory-policy noeviction --appendonly yes\`."
        fi
    else
        echo "⚠️  Redis ($REDIS_CONTAINER) : mot de passe illisible, contrôle mémoire sauté."
    fi
fi

# 4c. Redémarrage requis — `unattended-upgrades` installe les noyaux `-security` mais ne
# redémarre JAMAIS (`Automatic-Reboot "false"`, scripts/setup_security_updates.sh). Sans cette
# alerte, une CVE noyau est « corrigée » sur le disque et reste **active en mémoire** jusqu'au
# prochain reboot, parfois des mois (mesure du 04/11/2026 : CVE-2026-98432, 9.8, le noyau
# corrigé n'était pas encore publié — mais le jour où il l'est, il faut le savoir).
if [ -f /var/run/reboot-required ]; then
    REBOOT_PKGS="$(tr '\n' ' ' < /var/run/reboot-required.pkgs 2>/dev/null || true)"
    echo "🔁 Redémarrage requis : $(cat /var/run/reboot-required)"
    send_alert "**Redémarrage requis** : un noyau ou une bibliothèque critique a été mis à jour, mais la machine tourne encore sur l'ancienne version en mémoire. Paquets : ${REBOOT_PKGS:-inconnus}. Planifier un reboot (prod + bêta ~1-2 min) puis **prouver** avec \`uname -r\`."
fi

# 5. Nettoyage de la base de données (Janitor)
JANITOR_OK=1  # 0 = succès, 1 = échec (défaut échec)
echo "🧹 Janitor de la base de données (GDPR + Logs)..."

# Détection du conteneur app de l'ENVIRONNEMENT CIBLÉ (sigilos-prod / sigilos-beta)
# → évite de viser le mauvais env quand prod ET beta tournent en parallèle (fin du head -n 1 ambigu).
CONTAINER_NAME=$(docker ps --format '{{.Names}}' | grep -x "sigilos-${TARGET_SUFFIX}" | head -n 1)

if [ -z "$CONTAINER_NAME" ]; then
    echo "❌ Erreur : Impossible de trouver un conteneur SigilOS app actif."
    send_alert "Maintenance échouée : Conteneur app introuvable."
else
    echo "🚀 Exécution du Janitor dans : $CONTAINER_NAME"
    # ⚠️ Le .ts requiert @prisma/adapter-pg (+ pg), ABSENTS de l'image standalone → `tsx` échoue.
    # On exécute donc le .js (bundleé, n'utilise que @prisma/client) en priorité = voie fiable en cron.
    docker exec "$CONTAINER_NAME" node scripts/database-janitor.js --execute 2>&1 | tee -a "$LOG_DIR/janitor.log"
    JANITOR_EXIT=${PIPESTATUS[0]}
    if [ "$JANITOR_EXIT" -ne 0 ]; then
        echo "⚠️  node .js a échoué, tentative via tsx (si @prisma/adapter-pg est présent)..."
        docker exec "$CONTAINER_NAME" npx tsx scripts/database-janitor.ts --execute 2>&1 | tee -a "$LOG_DIR/janitor.log"
        JANITOR_EXIT=${PIPESTATUS[0]}
    fi
    JANITOR_OK=$([ "$JANITOR_EXIT" -eq 0 ] && echo 0 || echo 1)
fi

# 6. Sync des départs Discord (Filet de sécurité bot Gateway)
# Rattrape les départs/kicks/bans manqués par le bot Discord
# si celui-ci était down ou redémarrait au moment de l'event.
# ──────────────────────────────────────────────────────────────
# Pour une détection plus rapide (recommandé : toutes les 30 min),
# ajouter cette ligne dans le crontab du VPS (crontab -e) :
#   */30 * * * * curl -s -m 30 -H "x-cron-secret: $CRON_SECRET" "${APP_URL}/api/cron/sync-members" > /dev/null 2>&1
# ──────────────────────────────────────────────────────────────
echo "🔄 Sync des départs Discord..."
APP_URL="${NEXT_PUBLIC_APP_URL:-$FALLBACK_URL}"
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    SYNC_RESPONSE=$(curl -s -m 30 -o /tmp/sync-members-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/sync-members")
    if [ "$SYNC_RESPONSE" -eq 200 ]; then
        ARCHIVED=$(cat /tmp/sync-members-response.json | grep -o '"totalArchived":[0-9]*' | grep -o '[0-9]*' || echo "?")
        echo "✅ Sync membres terminé — $ARCHIVED profil(s) archivé(s)"
    else
        echo "⚠️  Sync membres : HTTP $SYNC_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Sync membres ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6b. Rappel automatique des prêts non clos (chantier #71)
# Envoyé avec la maintenance quotidienne → aucun créneau dédié à ajouter.
# (Idempotent via lastReminderAt : max 1 rappel / 24h par prêt.)
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    REMINDER_RESPONSE=$(curl -s -m 30 -o /tmp/loan-reminders-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/loan-reminders")
    if [ "$REMINDER_RESPONSE" -eq 200 ]; then
        REMINDED=$(cat /tmp/loan-reminders-response.json | grep -o '"reminded":[0-9]*' | grep -o '[0-9]*' || echo "?")
        echo "✅ Rappels prêts envoyés — $REMINDED prêt(s) relancé(s)"
    else
        echo "⚠️  Rappels prêts : HTTP $REMINDER_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Rappels prêts ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6c. Relance & Purge des posts inactifs DJ / Quêtes / Songes (chantier #107)
# Règle 7 > 15 > 20 > Fini (3 rappels progressifs puis clôture + suppression Discord)
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    INACTIVE_RESPONSE=$(curl -s -m 30 -o /tmp/inactive-posts-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/cleanup-inactive-posts")
    if [ "$INACTIVE_RESPONSE" -eq 200 ]; then
        echo "✅ Posts inactifs traités avec succès (J+7, J+15, J+20, Purge J+21)"
    else
        echo "⚠️  Posts inactifs : HTTP $INACTIVE_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Posts inactifs ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6d. Purge réelle des guildes supprimées arrivées à échéance (J+30, chantier guildes-cycle-de-vie)
# Ne concerne que les guildes DÉSACTIVÉES (deletedAt non nul) dont scheduledDeletion est atteinte.
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    GUILD_PURGE_RESPONSE=$(curl -s -m 120 -o /tmp/guild-purge-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/guild-purge")
    if [ "$GUILD_PURGE_RESPONSE" -eq 200 ]; then
        echo "✅ Purge des guildes échues terminée"
    else
        echo "⚠️  Purge des guildes : HTTP $GUILD_PURGE_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Purge des guildes ignorée : CRON_SECRET ou APP_URL manquant"
fi


# 6c2. Purge auto des demandes de service inactives (sans réponse du passeur)
# Règle : rappels au demandeur J+7 (sera supprimée dans 14 j) et J+14 (dans 7 j), clôture CANCELLED à J+21
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    SVC_INACTIVE_RESPONSE=$(curl -s -m 30 -o /tmp/svc-inactive-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/cleanup-inactive-service-requests")
    if [ "$SVC_INACTIVE_RESPONSE" -eq 200 ]; then
        echo "✅ Demandes de service inactives traitées (J+7, J+14, Purge J+21)"
    else
        echo "⚠️  Demandes de service inactives : HTTP $SVC_INACTIVE_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Demandes de service inactives ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6d. Clôture auto des sondages expirés / « sans date » de plus de 30 jours
# (cron close-old-polls — plafond durée sondage : 30 jours max)
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    POLLS_RESPONSE=$(curl -s -m 30 -o /tmp/polls-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/close-old-polls")
    if [ "$POLLS_RESPONSE" -eq 200 ]; then
        echo "✅ Sondages expirés clôturés automatiquement"
    else
        echo "⚠️  Sondages : HTTP $POLLS_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Sondages ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6d2. Sondages PROGRAMMÉS (module staff) — filet de rattrapage quotidien.
# La voie normale est une ligne de crontab dédiée **chaque minute** (à poser une
# fois sur le VPS, voir docs/MAINTENANCE.md § Crontab) :
#   * * * * * curl -s -m 30 -H "x-cron-secret: $CRON_SECRET" "$APP_URL/api/cron/publish-scheduled-polls" >> "$LOG_DIR/publish-scheduled-polls.log" 2>&1
# Cet appel-ci ne sert qu'à rattraper des créneaux si la ligne minute a été
# oubliée : la publication est idempotente (revendication atomique en base),
# donc un double déclenchement ne publie jamais deux fois le même sondage.
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    SCHEDULED_POLLS_RESPONSE=$(curl -s -m 30 -o /tmp/scheduled-polls-response.json -w "%{http_code}" \
        -H "x-cron-secret: $CRON_SECRET" \
        "$APP_URL/api/cron/publish-scheduled-polls")
    if [ "$SCHEDULED_POLLS_RESPONSE" -eq 200 ]; then
        echo "✅ Sondages programmés : créneaux échus traités"
    else
        echo "⚠️  Sondages programmés : HTTP $SCHEDULED_POLLS_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Sondages programmés ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 6e. Siphon des visuels de monstres (nouveaux donjons / Titans / monstres)
# Remplit le cache d'apparence `<gfx>.sprite.webp` : sans lui, un boss 3.8 sans
# entrée Archimonstre reste sans image (proxy strict, réseau coupé).
if [ -n "$CRON_SECRET" ] && [ -n "$APP_URL" ]; then
    ASSETS_OK=1
    for ASSETS_PASS in 1 2 3 4 5; do
        ASSETS_RESPONSE=$(curl -s -m 315 -o /tmp/siphon-monster-assets-response.json -w "%{http_code}" \
            -H "x-cron-secret: $CRON_SECRET" \
            "$APP_URL/api/cron/siphon-monster-assets?apply=1&limit=100")
        if [ "$ASSETS_RESPONSE" -ne 200 ]; then
            ASSETS_OK=0
            break
        fi
        # La réponse contient DEUX clés `remaining` (racine + `icons.remaining`) : on ne
        # s'arrête que si TOUTES valent 0 (un simple grep '"remaining":0' s'arrêtait dès que
        # les icônes étaient finies, même avec un backlog de monstres restant).
        if grep -q '"remaining":' /tmp/siphon-monster-assets-response.json 2>/dev/null \
            && ! grep -o '"remaining":[0-9]*' /tmp/siphon-monster-assets-response.json | grep -qv ':0'; then
            break
        fi
    done
    rm -f /tmp/siphon-monster-assets-response.json
    if [ "$ASSETS_OK" -eq 1 ]; then
        echo "✅ Visuels de monstres synchronisés (nouveaux contenus)"
    else
        echo "⚠️  Visuels de monstres : HTTP $ASSETS_RESPONSE (non bloquant)"
    fi
else
    echo "⚠️  Visuels de monstres ignoré : CRON_SECRET ou APP_URL manquant"
fi

# 7. Nettoyage cache proxy-image (images externes / Imgur / DofusDB)
# Supprime les fichiers de plus de 90 jours (TTL identique à la logique Node)
echo "🖼️  Nettoyage cache proxy-image..."
PROXY_CACHE_DIR="$ROOT_DIR/public/uploads/proxy-cache"
if [ -d "$PROXY_CACHE_DIR" ]; then
    BEFORE_SIZE=$(du -sh "$PROXY_CACHE_DIR" 2>/dev/null | cut -f1 || echo "?")
    find "$PROXY_CACHE_DIR" -type f -mtime +90 -delete 2>/dev/null || true
    AFTER_SIZE=$(du -sh "$PROXY_CACHE_DIR" 2>/dev/null | cut -f1 || echo "?")
    echo "✅ Cache proxy-image purgé : $BEFORE_SIZE → $AFTER_SIZE"
else
    echo "ℹ️  Cache proxy-image absent (pas encore créé)"
fi

# 8. Audit Final
echo "🩺 Lancement de l'audit de santé..."
bash "$(dirname "$0")/audit.sh"

echo "✨ VPS purifié et monitoré ! Espace libre : $(df -h / | tail -1 | awk '{print $4}')"
FREE_SPACE=$(df -h / | tail -1 | awk '{print $4}')
# Statut final basé sur le Janitor (JANITOR_OK=0 → succès) : échec → ligne rouge + ping Discord.
if [ "$JANITOR_OK" -eq 0 ]; then
    send_god_notif "[VPS] Maintenance Réussie" "Le script de purification a terminé son cycle quotidien." "VPS_MAINTENANCE" "true" "{ \"disk_usage\": \"$DISK_USAGE%\", \"free_space\": \"$FREE_SPACE\", \"janitor_ok\": true }"
else
    send_god_notif "[VPS] Maintenance ÉCHOUÉE (Janitor)" "Le Janitor BDD a échoué — voir $LOG_DIR/janitor.log." "VPS_MAINTENANCE" "false" "{ \"disk_usage\": \"$DISK_USAGE%\", \"free_space\": \"$FREE_SPACE\", \"janitor_ok\": false }"
fi
