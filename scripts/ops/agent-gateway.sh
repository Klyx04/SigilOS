#!/usr/bin/env bash
# =============================================================================
# SigilOS — passerelle d'ops bêta pour agent IA (commande forcée SSH)
# =============================================================================
# Ce script est la SEULE commande exécutable par la clé d'ops bêta de l'agent
# (`restrict,command="/home/sigiladmin/SigilOS/scripts/ops/agent-gateway.sh"`).
# Il n'ouvre aucun shell : il accepte quelques verbes fermés, refuse tout le
# reste (prod incluse) et journalise chaque demande dans ~/backups/agent-ops.log.
#
# Verbes :
#   status                         état du dépôt serveur + santé bêta
#   list-beta [sha7]               versions bêta publiées sur GHCR (lecture)
#   deploy-beta <sha7>             déploie un commit SI sa CI Verify & Build est verte
#   dump                           sauvegarde PostgreSQL bêta (~/backups)
#   verify                         compteurs Rush + combats en bêta (lecture)
#   class-watch [--apply]          veille classes bêta (dry-run par défaut)
#   rush-fix-added [--apply]       corrige les données des quêtes ajoutées (dry-run par défaut)
#   rush-audit [--apply]           audit + restructuration du guide Rush (dry-run par défaut)
#   game-reconcile [--apply] [a|b|c|d|e|f|all]  réconciliation données de jeu bêta (dry-run par défaut)
#
# Aucun verbe prod, aucune suppression, aucun shell libre.
# =============================================================================
set -euo pipefail
umask 077

readonly REPO_DIR="${SIGILOS_REPO_DIR:-$HOME/SigilOS}"
readonly ENV_FILE="${SIGILOS_AGENT_ENV_FILE:-$HOME/.config/sigilos/agent-ops.env}"
readonly LOG_FILE="${SIGILOS_AGENT_OPS_LOG:-$HOME/backups/agent-ops.log}"
readonly GITHUB_REPO="Klyx04/SigilOS"
readonly BETA_URL="https://beta.sigilos.fr"

usage() {
    cat <<'EOF'
Verbes autorisés (bêta uniquement) :
  status
  list-beta [sha7]
  deploy-beta <sha7>
  dump
  verify
  class-watch [--apply]
  rush-fix-added [--apply]
  rush-audit [--apply]
  game-reconcile [--apply] [a|b|c|d|e|f|all]
EOF
}

log_line() {
    local message="$1"
    mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true
    printf '%s|%s|%s|%s\n' \
        "$(date -Is)" \
        "${USER:-$(id -un 2>/dev/null || echo inconnu)}" \
        "${SSH_CONNECTION:-local}" \
        "$message" >>"$LOG_FILE" 2>/dev/null || true
}

die() {
    local message="$1"
    echo "REFUS : ${message}" >&2
    log_line "REFUS ${message}"
    exit 2
}

# La commande demandée par le client SSH (jamais exécutée comme shell).
if [[ -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
    RAW_COMMAND="$SSH_ORIGINAL_COMMAND"
else
    RAW_COMMAND="$*"
fi

[[ -n "$RAW_COMMAND" ]] || { usage; exit 1; }
[[ "${#RAW_COMMAND}" -le 120 ]] || die "commande trop longue"
if [[ "$RAW_COMMAND" =~ [^[:alnum:]._[:space:]-] ]]; then
    die "caractère interdit dans la commande"
fi

read -r -a ARGS <<<"$RAW_COMMAND"
VERB="${ARGS[0]:-}"
ARG1="${ARGS[1]:-}"
ARG2="${ARGS[2]:-}"
[[ "${#ARGS[@]}" -le 3 ]] || die "trop d'arguments"

load_env() {
    [[ -f "$ENV_FILE" ]] || die "fichier d'environnement absent : $ENV_FILE"
    local mode
    mode="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo '?')"
    case "$mode" in
        600|400) ;;
        *) die "permissions trop larges sur $ENV_FILE ($mode, attendu 600)" ;;
    esac
    local line key value
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        [[ -z "$line" || "$line" == \#* ]] && continue
        [[ "$line" == *=* ]] || continue
        key="${line%%=*}"
        value="${line#*=}"
        value="${value#\"}"; value="${value%\"}"
        value="${value#\'}"; value="${value%\'}"
        case "$key" in
            GHCR_TOKEN|GHCR_USER|GHCR_TOKEN_EXPIRY) export "$key=$value" ;;
        esac
    done <"$ENV_FILE"
    [[ -n "${GHCR_TOKEN:-}" ]] || die "GHCR_TOKEN absent de $ENV_FILE"
}

require_sha7() {
    local sha="${1:-}"
    [[ "$sha" =~ ^[0-9a-f]{7}$ ]] || die "SHA attendu : 7 caractères hexadécimaux (reçu : '${sha}')"
}

# Vérifie que le commit est sur dev ET que le check « Verify & Build » est vert.
check_ci_green() {
    local sha="$1" full branch_ref body
    git -C "$REPO_DIR" fetch --quiet origin dev || die "git fetch origin dev impossible"
    full="$(git -C "$REPO_DIR" rev-parse --verify "${sha}^{commit}" 2>/dev/null)" ||
        die "SHA introuvable dans le dépôt serveur : $sha"
    if ! git -C "$REPO_DIR" merge-base --is-ancestor "$full" origin/dev; then
        die "le commit $sha n'est pas sur origin/dev"
    fi
    body="$(curl -fsSL \
        -H 'Accept: application/vnd.github+json' \
        -H 'User-Agent: sigilos-agent-gateway' \
        "https://api.github.com/repos/${GITHUB_REPO}/commits/${full}/check-runs?per_page=100")" ||
        die "vérification CI impossible (API GitHub)"
    if ! printf '%s' "$body" | python3 -c '
import json, sys
data = json.load(sys.stdin)
runs = data.get("check_runs") or []
ok = any("Verify & Build" in (r.get("name") or "") and r.get("conclusion") == "success" for r in runs)
raise SystemExit(0 if ok else 1)
'; then
        die "CI « Verify & Build » non verte pour $sha"
    fi
    log_line "CI_OK ${sha} (${full})"
}

run_logged() {
    local label="$1"; shift
    log_line "START ${label}"
    local rc=0
    "$@" || rc=$?
    log_line "END ${label} rc=${rc}"
    return "$rc"
}

cd "$REPO_DIR" 2>/dev/null || die "dépôt introuvable : $REPO_DIR"

case "$VERB" in
    status)
        [[ -z "$ARG1" ]] || die "status n'accepte aucun argument"
        log_line "START status"
        echo "dépôt : $(git log -1 --oneline 2>/dev/null || echo '?')"
        echo "dev   : $(git rev-parse --short=7 origin/dev 2>/dev/null || echo '?')"
        curl -fsS --max-time 10 "${BETA_URL}/api/health" || true
        echo
        log_line "END status rc=0"
        ;;
    list-beta)
        [[ -z "$ARG2" ]] || die "trop d'arguments pour list-beta"
        if [[ -n "$ARG1" ]]; then require_sha7 "$ARG1"; fi
        load_env
        if [[ -n "$ARG1" ]]; then
            run_logged "list-beta ${ARG1}" ./scripts/deploy-cd.sh list beta "${ARG1}"
        else
            run_logged "list-beta" ./scripts/deploy-cd.sh list beta
        fi
        ;;
    deploy-beta)
        require_sha7 "${ARG1:-}"
        [[ -z "$ARG2" ]] || die "trop d'arguments pour deploy-beta"
        load_env
        check_ci_green "$ARG1"
        run_logged "list-beta ${ARG1} (pre-deploy)" ./scripts/deploy-cd.sh list beta "${ARG1}"
        run_logged "deploy-beta ${ARG1}" ./scripts/deploy-cd.sh beta "${ARG1}"
        ;;
    dump)
        [[ -z "$ARG1" ]] || die "dump n'accepte aucun argument"
        run_logged "dump beta" ./scripts/ops/vps.sh dump beta
        ;;
    verify)
        [[ -z "$ARG1" ]] || die "verify n'accepte aucun argument"
        run_logged "rush-verify beta" ./scripts/ops/vps.sh rush-verify beta
        run_logged "rush-combats beta" ./scripts/ops/vps.sh rush-combats beta
        ;;
    class-watch)
        [[ -z "$ARG2" ]] || die "trop d'arguments pour class-watch"
        if [[ -n "$ARG1" && "$ARG1" != "--apply" ]]; then
            die "option inconnue pour class-watch : $ARG1"
        fi
        if [[ "$ARG1" == "--apply" ]]; then
            run_logged "class-watch beta --apply" ./scripts/ops/vps.sh class-watch beta --apply
        else
            run_logged "class-watch beta" ./scripts/ops/vps.sh class-watch beta
        fi
        ;;
    rush-fix-added)
        [[ -z "$ARG2" ]] || die "trop d'arguments pour rush-fix-added"
        if [[ -n "$ARG1" && "$ARG1" != "--apply" ]]; then
            die "option inconnue pour rush-fix-added : $ARG1"
        fi
        if [[ "$ARG1" == "--apply" ]]; then
            run_logged "rush-fix-added beta --apply" ./scripts/ops/vps.sh rush-fix-added beta --apply
        else
            run_logged "rush-fix-added beta" ./scripts/ops/vps.sh rush-fix-added beta
        fi
        ;;
    rush-audit)
        [[ -z "$ARG2" ]] || die "trop d'arguments pour rush-audit"
        if [[ -n "$ARG1" && "$ARG1" != "--apply" ]]; then
            die "option inconnue pour rush-audit : $ARG1"
        fi
        if [[ "$ARG1" == "--apply" ]]; then
            run_logged "rush-audit beta --apply" ./scripts/ops/vps.sh rush-audit beta --apply
        else
            run_logged "rush-audit beta" ./scripts/ops/vps.sh rush-audit beta
        fi
        ;;
    game-reconcile)
        if [[ -n "$ARG1" && "$ARG1" != "--apply" ]]; then
            die "option inconnue pour game-reconcile : $ARG1"
        fi
        if [[ -z "$ARG1" && -n "$ARG2" ]]; then
            die "préciser --apply avant la passe"
        fi
        if [[ -n "$ARG2" ]]; then
            case "$ARG2" in
                a|b|c|d|e|f|all) ;;
                *) die "passe inconnue pour game-reconcile : $ARG2" ;;
            esac
        fi
        pass="${ARG2:-all}"
        if [[ "$ARG1" == "--apply" ]]; then
            run_logged "game-reconcile beta --apply ${pass}" ./scripts/ops/vps.sh game-reconcile beta --apply "${pass}"
        else
            run_logged "game-reconcile beta" ./scripts/ops/vps.sh game-reconcile beta
        fi
        ;;
    help|--help|-h)
        usage
        ;;
    *)
        die "verbe inconnu : ${VERB}"
        ;;
esac
