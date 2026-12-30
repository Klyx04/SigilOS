#!/bin/bash

# =============================================================================
# 🚑 SigilOS - Emergency Restore
# =============================================================================
# Downloads encrypted backup from R2, decrypts it, and restores to DB.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# 1. Config & Context
# -------------------
# `pipefail` : un `aws s3 ls` en échec ne doit pas se traduire par « aucun backup
# trouvé » (les deux cas sortaient vides et se confondaient).
set -euo pipefail
umask 077

# Local backup directory
BACKUP_DIR="$ROOT_DIR/backups/db"
mkdir -p "$BACKUP_DIR"

# Le dump déchiffré et le log de restauration sont des secrets temporaires :
# supprimés à la sortie, y compris en cas d'échec ou d'interruption.
DECRYPTED_FILE=""
RESTORE_LOG=""
cleanup() {
    local rc=$?
    if [ -n "${DECRYPTED_FILE:-}" ] && [ -f "$DECRYPTED_FILE" ]; then
        rm -f "$DECRYPTED_FILE"
    fi
    if [ -n "${RESTORE_LOG:-}" ] && [ -f "$RESTORE_LOG" ]; then
        rm -f "$RESTORE_LOG"
    fi
    return "$rc"
}
trap cleanup EXIT

# [MOD] Target Environment (Required)
TARGET_ENV="${1:-}"
if [ "$TARGET_ENV" != "beta" ] && [ "$TARGET_ENV" != "prod" ]; then
    echo "❌ Usage: ./restore_db.sh {beta|prod} {filename|--download-latest}"
    exit 1
fi

ACTION="${2:-}"
FROM_ENV="$TARGET_ENV"   # source du dump : la bascule Jour J restaure beta → prod
ASSUME_YES=0

if [ $# -ge 2 ]; then shift 2; else shift $#; fi

while [ $# -gt 0 ]; do
    case "$1" in
        --from) FROM_ENV="${2:-}"; shift 2 ;;
        -y|--yes) ASSUME_YES=1; shift ;;
        *) echo "❌ Option inconnue : $1"; exit 1 ;;
    esac
done

if [ -z "$ACTION" ]; then
    echo "❌ Usage: ./restore_db.sh $TARGET_ENV {filename|--download-latest} [--from beta|prod] [--yes]"
    exit 1
fi

if [ "$FROM_ENV" != "beta" ] && [ "$FROM_ENV" != "prod" ]; then
    echo "❌ --from doit valoir 'beta' ou 'prod' (reçu : '$FROM_ENV')"
    exit 1
fi

# Load env vars
load_env() {
    local env_file=$1
    if [ -f "$env_file" ]; then
        echo "[Config] Loading $env_file"
        set -a
        source "$env_file"
        set +a
    fi
}

if [ "$TARGET_ENV" == "prod" ]; then
    load_env "$ROOT_DIR/.env.prod"
else
    load_env "$ROOT_DIR/.env.beta"
fi

DB_CONTAINER="sigilos-db-$TARGET_ENV"
DB_USER="${POSTGRES_USER:-user}"

# Remap R2 env vars (fail-closed : sans ces clés, aucune restauration possible)
export AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID:-}"
export AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY:-}"
export AWS_DEFAULT_REGION="auto"
export AWS_ENDPOINT_URL="${R2_ENDPOINT_URL:-}"

if [ -z "$AWS_ACCESS_KEY_ID" ] || [ -z "$AWS_SECRET_ACCESS_KEY" ] || [ -z "$AWS_ENDPOINT_URL" ] || [ -z "${R2_BUCKET_NAME:-}" ]; then
    echo "❌ Configuration R2 incomplète (R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_ENDPOINT_URL / R2_BUCKET_NAME)."
    echo "   Vérifier l'env chargé (.env.beta / .env.prod) — aucune restauration n'est tentée."
    exit 1
fi

if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
    echo "❌ BACKUP_ENCRYPTION_KEY absente : les dumps sont illisibles sans elle."
    exit 1
fi

# Garde-fou : une restauration pendant que les conteneurs applicatifs tournent
# échoue sur les connexions actives (pg_dumpall commence par DROP DATABASE).
# Refus par défaut ; surcharge explicite possible pour un cas de force majeure.
APP_CONTAINERS=(
    "sigilos-${TARGET_ENV}"
    "sigilos-worker-${TARGET_ENV}"
    "sigilos-ws-${TARGET_ENV}"
    "sigilos-discord-bot-${TARGET_ENV}"
    "sigilos-postgres-exporter"
)
RUNNING_APPS=""
for app_container in "${APP_CONTAINERS[@]}"; do
    if [ "$(docker inspect -f '{{.State.Running}}' "$app_container" 2>/dev/null || echo false)" = "true" ]; then
        RUNNING_APPS="${RUNNING_APPS:+$RUNNING_APPS, }$app_container"
    fi
done
if [ -n "$RUNNING_APPS" ]; then
    if [ "${RESTORE_ALLOW_RUNNING_APPS:-0}" = "1" ]; then
        echo "⚠️  Conteneurs applicatifs encore actifs ($RUNNING_APPS) — poursuite forcée (RESTORE_ALLOW_RUNNING_APPS=1)."
    else
        echo "❌ Conteneurs applicatifs actifs : $RUNNING_APPS"
        echo "   Les arrêter avant de restaurer (sinon DROP DATABASE échoue sur les connexions actives)."
        echo "   Pour forcer malgré tout : RESTORE_ALLOW_RUNNING_APPS=1 $0 ..."
        exit 1
    fi
fi

# Mode: Download Latest
if [ "$ACTION" == "--download-latest" ]; then
    echo "☁️ Fetching latest $FROM_ENV backup from R2..."
    # Filtre sur la **source** ($FROM_ENV), pas sur la cible : la doc annonçait
    # « restaure la prod depuis le dernier backup beta » alors que le script
    # cherchait `sigilos_prod_` — la bascule Jour J échouait ou restaurait un
    # dump prod périmé (mesuré le 29/10/2026).
    LATEST=$(aws s3 ls "s3://$R2_BUCKET_NAME/" --endpoint-url "$AWS_ENDPOINT_URL" | grep "sigilos_${FROM_ENV}_" | sort | tail -n 1 | awk '{print $4}') || true

    if [ -z "$LATEST" ]; then
        echo "❌ No backup found for $FROM_ENV in bucket."
        exit 1
    fi

    echo "⬇️ Downloading $LATEST..."
    if ! aws s3 cp "s3://$R2_BUCKET_NAME/$LATEST" "$BACKUP_DIR/$LATEST" --endpoint-url "$AWS_ENDPOINT_URL" --only-show-errors; then
        echo "❌ Téléchargement échoué : $LATEST"
        exit 1
    fi
    TARGET_FILE="$BACKUP_DIR/$LATEST"
else
    # La doc passe un **nom nu** (`sigilos_prod_….sql.gz.gpg`), pas un chemin :
    # `-f` échouait donc systématiquement sur la restauration d'un fichier précis.
    if [ -f "$ACTION" ]; then
        TARGET_FILE="$ACTION"
    elif [ -f "$BACKUP_DIR/$ACTION" ]; then
        TARGET_FILE="$BACKUP_DIR/$ACTION"
    else
        TARGET_FILE="$ACTION"
    fi
fi

if [ ! -f "$TARGET_FILE" ]; then
    echo "❌ File not found: $TARGET_FILE"
    exit 1
fi

# Decrypt
DECRYPTED_FILE="${TARGET_FILE%.gpg}"
if [ "$DECRYPTED_FILE" = "$TARGET_FILE" ]; then
    # Nom sans extension .gpg : ne jamais écrire sur le fichier source.
    DECRYPTED_FILE="${TARGET_FILE}.decrypted"
fi
echo "🔓 Decrypting..."
if ! echo "$BACKUP_ENCRYPTION_KEY" | gpg --batch --pinentry-mode loopback --yes --passphrase-fd 0 --decrypt -o "$DECRYPTED_FILE" "$TARGET_FILE"; then
    echo "❌ Decryption failed! Check BACKUP_ENCRYPTION_KEY."
    exit 1
fi
if [ ! -s "$DECRYPTED_FILE" ]; then
    echo "❌ Decryption failed! Check BACKUP_ENCRYPTION_KEY."
    exit 1
fi
chmod 600 "$DECRYPTED_FILE" 2>/dev/null || true

# Restore
echo "🛑 Restoring $TARGET_ENV (This will overwrite everything)..."
if [ "$ASSUME_YES" -ne 1 ]; then
    read -p "Are you sure? (y/N) " -n 1 -r || true
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "Cancelled."
        exit 1
    fi
fi

# Trois gardes, mesurées le 29/10/2026 puis durcies :
# ① `psql -v ON_ERROR_STOP=1` : la restauration s'arrête à la première erreur au
#    lieu d'annoncer « ✅ Restore completed » sur une base à moitié restaurée ;
# ② les dumps produits **avant** `--if-exists` émettent un `DROP DATABASE <base>;`
#    sans garde : on normalise cette unique instruction en `IF EXISTS` à la volée,
#    ce qui la rend compatible avec `ON_ERROR_STOP=1` sur un cluster neuf. Seule
#    l'erreur legacy « database "..." does not exist » reste tolérée dans le log ;
# ③ le statut du pipeline complet (gunzip | sed | psql) est lu via `PIPESTATUS`.
DB_NAME="${POSTGRES_DB:-sigilos}"
RESTORE_LOG=$(mktemp)
set +e
gunzip -c "$DECRYPTED_FILE" \
    | sed -E 's/^DROP DATABASE (IF EXISTS )?([^;]+);$/DROP DATABASE IF EXISTS \2;/' \
    | docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$DB_USER" postgres >"$RESTORE_LOG" 2>&1
PIPE_STATUS=("${PIPESTATUS[@]}")
set -e

RESTORE_PIPE_FAILED=0
for status in "${PIPE_STATUS[@]}"; do
    if [ "$status" -ne 0 ]; then
        RESTORE_PIPE_FAILED=1
    fi
done

LEGACY_PATTERN='(^|: )ERROR:  database "[^"]+" does not exist$'
ERROR_LINES=$(grep -E '(^|: )(ERROR|FATAL):' "$RESTORE_LOG" || true)
FATAL=$(printf '%s\n' "$ERROR_LINES" | grep -Ev "$LEGACY_PATTERN" || true)
LEGACY=$(printf '%s\n' "$ERROR_LINES" | grep -E "$LEGACY_PATTERN" || true)
if [ -n "$LEGACY" ]; then
    echo "⚠️  Avertissement(s) legacy toléré(s) : $(printf '%s\n' "$LEGACY" | grep -c . ) (DROP DATABASE sur base absente)."
fi
if [ "$RESTORE_PIPE_FAILED" -ne 0 ] || [ -n "$FATAL" ]; then
    echo "❌ Restauration ÉCHOUÉE — statut pipeline (gunzip|sed|psql) : ${PIPE_STATUS[*]}"
    if [ -n "$FATAL" ]; then
        printf '%s\n' "$FATAL" | head -20
    else
        tail -20 "$RESTORE_LOG" || true
    fi
    echo "   Le dump déchiffré temporaire sera supprimé à la sortie."
    exit 1
fi
rm -f "$RESTORE_LOG"
RESTORE_LOG=""

# Contrôle des volumes sur les tables critiques : une table absente/illisible, une
# base sans compte ou un schéma vidé de ses tables métier n'est pas une restauration.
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
set +e
RESTORE_COUNTS=$(docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" -At -F '|' 2>&1 <<'SQL'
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
)
COUNTS_STATUS=$?
set -e
if [ "$COUNTS_STATUS" -ne 0 ] || [ -z "$RESTORE_COUNTS" ]; then
    echo "❌ Restauration ÉCHOUÉE — compteurs des tables critiques illisibles dans $DB_NAME."
    printf '%s\n' "$RESTORE_COUNTS" | head -10
    exit 1
fi

declare -A RESTORED_COUNTS=()
while IFS='|' read -r table_name table_count; do
    [ -z "$table_name" ] && continue
    RESTORED_COUNTS["$table_name"]="$table_count"
done <<< "$RESTORE_COUNTS"

MISSING_TABLES=""
for table_name in "${CRITICAL_TABLES[@]}"; do
    value="${RESTORED_COUNTS[$table_name]:-}"
    if ! [[ "$value" =~ ^[0-9]+$ ]]; then
        MISSING_TABLES="${MISSING_TABLES:+$MISSING_TABLES, }$table_name"
    fi
done
if [ -n "$MISSING_TABLES" ]; then
    echo "❌ Restauration ÉCHOUÉE — table(s) critique(s) absente(s) ou illisible(s) : $MISSING_TABLES"
    exit 1
fi

for table_name in "${REQUIRED_NON_EMPTY[@]}"; do
    table_count="${RESTORED_COUNTS[$table_name]}"
    if [ "$table_count" = "0" ]; then
        echo "❌ Restauration ÉCHOUÉE — la table critique \"$table_name\" est vide dans $DB_NAME."
        exit 1
    fi
done

for table_name in "${CRITICAL_TABLES[@]}"; do
    echo "   $table_name : ${RESTORED_COUNTS[$table_name]}"
done
echo "   Comptes restaurés : ${RESTORED_COUNTS[User]}"

echo "✅ Restore completed."
rm -f "$DECRYPTED_FILE" # Clean up decrypted file
DECRYPTED_FILE=""
