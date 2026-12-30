#!/bin/bash

# =============================================================================
# 🧪 SigilOS — Répétition de restauration (banc d'essai jetable)
# =============================================================================
# Rejoue le dernier dump R2 dans un PostgreSQL **éphémère** : ni la bêta ni la
# prod ne sont touchées. C'est la preuve du rang 4 de `docs/ROADMAP.md` —
# « la sauvegarde se restaure vraiment, et voici les volumes récupérés ».
#
# Usage :
#   bash scripts/restore-drill.sh [beta|prod]
#
# Variables optionnelles :
#   DRILL_PORT=55432   port local du conteneur jetable (127.0.0.1 uniquement)
#   DRILL_KEEP=1       conserve le conteneur à la fin (inspection manuelle)
#   RESTORE_DRILL_MAX_AGE_HOURS=36  refuse un dernier dump R2 plus vieux que N h
#   RESTORE_DRILL_MAX_GAP_PCT=20    écart maximal toléré vs source vivante (%)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
DRILL_START_TS=$(date +%s)

TARGET_ENV="${1:-beta}"
if [ "$TARGET_ENV" != "beta" ] && [ "$TARGET_ENV" != "prod" ]; then
    echo "❌ Usage: bash scripts/restore-drill.sh [beta|prod]"
    exit 1
fi

BACKUP_DIR="$ROOT_DIR/backups/db"
DRILL_CONTAINER="sigilos-restore-drill"
DRILL_PORT="${DRILL_PORT:-55432}"
# Même majeure que la base de production (docker-compose.prod.yml).
DRILL_IMAGE="postgres:15-alpine"

load_env() {
    local env_file=$1
    if [ -f "$env_file" ]; then
        echo "[Config] Loading $env_file"
        set -a
        # shellcheck disable=SC1090
        source "$env_file"
        set +a
    fi
}

if [ "$TARGET_ENV" == "prod" ]; then
    load_env "$ROOT_DIR/.env.prod"
    DB_CONTAINER="sigilos-db-prod"
else
    load_env "$ROOT_DIR/.env.beta"
    DB_CONTAINER="sigilos-db-beta"
fi
DB_CONTAINER="${BACKUP_DB_CONTAINER:-$DB_CONTAINER}"
SRC_USER="${POSTGRES_USER:-}"
SRC_DB="${POSTGRES_DB:-sigilos}"

# Fail-closed : sans ces valeurs, aucun téléchargement ni déchiffrement possible.
: "${R2_ACCESS_KEY_ID:?R2_ACCESS_KEY_ID manquant dans l'env}"
: "${R2_SECRET_ACCESS_KEY:?R2_SECRET_ACCESS_KEY manquant dans l'env}"
: "${R2_ENDPOINT_URL:?R2_ENDPOINT_URL manquant dans l'env}"
: "${R2_BUCKET_NAME:?R2_BUCKET_NAME manquant dans l'env}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY manquante : le dump est illisible sans elle}"

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="auto"
export AWS_ENDPOINT_URL="$R2_ENDPOINT_URL"

# Notification God — type **SYSTEM** et non `BACKUP` : la route `/api/god/notify`
# n'enregistre la télémétrie `backup_db` que pour le type `BACKUP`, et une
# répétition ne doit jamais écraser l'état de la vraie sauvegarde.
GOD_NOTIFY_BASE="${GOD_NOTIFY_BASE:-${NEXT_PUBLIC_APP_URL:-}}"
if [ -z "$GOD_NOTIFY_BASE" ]; then
    if [ "$TARGET_ENV" == "prod" ]; then GOD_NOTIFY_BASE="https://sigilos.fr"; else GOD_NOTIFY_BASE="https://beta.sigilos.fr"; fi
fi
if [[ "$GOD_NOTIFY_BASE" == *"localhost"* ]]; then
    GOD_NOTIFY_BASE="https://beta.sigilos.fr"
fi
GOD_NOTIFY_URL="$GOD_NOTIFY_BASE/api/god/notify"

send_god_notif() {
    local title=$1
    local message=$2
    local success=$3
    local metadata=$4

    if [ -z "${CRON_SECRET:-}" ]; then
        echo "⚠️  CRON_SECRET absent : notification God ignorée."
        return
    fi

    local payload="{
        \"title\": \"$title\",
        \"message\": \"$message\",
        \"type\": \"SYSTEM\",
        \"success\": $success,
        \"metadata\": $metadata
    }"

    local http_code
    http_code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$GOD_NOTIFY_URL" \
        -H "Authorization: Bearer $CRON_SECRET" \
        -H "Content-Type: application/json" \
        -d "$payload") || true

    if [ "$http_code" -eq 200 ] 2>/dev/null; then
        echo "📣 Notification God envoyée."
    else
        echo "❌ Notification God en échec (HTTP $http_code) — $GOD_NOTIFY_URL"
    fi
}

mkdir -p "$BACKUP_DIR"
DRILL_FILE=""
DRILL_DEC=""
DRILL_LOG=""
DRILL_STARTED=0

cleanup() {
    local rc=$?

    if [ "$DRILL_STARTED" -eq 1 ]; then
        if [ "${DRILL_KEEP:-0}" = "1" ]; then
            echo ""
            echo "ℹ️  Conteneur conservé : docker exec -it $DRILL_CONTAINER psql -U drill -d $SRC_DB"
        else
            docker rm -f "$DRILL_CONTAINER" >/dev/null 2>&1 || true
            echo "🧹 Conteneur jetable supprimé."
        fi
    fi
    # Le dump déchiffré ne doit jamais traîner en clair plus longtemps que
    # nécessaire — y compris quand DRILL_KEEP=1 ou en cas d'échec.
    if [ -n "$DRILL_DEC" ] && [ -f "$DRILL_DEC" ]; then
        rm -f "$DRILL_DEC"
    fi
    if [ -n "$DRILL_LOG" ] && [ -f "$DRILL_LOG" ]; then
        rm -f "$DRILL_LOG"
    fi

    # Tout échec (y compris une interruption ou un DRILL_KEEP=1) part dans God :
    # une répétition qui ne dit rien est une répétition qu'on croit réussie.
    if [ "$rc" -ne 0 ]; then
        send_god_notif \
            "[Backup] Répétition de restauration ÉCHOUÉE" \
            "La répétition $TARGET_ENV a échoué (code $rc). La sauvegarde n'est pas forcément en cause, mais la preuve de restauration manque — voir logs/restore-drill.log." \
            "false" \
            "{ \"exit_code\": $rc, \"target\": \"$TARGET_ENV\" }"
    fi
    return "$rc"
}
trap cleanup EXIT

MAX_AGE_HOURS="${RESTORE_DRILL_MAX_AGE_HOURS:-36}"
if ! [[ "$MAX_AGE_HOURS" =~ ^[0-9]+$ ]]; then
    echo "❌ RESTORE_DRILL_MAX_AGE_HOURS invalide : $MAX_AGE_HOURS"
    exit 1
fi
MAX_GAP_PCT="${RESTORE_DRILL_MAX_GAP_PCT:-20}"
if ! [[ "$MAX_GAP_PCT" =~ ^[0-9]+$ ]]; then
    echo "❌ RESTORE_DRILL_MAX_GAP_PCT invalide : $MAX_GAP_PCT"
    exit 1
fi

echo "[1/5] Dernier dump $TARGET_ENV sur R2…"
LATEST_LINE=$(aws s3 ls "s3://$R2_BUCKET_NAME/" --endpoint-url "$AWS_ENDPOINT_URL" | grep "sigilos_${TARGET_ENV}_" | sort | tail -n 1) || true
LATEST=$(printf '%s\n' "$LATEST_LINE" | awk '{print $4}')
if [ -z "$LATEST" ]; then
    echo "❌ Aucun dump $TARGET_ENV dans le bucket."
    exit 1
fi

# RPO réel : un dernier dump trop vieux signifie que la sauvegarde nocturne ne
# tourne plus — la répétition doit échouer, pas prouver un dump périmé.
LATEST_TS=$(printf '%s\n' "$LATEST_LINE" | awk '{print $1" "$2}')
LATEST_EPOCH=$(TZ=UTC date -d "$LATEST_TS" +%s 2>/dev/null || true)
if ! [[ "$LATEST_EPOCH" =~ ^[0-9]+$ ]]; then
    echo "❌ Date du dernier dump illisible : '$LATEST_TS' ($LATEST)"
    exit 1
fi
NOW_EPOCH=$(date -u +%s)
AGE_HOURS=$(( (NOW_EPOCH - LATEST_EPOCH) / 3600 ))
if [ "$AGE_HOURS" -gt "$MAX_AGE_HOURS" ]; then
    echo "❌ Dernier dump $TARGET_ENV trop ancien : ${AGE_HOURS} h > ${MAX_AGE_HOURS} h ($LATEST)."
    echo "   La sauvegarde nocturne ne tourne probablement plus — vérifier backup_db.sh et le crontab."
    exit 1
fi
echo "      → $LATEST (âgé de ${AGE_HOURS} h, maximum ${MAX_AGE_HOURS} h)"

echo "[2/5] Téléchargement…"
DRILL_FILE="$BACKUP_DIR/$LATEST"
if ! aws s3 cp "s3://$R2_BUCKET_NAME/$LATEST" "$DRILL_FILE" --endpoint-url "$AWS_ENDPOINT_URL" --only-show-errors; then
    echo "❌ Téléchargement impossible : $LATEST"
    exit 1
fi

echo "[3/5] Déchiffrement…"
DRILL_DEC="$BACKUP_DIR/${LATEST%.gpg}"
echo "$BACKUP_ENCRYPTION_KEY" | gpg --batch --pinentry-mode loopback --yes --passphrase-fd 0 --decrypt -o "$DRILL_DEC" "$DRILL_FILE"

echo "[4/5] PostgreSQL jetable ($DRILL_IMAGE, 127.0.0.1:$DRILL_PORT)…"
docker rm -f "$DRILL_CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$DRILL_CONTAINER" \
    -e POSTGRES_USER=drill -e POSTGRES_PASSWORD=drill -e POSTGRES_DB=drill \
    -p "127.0.0.1:${DRILL_PORT}:5432" "$DRILL_IMAGE" >/dev/null
DRILL_STARTED=1

READY=0
for _ in $(seq 1 60); do
    if docker exec "$DRILL_CONTAINER" pg_isready -U drill -d postgres >/dev/null 2>&1; then
        READY=1
        break
    fi
    sleep 1
done
if [ "$READY" -ne 1 ]; then
    echo "❌ Le PostgreSQL jetable n'a pas démarré (port $DRILL_PORT déjà pris ?)"
    exit 1
fi

echo "[5/5] Restauration (le dump contient les bases)…"
DRILL_LOG=$(mktemp)
set +e
gunzip -c "$DRILL_DEC" | docker exec -i "$DRILL_CONTAINER" psql -v ON_ERROR_STOP=0 -U drill -d postgres >"$DRILL_LOG" 2>&1
PIPE_STATUS=("${PIPESTATUS[@]}")
set -e
DRILL_PIPE_FAILED=0
for status in "${PIPE_STATUS[@]}"; do
    if [ "$status" -ne 0 ]; then
        DRILL_PIPE_FAILED=1
    fi
done

# Les dumps produits avant le 30/10/2026 n'ont pas `--if-exists` : leur premier
# `DROP DATABASE <base>` échoue sur un cluster neuf. C'est la SEULE erreur
# tolérée (message exact « database "..." does not exist ») ; toute autre
# erreur ERROR/FATAL ou tout échec du pipeline fait échouer la répétition.
LEGACY_PATTERN='(^|: )ERROR:  database "[^"]+" does not exist$'
ERROR_LINES=$(grep -E '(^|: )(ERROR|FATAL):' "$DRILL_LOG" || true)
FATAL=$(printf '%s\n' "$ERROR_LINES" | grep -Ev "$LEGACY_PATTERN" || true)
LEGACY_LINES=$(printf '%s\n' "$ERROR_LINES" | grep -E "$LEGACY_PATTERN" || true)
LEGACY=$(printf '%s\n' "$LEGACY_LINES" | grep -c . || true)
if [ "$DRILL_PIPE_FAILED" -ne 0 ] || [ -n "$FATAL" ]; then
    echo "❌ Erreurs inattendues pendant la restauration (pipeline : ${PIPE_STATUS[*]}) :"
    if [ -n "$FATAL" ]; then
        printf '%s\n' "$FATAL" | head -20
    else
        tail -20 "$DRILL_LOG" || true
    fi
    exit 1
fi
rm -f "$DRILL_LOG"
DRILL_LOG=""
if [ "${LEGACY:-0}" -gt 0 ]; then
    echo "      ⚠️  ${LEGACY} erreur(s) legacy « database ... does not exist » (dump antérieur à --if-exists) — tolérée(s)"
fi
echo "      ✅ dump rejoué"

# -----------------------------------------------------------------------------
# Contrôle des volumes : la même requête des deux côtés (source vivante et
# restauration), puis l'écart. Une table absente de la copie saute aux yeux.
# -----------------------------------------------------------------------------
counts() {
    local container="$1"
    local user="$2"
    local db="$3"
    docker exec -i "$container" psql -U "$user" -d "$db" -At -F '|' 2>/dev/null <<'SQL'
select 'User', count(*) from "User"
union all select 'UserProfile', count(*) from "UserProfile"
union all select 'GuildConfig', count(*) from "GuildConfig"
union all select 'GameItem', count(*) from "GameItem"
union all select 'DofusItem', count(*) from "DofusItem"
union all select 'PlayerDofusProgress', count(*) from "PlayerDofusProgress"
union all select 'PlayerGuideProgress', count(*) from "PlayerGuideProgress"
union all select 'DreamRun', count(*) from "DreamRun"
union all select 'MarketListing', count(*) from "MarketListing"
union all select 'SupportTicket', count(*) from "SupportTicket"
order by 1;
SQL
}

echo ""
echo "📊 Volumes restaurés (jetable) vs source ($DB_CONTAINER) :"
SOURCE_COUNTS=""
if docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" >/dev/null 2>&1 && [ -n "$SRC_USER" ]; then
    SOURCE_COUNTS=$(counts "$DB_CONTAINER" "$SRC_USER" "$SRC_DB" || true)
fi
DRILL_COUNTS=$(counts "$DRILL_CONTAINER" drill "$SRC_DB" || true)
if [ -z "$DRILL_COUNTS" ]; then
    echo "❌ Aucun compteur lisible dans la base $SRC_DB : la restauration n'a rien produit."
    exit 1
fi

printf '%-24s %12s %12s\n' "table" "restauré" "source"
printf '%-24s %12s %12s\n' "------------------------" "------------" "------------"
printf '%s\n' "$DRILL_COUNTS" | while IFS='|' read -r table n; do
    [ -z "$table" ] && continue
    src="-"
    if [ -n "$SOURCE_COUNTS" ]; then
        src=$(printf '%s\n' "$SOURCE_COUNTS" | awk -F'|' -v t="$table" '$1 == t {print $2}')
        [ -z "$src" ] && src="-"
    fi
    printf '%-24s %12s %12s\n' "$table" "$n" "$src"
done

# La copie restaurée doit être cohérente sur les tables critiques : une table
# absente/illisible, un compte à 0 alors que la source est peuplée ou un écart
# anormal (au-delà de RESTORE_DRILL_MAX_GAP_PCT) fait ÉCHOUER la répétition.
CRITICAL_TABLES=(
    "User"
    "UserProfile"
    "GuildConfig"
    "GameItem"
    "DofusItem"
    "PlayerDofusProgress"
    "PlayerGuideProgress"
    "DreamRun"
    "MarketListing"
    "SupportTicket"
)
REQUIRED_NON_EMPTY=("User" "UserProfile" "GuildConfig" "GameItem" "DofusItem")
declare -A RESTORED_MAP=()
while IFS='|' read -r table n; do
    [ -z "$table" ] && continue
    RESTORED_MAP["$table"]="$n"
done <<< "$DRILL_COUNTS"
declare -A SOURCE_MAP=()
if [ -n "$SOURCE_COUNTS" ]; then
    while IFS='|' read -r table n; do
        [ -z "$table" ] && continue
        SOURCE_MAP["$table"]="$n"
    done <<< "$SOURCE_COUNTS"
fi

ANOMALIES=""
for table in "${CRITICAL_TABLES[@]}"; do
    restored="${RESTORED_MAP[$table]:-}"
    if ! [[ "$restored" =~ ^[0-9]+$ ]]; then
        ANOMALIES="${ANOMALIES}"$'\n'"  - $table : absente ou illisible dans la copie restaurée"
        continue
    fi
    if [ "$restored" -eq 0 ]; then
        for required in "${REQUIRED_NON_EMPTY[@]}"; do
            if [ "$table" = "$required" ]; then
                ANOMALIES="${ANOMALIES}"$'\n'"  - $table : 0 ligne(s) dans la copie restaurée"
            fi
        done
    fi
    if [ -n "$SOURCE_COUNTS" ]; then
        source_count="${SOURCE_MAP[$table]:-}"
        if [[ "$source_count" =~ ^[0-9]+$ ]] && [ "$source_count" -gt 0 ]; then
            if [ "$restored" -eq 0 ]; then
                ANOMALIES="${ANOMALIES}"$'\n'"  - $table : 0 restauré(s) alors que la source en a $source_count"
            elif [ "$restored" -lt "$source_count" ] && [ $(( (source_count - restored) * 100 )) -gt $(( source_count * MAX_GAP_PCT )) ]; then
                ANOMALIES="${ANOMALIES}"$'\n'"  - $table : $restored restauré(s) vs $source_count en source (écart > ${MAX_GAP_PCT}%)"
            fi
        fi
    fi
done
if [ -n "$ANOMALIES" ]; then
    echo ""
    echo "❌ Copie restaurée incohérente sur les tables critiques :"
    printf '%s\n' "$ANOMALIES"
    exit 1
fi

DRILL_DURATION=$(( $(date +%s) - DRILL_START_TS ))
SUMMARY=$(printf '%s\n' "$DRILL_COUNTS" | awk -F'|' '{printf "%s %s ; ", $1, $2}')

echo ""
echo "✅ Répétition terminée : $LATEST restauré intégralement dans $DRILL_IMAGE."
echo "   Durée totale : ${DRILL_DURATION} s (téléchargement + déchiffrement + restauration)."
echo "   Cette durée et les compteurs ci-dessus valent comme RTO/RPO mesurés (docs/agents/disaster-recovery.md)."

send_god_notif \
    "[Backup] Répétition de restauration réussie" \
    "Dump $LATEST rejoué dans $DRILL_IMAGE en ${DRILL_DURATION} s. Compteurs : ${SUMMARY}" \
    "true" \
    "{ \"filename\": \"$LATEST\", \"duration_s\": $DRILL_DURATION, \"target\": \"$TARGET_ENV\" }"

