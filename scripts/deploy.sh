#!/bin/bash

# =============================================================================
# 🚀 SigilOS - Script de Déploiement Unifié (2026) — v2
# =============================================================================
# Usage:
#   ./scripts/deploy.sh prod   -> Déploie la PROD (main)
#   ./scripts/deploy.sh beta   -> Déploie la BETA (dev)
#
# Changements v2 :
#   - FIX : la page maintenance reste active pendant TOUTE la durée du
#           déploiement (build + migrations + seed). Caddy n'est recréé qu'à
#           la FIN, donc le flag n'est plus perdu au moment du recreate.
#   - `prisma db push` RETIRÉ de la PROD (réservé au beta/dev). En prod,
#           seule `migrate deploy` est autorisée — db push peut désynchroniser
#           le schéma BDD de façon irréversible.
#   - Build en mode silencieux (docker compose build -q) : seuls les
#           erreurs et le résumé final sont affichés.
#   - `--wait` sur le up : attend que les conteneurs soient "healthy" avant
#           de continuer (nécessite healthcheck dans docker-compose.prod.yml).
#   - Vérification de santé POST-déploiement via https://…/api/health
#   - Seeding conditionnel : le seed de données de jeu n'est lancé QUE si le
#           hash de prisma/seed-data/game-data.json a changé depuis le dernier
#           déploiement (SEED_ONLY_ON_CHANGE). Le hash est stocké dans
#           .deploy-seed-hash.<target>.
# =============================================================================

# Couleurs + helpers (même style que deploy-cd.sh)
if [[ -t 1 ]]; then
    C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
    C_RED=$'\033[31m';  C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
    C_CYAN=$'\033[36m'
else
    C_RESET=""; C_BOLD=""; C_DIM=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_CYAN=""
fi
info() { printf "${C_CYAN}%s${C_RESET}\n" "$*"; }
ok()   { printf "${C_GREEN}✓ %s${C_RESET}\n" "$*"; }
warn() { printf "${C_YELLOW}⚠  %s${C_RESET}\n" "$*"; }
err()  { printf "${C_RED}✗ %s${C_RESET}\n" "$*" >&2; }
dim()  { printf "${C_DIM}%s${C_RESET}\n" "$*"; }

TARGET=$1

if [ "$TARGET" != "beta" ] && [ "$TARGET" != "prod" ]; then
    echo "Usage: ./scripts/deploy.sh {beta|prod}"
    echo "  beta  -> Déploie la BETA (branche dev)"
    echo "  prod  -> Déploie la PRODUCTION (branche main)"
    exit 1
fi

# Choix du fichier d'environnement
ENV_FILE=".env.prod"
[ "$TARGET" == "beta" ] && ENV_FILE=".env.beta"

info "🚀 Démarrage du déploiement : $TARGET ($ENV_FILE)"

# 1. On s'assure d'être dans le bon dossier
cd "$(dirname "$0")/.."

# 2. Mise à jour du code
info "📦 Récupération du code..."
if [ -d "public/uploads/guides" ]; then
    dim "🧹 Nettoyage temporaire des guides pour éviter les conflits de pull..."
    rm -rf public/uploads/guides
fi
# 🔁 Artefact RÉGÉNÉRÉ au runtime : le siphon (cron `sync-monster-stats` + bouton God) écrit
# `public/game-data/dungeon-monsters.json` À TRAVERS le bind mount compose
# (`~/SigilOS/public/game-data` → `/app/public/game-data`) → ce fichier VERSIONNÉ devient
# « modifié » côté serveur et `git pull` refuse de l'écraser (merge aborted).
# Il est régénéré au prochain tick du cron ⇒ on restaure la version du dépôt avant le pull.
if ! git diff --quiet -- public/game-data/dungeon-monsters.json 2>/dev/null; then
    dim "🧹 Artefact de siphon régénéré (dungeon-monsters.json) → restauration de la version du dépôt..."
    git checkout -- public/game-data/dungeon-monsters.json
fi
# 🔒 Données CURÉES à la main (God). Elles vivent dans un dossier VERSIONNÉ mais sont écrites en
# production À TRAVERS le bind mount (`~/SigilOS/public/game-data` → `/app/public/game-data`) :
#   · `ignored-monsters.json` — monstres retirés (le siphon les saute) ;
#   · `ignored-bounties.json` — avis de recherche supprimés (le siphon les saute).
# C'est la curation du SERVEUR qui fait foi : on la met de côté avant le pull, on la restaure
# après. Sans ça, un pull qui touche ces fichiers annule les exclusions — un avis supprimé
# réapparaît à la passe suivante.
CURATED=(
    "public/game-data/ignored-monsters.json"
    "public/game-data/ignored-bounties.json"
    # Suivies dans le dépôt ET écrites au runtime (suppressions de donjons ; libellés de zone
    # retirés de la carte du monde) : sans ces deux lignes, un déploiement annulait la curation
    # du serveur — même liste que `deploy-cd.sh` (`PRESERVED`), verrouillée par le test de parité.
    "public/game-data/ignored-dungeons.json"
    "public/game-data/hidden-map-zones.json"
)
# 🔁 Médias SUIVIS dont le DÉPÔT est la référence (aucun écrivain au runtime) — même règle
# que `deploy-cd.sh` (classe `REPO_OWNED`, qui porte la mesure complète) : un fichier
# BINAIRE suivi modifié une fois sur le serveur ne converge jamais (le `git pull` refuse de
# l'écraser, et `--autostash` le ré-applique) ⇒ les 25 icônes de succès réécrites par la
# purge du 20/09/2026 restaient « modifiées » à CHAQUE déploiement. On remet la version du
# dépôt avant le pull : l'arbre redevient propre et le pull peut passer.
# ⚠️ Ne pas y mettre `public/game-data/{monsters,dungeons,legendary}` : leurs `.webp` SONT
#    suivis ET réécrits par la galerie God (écriture volontaire côté serveur).
# ⚠️ `public/game-data/achievements` a quitté cette liste le 21/11/2026 : la galerie God y
#    écrit aussi (upload/download) — un ré-upload d'un fichier suivi était écrasé au déploiement.
# Parité des deux listes verrouillée par `tests/unit/deploy-source-sync.test.ts`.
REPO_OWNED=(
    "public/images"
    "public/assets"
    "public/ordres"
    "public/bonus_guilde"
    "public/songes"
    "public/module-dofus"
    "public/banners"
    # 🗺️ Ajoutée le 16/10/2026 (mesure : « M » sur le VPS à chaque déploiement) :
    # note déposée en 2025, **aucun écrivain runtime** (`git grep` : rien dans `src/`
    # ni `scripts/`) ⇒ même règle que les médias ci-dessus, la version du dépôt fait
    # foi. Même liste que `deploy-cd.sh`, verrouillée par le test de parité.
    "public/game-data/worldmap/.routes-2025-api"
)
for _dir in "${REPO_OWNED[@]}"; do
    while IFS= read -r _tracked; do
        [[ -n "$_tracked" ]] || continue
        git cat-file -e "HEAD:$_tracked" 2>/dev/null || continue
        # `git diff` et pas `cmp` : la divergence peut être une divergence de MODE seul
        # (`100644` → `100755`, mesurée le 30/09/2026 sur 11 JSON de `public/game-data`).
        git diff --quiet HEAD -- "$_tracked" 2>/dev/null && continue
        # `git checkout` remet contenu ET mode ; un `>` aurait laissé le `+x` du serveur.
        git checkout -- "$_tracked" 2>/dev/null || warn "🧹 Restauration impossible : $_tracked"
        dim "🧹 Média suivi restauré (contenu + mode du dépôt) : $_tracked"
    done < <(git ls-files -- "$_dir" 2>/dev/null)
done
CURATED_DIR="$(mktemp -d)"
for f in "${CURATED[@]}"; do
    [[ -f "$f" ]] || continue
    git cat-file -e "HEAD:$f" 2>/dev/null || continue
    git diff --quiet HEAD -- "$f" 2>/dev/null && continue
    cp "$f" "$CURATED_DIR/$(basename "$f")"
    git checkout -- "$f" 2>/dev/null || warn "🔒 Mise en conformité impossible : $f"
    dim "🔒 Donnée curée mise de côté : $f"
done
git pull origin "$(git rev-parse --abbrev-ref HEAD)"
for f in "${CURATED[@]}"; do
    CURATED_SRC="$CURATED_DIR/$(basename "$f")"
    [[ -f "$CURATED_SRC" ]] || continue
    cp "$CURATED_SRC" "$f"
    # Inscriptible par l'app (uid 1001 du conteneur) : sinon le God ne peut plus modifier la curation.
    chmod a+rw "$f" 2>/dev/null || warn "  Donnée curée non inscriptible par l'app : $f"
    dim "🔒 Donnée curée restaurée : $f"
done
# Même sans restauration (fichier déjà aligné sur le dépôt), l'app doit pouvoir écrire la curation.
for f in "${CURATED[@]}"; do
    [[ -f "$f" ]] || continue
    chmod a+rw "$f" 2>/dev/null || warn "  Donnée curée non inscriptible par l'app : $f"
done
rm -rf "$CURATED_DIR"

# 3. Mise à jour de l'infrastructure de monitoring (silencieux)
info "📊 Mise à jour de l'infrastructure de monitoring..."
sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" pull -q prometheus node-exporter postgres-exporter
sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" up -d prometheus node-exporter postgres-exporter

# -----------------------------------------------------------------------------
# 🔁 Fonction : seeding conditionnel des données de jeu
# Ne seed QUE si le hash de game-data.json a changé (ou si SEED_ALWAYS=1).
# -----------------------------------------------------------------------------
run_conditional_seed() {
    local APP_SERVICE=$1
    local HASH_FILE=".deploy-seed-hash.${TARGET}"
    local SEED_FILE="prisma/seed-data/game-data.json"

    if [ ! -f "$SEED_FILE" ]; then
        warn "$SEED_FILE introuvable — seed ignoré."
        return
    fi

    local CURRENT_HASH
    CURRENT_HASH="$(sha256sum "$SEED_FILE" | awk '{print $1}')"
    local PREV_HASH=""
    [ -f "$HASH_FILE" ] && PREV_HASH="$(cat "$HASH_FILE")"

    if [ "$SEED_ALWAYS" == "1" ] || [ "$CURRENT_HASH" != "$PREV_HASH" ]; then
        info "🌱 Seeding des données de jeu ${TARGET^^} (données modifiées)..."
        # `--silent` + notifier coupé : sans eux, npm déverse son bandeau de script
        # et sa pub de mise à jour (« npm notice New major version… ») dans la sortie.
        sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec "$APP_SERVICE" \
            sh -c 'NO_UPDATE_NOTIFIER=1 npm_config_update_notifier=false npm run --silent seed:game-data:prod'
        echo "$CURRENT_HASH" > "$HASH_FILE"
        ok "Seed terminé."
    else
        dim "⏭️  Seeding ignoré (game-data.json inchangé depuis le dernier déploiement)."
    fi

    # La documentation vit en base (`DocPage`, éditée via /god/docs) : aucun seed de docs ici.
}

# -----------------------------------------------------------------------------
# 🔖 Fonction : tagger les images avec le SHA git + garder les 5 dernières
# (Permet le rollback en 1 commande via scripts/rollback.sh)
# -----------------------------------------------------------------------------
tag_images_with_sha() {
    local SHA
    SHA="$(git rev-parse --short HEAD)"
    local SUFFIX=$1  # ex: "beta" ou "prod"
    local IMAGES=("app" "worker" "ws" "discord-bot")
    local KEEP=5

    info "🔖 Tagging des images avec le SHA git ($SHA)..."
    for NAME in "${IMAGES[@]}"; do
        local IMG="sigilos-${NAME}-${SUFFIX}"
        sudo docker tag "$IMG:latest" "$IMG:$SHA" 2>/dev/null || true
    done

    # Nettoyage : ne garder que les 5 tags les plus récents (par image)
    for NAME in "${IMAGES[@]}"; do
        local IMG="sigilos-${NAME}-${SUFFIX}"
        # Liste les tags SHA (hors latest), trie par date de création desc, vire les KEEP premiers
        local OLD
        OLD="$(sudo docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' "$IMG" \
            | grep -v ':latest' \
            | sort -k2 -r \
            | tail -n +$((KEEP + 1)) \
            | awk '{print $1}')"
        for TAG in $OLD; do
            sudo docker rmi "$TAG" 2>/dev/null || true
        done
    done
    echo "✅ Images taggées (SHA $SHA) — les $KEEP dernières conservées."
}

# 4. Déploiement selon l'environnement
# =============================================================================
# 🟡 BÊTA
# =============================================================================
if [ "$TARGET" == "beta" ]; then
    CADDY_CONTAINER="sigilos-gateway"

    echo ""
    info "🛠️ Activation de la page maintenance BETA..."
    sudo docker exec "$CADDY_CONTAINER" touch /srv/maintenance-beta-on 2>/dev/null || true

    echo ""
    info "🧪 Construction BÊTA (mode silencieux — erreurs uniquement)..."
    BUILD_LOG="$(mktemp)"
    if ! sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" build -q app-beta worker-beta ws-beta discord-bot-beta >"$BUILD_LOG" 2>&1; then
        err "❌ Build échoué. Dernières lignes :"
        tail -40 "$BUILD_LOG"
        rm -f "$BUILD_LOG"
        # On relève la maintenance pour ne pas laisser la beta down
        sudo docker exec "$CADDY_CONTAINER" rm -f /srv/maintenance-beta-on 2>/dev/null || true
        exit 1
    fi
    rm -f "$BUILD_LOG"
    ok "Build terminé."

    tag_images_with_sha beta

    info "Mise à jour des conteneurs BÊTA (attente healthcheck)..."
    # --wait : ne passe à la suite que quand les services avec healthcheck sont healthy
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" up -d --no-build --wait app-beta worker-beta ws-beta discord-bot-beta

    info "📂 Migration des fichiers vers Private Storage BÊTA..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec app-beta \
        sh -c 'NO_UPDATE_NOTIFIER=1 npm_config_update_notifier=false npm run --silent migrate:uploads'

    info "🧹 Synchronisation des migrations BÊTA..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec app-beta npx --yes prisma@7.9.1 migrate deploy
    # Le `db push` reste en beta pour itérer vite sur le schéma (dev-like)
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec app-beta npx --yes prisma@7.9.1 db push

    run_conditional_seed app-beta

    # Caddy recréé à la FIN avec la nouvelle config.
    # Pendant build + migrations, l'ANCIEN Caddy sert la maintenance (flag actif).
    # Après le recreate, Caddy route vers les nouveaux conteneurs (déjà prêts).
    info "🔄 Recréation du proxy Caddy (nouvelle config)..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" up -d --force-recreate --no-deps caddy

    ok "✅ Désactivation de la page maintenance BETA..."
    sudo docker exec "$CADDY_CONTAINER" rm -f /srv/maintenance-beta-on 2>/dev/null || true

# =============================================================================
# 🔴 PRODUCTION
# =============================================================================
else
    echo ""
    info "🏰 Construction PRODUCTION (mode silencieux)..."
    BUILD_LOG="$(mktemp)"
    if ! sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" build -q app-prod worker-prod ws-prod discord-bot-prod >"$BUILD_LOG" 2>&1; then
        err "❌ Build échoué. Dernières lignes :"
        tail -40 "$BUILD_LOG"
        rm -f "$BUILD_LOG"
        exit 1
    fi
    rm -f "$BUILD_LOG"
    ok "Build terminé."

    tag_images_with_sha prod

    info "Mise à jour des conteneurs PRODUCTION (attente healthcheck)..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" up -d --no-build --wait app-prod worker-prod ws-prod discord-bot-prod

    info "📂 Migration des fichiers vers Private Storage PROD..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec app-prod \
        sh -c 'NO_UPDATE_NOTIFIER=1 npm_config_update_notifier=false npm run --silent migrate:uploads'

    info "🧹 Synchronisation des migrations PRODUCTION..."
    sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" exec app-prod npx --yes prisma@7.9.1 migrate deploy
    # 🛑 `prisma db push` est volontairement ABSENT en prod.
    # Seule `migrate deploy` est autorisée sur une base de production :
    # db push peut désynchroniser le schéma et les migrations de façon
    # irréversible (perte de données, divergence avec l'historique).

    run_conditional_seed app-prod
fi

# 5. Vérification de santé post-déploiement
echo ""
info "🔎 Vérification de la santé post-déploiement..."
if [ "$TARGET" == "beta" ]; then
    HEALTH_URL="https://beta.sigilos.fr/api/health"
else
    HEALTH_URL="https://sigilos.fr/api/health"
fi

HEALTH_HTTP="$(curl -fsS -m 20 -w '\n%{http_code}' "$HEALTH_URL" 2>/dev/null)"
if [ $? -eq 0 ]; then
    HTTP_CODE="$(echo "$HEALTH_HTTP" | tail -1)"
    BODY="$(echo "$HEALTH_HTTP" | head -n -1)"
    ok "$HEALTH_URL → HTTP $HTTP_CODE"
    echo "$BODY" | python3 -m json.tool 2>/dev/null || echo "$BODY"
else
    err "❌ Santé KO : $HEALTH_URL ne répond pas."
    echo "   ⚠️  Les conteneurs viennent d'être mis à jour — à vérifier manuellement."
fi

echo ""
ok "✅ Déploiement $TARGET terminé."

# 6. État des conteneurs
sudo docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" ps