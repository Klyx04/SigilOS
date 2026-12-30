import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Garde de la passerelle d'ops bêta pour agent (`scripts/ops/agent-gateway.sh`) et du
 * déploiement sans mot de passe admin (`scripts/deploy-cd.sh`).
 *
 * Le contrat : commande forcée SSH sans shell, verbes fermés, bêta uniquement, CI verte
 * exigée avant `deploy-beta`, journalisation, et Docker sans `sudo` quand le groupe est là.
 */
const GATEWAY = readFileSync("scripts/ops/agent-gateway.sh", "utf8");
const VPS = readFileSync("scripts/ops/vps.sh", "utf8");
const DEPLOY = readFileSync("scripts/deploy-cd.sh", "utf8");

describe("passerelle ops bêta — surface fermée", () => {
    it("lit la commande SSH forcée sans l'exécuter comme shell", () => {
        expect(GATEWAY).toContain("SSH_ORIGINAL_COMMAND");
        expect(GATEWAY).toContain("read -r -a ARGS");
        expect(GATEWAY).not.toMatch(/\beval\b/);
    });

    it("n'accepte que les verbes bêta listés et refuse le reste (prod incluse)", () => {
        for (const verb of ["status", "list-beta", "deploy-beta", "dump", "verify", "class-watch", "rush-fix-added", "rush-audit", "game-reconcile"]) {
            expect(GATEWAY).toMatch(new RegExp(`^\\s*${verb}\\)`, "m"));
        }
        expect(GATEWAY).not.toMatch(/^\s*prod\)/m);
        expect(GATEWAY).toContain("die \"verbe inconnu");
        expect(GATEWAY).toContain("BETA_URL=\"https://beta.sigilos.fr\"");
    });

    it("expose rush-fix-added en dry-run par défaut et --apply seulement, sur la bêta", () => {
        expect(GATEWAY).toContain('run_logged "rush-fix-added beta" ./scripts/ops/vps.sh rush-fix-added beta');
        expect(GATEWAY).toContain('run_logged "rush-fix-added beta --apply" ./scripts/ops/vps.sh rush-fix-added beta --apply');
        expect(GATEWAY).toContain('die "option inconnue pour rush-fix-added');
        const body = GATEWAY.slice(
            GATEWAY.indexOf("rush-fix-added)"),
            GATEWAY.indexOf("help|--help|-h)")
        );
        expect(body).toContain('[[ -z "$ARG2" ]]');
        expect(body).not.toContain("prod");
    });

    it("expose rush-audit en dry-run par défaut et --apply seulement, sur la bêta", () => {
        expect(GATEWAY).toContain('run_logged "rush-audit beta" ./scripts/ops/vps.sh rush-audit beta');
        expect(GATEWAY).toContain('run_logged "rush-audit beta --apply" ./scripts/ops/vps.sh rush-audit beta --apply');
        expect(GATEWAY).toContain('die "option inconnue pour rush-audit');
        const body = GATEWAY.slice(
            GATEWAY.indexOf("rush-audit)"),
            GATEWAY.indexOf("help|--help|-h)")
        );
        expect(body).toContain('[[ -z "$ARG2" ]]');
        expect(body).not.toContain("prod");
        expect(VPS).toMatch(/^\s*rush-audit\)/m);
        expect(VPS).toContain("npx -y tsx scripts/fix-rush-sylvestre-audit.ts --apply");
        expect(VPS).toMatch(/npx -y tsx scripts\/fix-rush-sylvestre-audit\.ts\s/);
        expect(VPS).toContain('trace "rush-audit $env $mode"');
    });

    it("expose game-reconcile en dry-run par défaut, --apply seul et passes bornées (bêta)", () => {
        expect(GATEWAY).toContain('run_logged "game-reconcile beta" ./scripts/ops/vps.sh game-reconcile beta');
        expect(GATEWAY).toContain(
            'run_logged "game-reconcile beta --apply ${pass}" ./scripts/ops/vps.sh game-reconcile beta --apply "${pass}"',
        );
        expect(GATEWAY).toContain('die "option inconnue pour game-reconcile');
        expect(GATEWAY).toContain('die "passe inconnue pour game-reconcile');
        const body = GATEWAY.slice(
            GATEWAY.indexOf("game-reconcile)"),
            GATEWAY.indexOf("help|--help|-h)"),
        );
        expect(body).toContain("a|b|c|d|e|f|all");
        expect(body).not.toContain("prod");
        expect(VPS).toMatch(/^\s*game-reconcile\)/m);
        expect(VPS).toContain('[[ "$env" == "beta" ]] || die "game-reconcile : bêta uniquement"');
        expect(VPS).toContain("npx -y tsx scripts/reconcile-game-data.ts --apply");
        expect(VPS).toContain("npx -y tsx scripts/reconcile-game-data.ts \"$pass\"");
        expect(VPS).toContain('trace "game-reconcile $env $mode $pass"');
    });

    it("rejette les métacaractères et borne les arguments", () => {
        expect(GATEWAY).toContain("[^[:alnum:]._[:space:]-]");
        expect(GATEWAY).toContain("caractère interdit");
        expect(GATEWAY).toContain("[[ \"${#ARGS[@]}\" -le 3 ]]");
        expect(GATEWAY).toContain("^[0-9a-f]{7}$");
    });

    it("exige un commit sur origin/dev et une CI Verify & Build verte avant deploy-beta", () => {
        expect(GATEWAY).toContain("merge-base --is-ancestor");
        expect(GATEWAY).toContain("check-runs");
        expect(GATEWAY).toContain('r.get("conclusion") == "success"');
        expect(GATEWAY).toContain("CI « Verify & Build » non verte");
        expect(GATEWAY).toContain("./scripts/deploy-cd.sh beta \"${ARG1}\"");
    });

    it("journalise chaque demande et ne journalise aucun secret", () => {
        expect(GATEWAY).toContain("agent-ops.log");
        expect(GATEWAY).toContain("log_line \"START");
        expect(GATEWAY).toContain("log_line \"END");
        expect(GATEWAY).not.toContain("log_line \"${GHCR_TOKEN");
    });

    it("enchaîne les verbes composés (deploy-beta, verify) sans quitter au premier", () => {
        const runLogged = GATEWAY.slice(GATEWAY.indexOf("run_logged()"));
        expect(runLogged.slice(0, 300)).toContain('return "$rc"');
        expect(runLogged.slice(0, 300)).not.toContain('exit "$rc"');
    });

    it("lit GHCR_TOKEN dans un fichier 600 sans exécuter son contenu", () => {
        expect(GATEWAY).toContain("agent-ops.env");
        expect(GATEWAY).toContain("600|400");
        expect(GATEWAY).toContain("GHCR_TOKEN|GHCR_USER|GHCR_TOKEN_EXPIRY");
        expect(GATEWAY).not.toContain("source \"$ENV_FILE\"");
    });
});

describe("deploy-cd.sh — Docker sans mot de passe admin", () => {
    it("détecte docker direct, puis sudo -n, puis sudo en repli", () => {
        expect(DEPLOY).toContain("_detect_docker()");
        expect(DEPLOY).toContain("DOCKER_MODE=\"direct\"");
        expect(DEPLOY).toContain("DOCKER_MODE=\"sudo-n\"");
        expect(DEPLOY).toContain("DOCKER_MODE=\"sudo\"");
        expect(DEPLOY).toContain("sudo -n docker info");
    });

    it("garde les appels en `docker …` et ne code plus sudo docker qu'en repli", () => {
        // Seule la branche de repli de la fonction `docker()` garde `sudo docker`.
        expect((DEPLOY.match(/sudo docker/g) ?? []).length).toBe(1);
        expect(DEPLOY).toContain("command docker \"$@\"");
        expect((DEPLOY.match(/^[^#\n]*\bdocker (?:compose|pull|buildx|manifest|image|login|ps|exec|cp|tag)/gm) ?? []).length).toBeGreaterThan(20);
    });
});
