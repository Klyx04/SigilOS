#!/usr/bin/env bash
# =============================================================================
# agent-ro.sh — commande forcée de la clé « agent » (LECTURE SEULE)
# =============================================================================
# Cette clé SSH ne peut PAS ouvrir de shell : `authorized_keys` la contraint à ce
# script, qui n'accepte qu'une liste fermée de verbes. Aucun argument libre n'est
# passé à un shell (`eval`, `sh -c`), toutes les requêtes SQL sont fixes.
#
# Verbes :
#   status      git du dépôt + conteneurs bêta
#   ps          conteneurs bêta
#   logs <svc>  logs d'un service (app|worker|ws|bot|db|redis|caddy)
#   migrations  10 dernières migrations appliquées (rôle sigil_ro)
#   counts      compteurs du guide rush-sylvestre (rôle sigil_ro)
#   items       [id Ankama | nom] — 10 items, 20 sans argument (rôle sigil_ro)
#   monsters    [nom] — 10 monstres, 20 sans argument (rôle sigil_ro)
#   quests      [dofusDbId | nom] — 10 quêtes, 20 sans argument (rôle sigil_ro)
#   crons       lignes de crontab surveillées
#   csp         valeur de CSP_ENFORCE
#   dofusdex    volumes DofusDex en base bêta (Dofus, chaînes, entrées, succès conteneurs)
#   guides      guides, blocs, séquences, sous-guides et étapes (compteurs)
#   game        volumes des tables de jeu (quêtes, items, monstres, donjons, zones…)
#   volumes     estimation pg_stat_user_tables des tables de progression (sans contenu)
#
# Toute autre commande est refusée (code 2) et journalisée.
# Procédure et menace : docs/agents/vps-read-only.md.
# =============================================================================
set -euo pipefail

readonly REPO="/home/sigiladmin/SigilOS"
readonly DB_CONTAINER="sigilos-db-beta"
readonly APP_CONTAINER="sigilos-beta"
readonly PASS_FILE="/home/sigiladmin/.sigilos-ro.pgpass"
readonly BETA_FILTER='^sigilos-(beta|worker-beta|ws-beta|discord-bot-beta|db-beta|redis-beta)\|'

log() { logger -t sigilos-agent-ro -- "$*" 2>/dev/null || true; }
deny() { echo "Commande non autorisée"; log "DENY: $*"; exit 2; }

# Requête SELECT fixe avec le rôle en lecture seule. Aucune chaîne de requête ne
# vient du client : les arguments passent par des variables psql (`:'name'`), qui
# sont échappées par psql, jamais concaténées dans le SQL.
sql() {
  PGPASSWORD="$(cat "$PASS_FILE")" docker exec -e PGPASSWORD "$DB_CONTAINER" \
    psql -U sigil_ro -d sigilos -A -F '|' "$@"
}

# Les variables psql (`:'name'`, `:id`) ne sont substituées que sur l'ENTRÉE
# standard, pas dans `-c` : ces requêtes passent donc par un heredoc.
sql_stdin() {
  PGPASSWORD="$(cat "$PASS_FILE")" docker exec -i -e PGPASSWORD "$DB_CONTAINER" \
    psql -U sigil_ro -d sigilos -A -F '|' "$@"
}

# `read` découpe sur l'IFS par défaut, SANS expansion de glob : le premier mot est
# le verbe, le RESTE un éventuel argument (validé par un `case` fermé).
read -r CMD ARG <<< "${SSH_ORIGINAL_COMMAND:-}"

case "${CMD:-}" in
  status)
    echo "=== dépôt ==="
    git -C "$REPO" log -1 --oneline
    echo "=== conteneurs bêta ==="
    docker ps --format '{{.Names}}|{{.Status}}|{{.Image}}' | grep -E "$BETA_FILTER" || true
    ;;
  ps)
    docker ps --format '{{.Names}}|{{.Status}}|{{.Image}}' | grep -E "$BETA_FILTER" || true
    ;;
  logs)
    case "${ARG:-app}" in
      app) CONTAINER="$APP_CONTAINER" ;;
      worker) CONTAINER="sigilos-worker-beta" ;;
      ws) CONTAINER="sigilos-ws-beta" ;;
      bot) CONTAINER="sigilos-discord-bot-beta" ;;
      db) CONTAINER="sigilos-db-beta" ;;
      redis) CONTAINER="sigilos-redis-beta" ;;
      caddy) CONTAINER="sigilos-gateway" ;;
      *) deny "logs ${ARG:-}" ;;
    esac
    docker logs --since 30m --tail 200 "$CONTAINER" 2>&1
    ;;
  migrations)
    sql -c "SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY finished_at DESC NULLS LAST, started_at DESC LIMIT 10;"
    ;;
  counts)
    sql -c "SELECT count(*) AS total, count(*) FILTER (WHERE s.\"alignReq\" IS NOT NULL) AS align_req, count(*) FILTER (WHERE s.\"alignOrderCode\" IS NOT NULL) AS ordres, count(*) FILTER (WHERE s.\"classReq\" IS NOT NULL) AS classes FROM \"GuideSequence\" s JOIN \"GuideMilestone\" m ON m.id = s.\"milestoneId\" JOIN \"OptimizedGuide\" g ON g.id = m.\"guideId\" WHERE g.slug = 'rush-sylvestre';"
    ;;
  items)
    if [[ "${ARG:-}" =~ ^[0-9]{1,9}$ ]]; then
      sql_stdin -v id="$ARG" <<'SQL'
SELECT "ankamaId", name, level, "typeName", category FROM "GameItem" WHERE "ankamaId" = :id LIMIT 10;
SQL
    elif [[ ${#ARG} -ge 2 && ${#ARG} -le 60 ]]; then
      sql_stdin -v name="$ARG" <<'SQL'
SELECT "ankamaId", name, level, "typeName", category FROM "GameItem" WHERE name ILIKE '%' || :'name' || '%' ORDER BY level, name LIMIT 10;
SQL
    elif [[ -z "${ARG:-}" ]]; then
      sql -c "SELECT \"ankamaId\", name, level, \"typeName\", category FROM \"GameItem\" ORDER BY \"ankamaId\" DESC LIMIT 20;"
    else
      deny "items ${ARG}"
    fi
    ;;
  monsters)
    if [[ ${#ARG} -ge 2 && ${#ARG} -le 60 ]]; then
      sql_stdin -v name="$ARG" <<'SQL'
SELECT m.name, m.level, f.name AS family FROM "Monster" m LEFT JOIN "MonsterFamily" f ON f.id = m."familyId" WHERE m.name ILIKE '%' || :'name' || '%' ORDER BY m.level DESC NULLS LAST, m.name LIMIT 10;
SQL
    elif [[ -z "${ARG:-}" ]]; then
      sql -c "SELECT m.name, m.level, f.name AS family FROM \"Monster\" m LEFT JOIN \"MonsterFamily\" f ON f.id = m.\"familyId\" ORDER BY m.level DESC NULLS LAST, m.name LIMIT 20;"
    else
      deny "monsters ${ARG}"
    fi
    ;;
  quests)
    if [[ "${ARG:-}" =~ ^[0-9]{1,9}$ ]]; then
      sql_stdin -v id="$ARG" <<'SQL'
SELECT "dofusDbId", name, "levelMin", "levelMax", category FROM "GameQuest" WHERE "dofusDbId" = :id LIMIT 10;
SQL
    elif [[ ${#ARG} -ge 2 && ${#ARG} -le 60 ]]; then
      sql_stdin -v name="$ARG" <<'SQL'
SELECT "dofusDbId", name, "levelMin", "levelMax", category FROM "GameQuest" WHERE name ILIKE '%' || :'name' || '%' ORDER BY "levelMin" NULLS LAST, name LIMIT 10;
SQL
    elif [[ -z "${ARG:-}" ]]; then
      sql -c "SELECT \"dofusDbId\", name, \"levelMin\", \"levelMax\", category FROM \"GameQuest\" ORDER BY \"dofusDbId\" DESC NULLS LAST LIMIT 20;"
    else
      deny "quests ${ARG}"
    fi
    ;;
  crons)
    crontab -l 2>&1 | grep -E 'live-watch|publish-scheduled-polls|seniority-roles|raid-reminders|event-reminders|dj-reminders|songes-reminders' || true
    ;;
  csp)
    docker exec "$APP_CONTAINER" printenv CSP_ENFORCE
    ;;
  dofusdex)
    [[ -z "${ARG:-}" ]] || deny "dofusdex ${ARG}"
    sql -c "SELECT 'DofusItem' AS table_name, count(*) AS rows FROM \"DofusItem\" UNION ALL SELECT 'DofusQuestChain', count(*) FROM \"DofusQuestChain\" UNION ALL SELECT 'DofusQuestEntry', count(*) FROM \"DofusQuestEntry\" UNION ALL SELECT 'DofusQuestPrerequisite', count(*) FROM \"DofusQuestPrerequisite\" UNION ALL SELECT 'DofusRequirement', count(*) FROM \"DofusRequirement\";"
    sql -c "SELECT i.slug, i.\"nameShort\", count(DISTINCT c.id) AS chains, count(DISTINCT e.id) AS entries, count(DISTINCT e.id) FILTER (WHERE e.\"entryKind\" = 'ACHIEVEMENT') AS achievements FROM \"DofusItem\" i LEFT JOIN \"DofusQuestChain\" c ON c.\"dofusId\" = i.id LEFT JOIN \"DofusQuestEntry\" e ON e.\"chainId\" = c.id GROUP BY i.id ORDER BY i.\"displayOrder\", i.slug;"
    ;;
  guides)
    [[ -z "${ARG:-}" ]] || deny "guides ${ARG}"
    sql -c "SELECT g.slug, g.\"isActive\", g.\"displayMode\", count(DISTINCT m.id) AS milestones, count(DISTINCT s.id) AS sequences, count(DISTINCT m.id) FILTER (WHERE m.\"dofusId\" IS NOT NULL) AS milestones_with_dofus FROM \"OptimizedGuide\" g LEFT JOIN \"GuideMilestone\" m ON m.\"guideId\" = g.id LEFT JOIN \"GuideSequence\" s ON s.\"milestoneId\" = m.id GROUP BY g.id ORDER BY g.slug;"
    sql -c "SELECT 'SubGuideData' AS table_name, count(*) AS rows FROM \"SubGuideData\" UNION ALL SELECT 'OptimizedGuideStep', count(*) FROM \"OptimizedGuideStep\";"
    ;;
  game)
    [[ -z "${ARG:-}" ]] || deny "game ${ARG}"
    sql -c "SELECT 'GameQuest' AS table_name, count(*) AS rows FROM \"GameQuest\" UNION ALL SELECT 'GameItem', count(*) FROM \"GameItem\" UNION ALL SELECT 'GameItemSet', count(*) FROM \"GameItemSet\" UNION ALL SELECT 'Monster', count(*) FROM \"Monster\" UNION ALL SELECT 'MonsterStat', count(*) FROM \"MonsterStat\" UNION ALL SELECT 'Dungeon', count(*) FROM \"Dungeon\" UNION ALL SELECT 'DungeonAchievement', count(*) FROM \"DungeonAchievement\" UNION ALL SELECT 'Zone', count(*) FROM \"Zone\" UNION ALL SELECT 'Titan', count(*) FROM \"Titan\" UNION ALL SELECT 'Archimonstre', count(*) FROM \"Archimonstre\";"
    ;;
  volumes)
    [[ -z "${ARG:-}" ]] || deny "volumes ${ARG}"
    sql -c "SELECT relname, n_live_tup AS estimated_rows FROM pg_stat_user_tables WHERE relname IN ('PlayerGuideProgress','PlayerGuideDungeonState','PlayerGuideResourceCheck','PublicRushProgress','PlayerDofusProgress','PlayerDofusQuestProgress') ORDER BY relname;"
    ;;
  *)
    deny "${SSH_ORIGINAL_COMMAND:-<vide>}"
    ;;
esac

log "OK: ${CMD}${ARG:+ $ARG}"
