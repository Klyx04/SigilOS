/**
 * 🛡️ Version skew après déploiement — un onglet ouvert sur l'ancienne version
 * continuait ses requêtes RSC/auto-refresh → 404 en boucle sur `/tickets`
 * (constat bêta 20/12/2026 : 404 toutes les ~10 s, exactement le timer de la
 * boîte de réception).
 *
 * Next.js 16 fournit `deploymentId` : les assets portent `?dpl=…`, chaque
 * navigation envoie `x-deployment-id`, et un client dont l'ID diffère du serveur
 * déclenche un rechargement complet au lieu de naviguer/rafraîchir dans le vide.
 * Ce filet verrouille le câblage build → image → CI.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("protection contre le décalage de version (stale tabs)", () => {
    it("next.config déclare `deploymentId` depuis NEXT_DEPLOYMENT_ID", () => {
        const config = read("next.config.ts");
        expect(config).toContain("deploymentId: process.env.NEXT_DEPLOYMENT_ID");
    });

    it("le Dockerfile transmet le build-arg au build Next ET au runner", () => {
        const dockerfile = read("Dockerfile");
        const occurrences = dockerfile.match(/ARG NEXT_DEPLOYMENT_ID/g) ?? [];
        expect(occurrences.length).toBeGreaterThanOrEqual(2);
        const envOccurrences = dockerfile.match(/ENV NEXT_DEPLOYMENT_ID=\$NEXT_DEPLOYMENT_ID/g) ?? [];
        expect(envOccurrences.length).toBeGreaterThanOrEqual(2);
        // L'ARG du builder doit être déclaré avant l'étape de build Next.
        const firstArg = dockerfile.indexOf("ARG NEXT_DEPLOYMENT_ID");
        const build = dockerfile.indexOf("RUN --mount=type=secret,id=sentry_auth_token");
        expect(firstArg).toBeGreaterThan(-1);
        expect(build).toBeGreaterThan(-1);
        expect(firstArg).toBeLessThan(build);
    });

    it("le workflow CI passe le SHA du commit en build-arg", () => {
        const workflow = read(".github/workflows/deploy.yml");
        expect(workflow).toContain('--build-arg NEXT_DEPLOYMENT_ID="${SHA}"');
    });
});
