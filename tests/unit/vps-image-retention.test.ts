/**
 * 🧹 Hygiène VPS — rétention des images GHCR par SHA + alerte disque à 80 %.
 *
 * Constat mesuré le 20/12/2026 : `deploy-cd.sh` télécharge 4 images taguées par
 * SHA à chaque déploiement (`ghcr.io/<owner>/sigilos-{app,worker,ws,discord-bot}-{beta,prod}:<sha7>`)
 * et ne les supprime jamais. `maintenance.sh` ne faisait que `docker image prune`
 * (dangling uniquement) → 31 versions beta accumulées, 59,8 Go d'images, disque à 82 %.
 *
 * Gardes de source (le script VPS n'est pas exécuté dans Vitest) : la rotation
 * nocturne doit rester ciblée, bornée, sans `-f`, et la doc ne doit plus conseiller
 * `docker image prune -a` (qui effacerait aussi `sigilos-caddy:rollback` et `sigilos-ops`).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

const MAINTENANCE = read("scripts/maintenance.sh");
const DOC = read("docs/MAINTENANCE.md");

describe("maintenance.sh — rotation des images GHCR par SHA", () => {
    it("cible uniquement les dépôts GHCR app/worker/ws/discord-bot beta/prod", () => {
        expect(MAINTENANCE).toContain(
            "grep -E '^ghcr\\.io/[a-z0-9_-]+/sigilos-(app|worker|ws|discord-bot)-(beta|prod)$'"
        );
    });

    it("ne retient que les tags SHA7, garde les 3 dernières versions par dépôt", () => {
        expect(MAINTENANCE).toContain('IMAGE_KEEP="${IMAGE_KEEP:-3}"');
        expect(MAINTENANCE).toContain("grep -E '^[0-9a-f]{7}\\|'");
        expect(MAINTENANCE).toContain("sort -t'|' -k2 -r");
        expect(MAINTENANCE).toContain("tail -n +$((IMAGE_KEEP + 1))");
        // `latest` et les tags locaux `sigilos-*` sont hors du filtre SHA7.
        expect(MAINTENANCE).toContain('docker image ls "$repo" --format');
    });

    it("supprime sans `-f` : une image utilisée par un conteneur est conservée", () => {
        expect(MAINTENANCE).toContain('docker rmi "${repo}:${tag}"');
        expect(MAINTENANCE).not.toMatch(/docker rmi\s+(?:-f|--force)\b/);
        expect(MAINTENANCE).toContain("Image conservée (utilisée par un conteneur ?)");
    });

    it("ne fait jamais de prune -a des images (caddy:rollback / ops préservés)", () => {
        expect(MAINTENANCE).not.toMatch(/^\s*docker image prune -a/m);
        expect(MAINTENANCE).not.toMatch(/^\s*docker system prune/m);
        expect(MAINTENANCE).toContain("docker image prune --force");
        expect(MAINTENANCE).toContain("docker builder prune -a --force");
    });

    it("alerte disque à 80 % par défaut, seuil surchargeable", () => {
        expect(MAINTENANCE).toContain('DISK_ALERT_PCT="${DISK_ALERT_PCT:-80}"');
        expect(MAINTENANCE).toContain('if [ "$DISK_USAGE" -gt "$DISK_ALERT_PCT" ]; then');
        expect(MAINTENANCE).not.toMatch(/DISK_USAGE" -gt 85/);
    });
});

describe("docs/MAINTENANCE.md — cohérence du runbook VPS", () => {
    it("documente la rotation IMAGE_KEEP=3 et le seuil 80 %", () => {
        expect(DOC).toContain("IMAGE_KEEP");
        expect(DOC).toContain(">80%");
    });

    it("donne deploy-cd.sh comme rollback recommandé, rollback.sh en historique", () => {
        expect(DOC).toContain("./scripts/deploy-cd.sh beta <sha7>");
        expect(DOC).toContain("Méthode historique");
    });

    it("ne conseille plus docker image prune -a ni docker system prune -a en commande", () => {
        expect(DOC).not.toMatch(/^\s*(?:sudo\s+)?docker image prune -a/m);
        expect(DOC).not.toMatch(/^\s*(?:sudo\s+)?docker system prune/m);
    });
});
