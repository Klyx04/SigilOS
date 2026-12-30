/**
 * Retours user du 29/12/2026 — modale build scrollable, profils iso galerie,
 * et nettoyage 404 court/long.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

import { readPreviewSources } from "./preview-sources";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("modale build — scroll unique (Build / Sorts / Équipement)", () => {
    const preview = readPreviewSources();
    it("la modale est une colonne flex plafonnée avec un corps défilant", () => {
        expect(preview).toContain('"flex max-h-[96dvh] w-[96vw] max-w-[1600px] flex-col overflow-hidden');
        expect(preview).toContain("min-h-0 flex-1 flex-col gap-6 overflow-y-auto");
        // Plus d'`overflow-y-auto` sur la coque `.da-modal` (écrasé par `overflow:hidden` hors @layer).
        expect(preview).not.toContain("max-h-[96vh] bg-background border-border p-0 overflow-y-auto");
    });
});

describe("profils — Stuff et Skins iso avec la galerie de guilde", () => {
    const builds = read("src/components/profile/builds-card.tsx");
    const skins = read("src/components/profile/skin-library.tsx");
    const galleryPage = read("src/app/dashboard/[guildId]/galerie-stuff/page.tsx");
    const profilePage = read("src/app/dashboard/[guildId]/profile/page.tsx");
    const memberPage = read("src/app/dashboard/[guildId]/members/[slug]/page.tsx");

    it("la carte build du profil est la carte de galerie et la modale est partagée", () => {
        expect(builds).toContain("GalleryBuildCard");
        expect(builds).toContain("DofusbookPreview");
        expect(builds).toContain("modalOnly");
        expect(builds).toContain("modalGouache");
        expect(builds).not.toContain("handleCopyLink"); // plus d'ancienne barre hover non iso
    });

    it("la bibliothèque de skins du profil utilise la carte et la modale de la galerie", () => {
        expect(skins).toContain("GallerySkinCard");
        expect(skins).toContain("GallerySkinModal");
        expect(skins).not.toContain("google.com/s2/favicons");
        expect(skins).not.toContain("Classe (sans tenue)");
        expect(skins).toContain("/assets/brands/barbofus.png");
    });

    it("les cartes de galerie reçoivent leurs styles sur les pages profil (data-da + da-galerie-page)", () => {
        expect(galleryPage).toContain("da-galerie-page");
        expect(profilePage).toMatch(/DA_DASHBOARD_SCOPE\} className="[^"]*da-profil-page[^"]*da-galerie-page/);
        expect(memberPage).toMatch(/DA_DASHBOARD_SCOPE\} className="[^"]*da-profil-page[^"]*da-galerie-page/);
    });
});

describe("nettoyage 404 — liens courts et longs", () => {
    const worker = read("src/workers/stuff-refresh-worker.ts");
    const actions = read("src/server/actions/gallery-actions.ts");
    const bake = read("src/lib/dofusbook-client-bake.ts");

    it("le bake 404 supprime le build (galerie + profils) sans attendre le worker", () => {
        expect(bake).toContain("pruneDeadDofusbookBuild(guildId, buildUrl)");
        expect(actions).toContain("export async function pruneDeadDofusbookBuild");
        expect(actions).toContain("rateLimit(`gallery-prune-404:");
        expect(actions).toContain("db.galleryBuild.deleteMany");
        expect(actions).toContain("dofusBookLinks");
    });

    it("le worker résout les liens courts avant le relais et supprime sur 404/410", () => {
        expect(worker).toContain("resolveRefreshBuildId(build)");
        expect(worker).toContain("fetchDofusbookRawFromRelay(dofusbookId)");
        expect(read("src/lib/dofusbook-relay.ts")).toContain("response.status === 404 || response.status === 410");
    });

    it("la suppression 404 est fail-closed : un 403/5xx ou un signal client ne suffit pas", () => {
        const start = actions.indexOf("export async function pruneDeadDofusbookBuild");
        const next = actions.indexOf("export async function", start + 10);
        const body = actions.slice(start, next === -1 ? undefined : next);
        expect(body).toContain("if (relay.ok) return { success: true, data: { removed: false } }");
        expect(body).toContain("const confirmedDead = !relay.ok && relay.notFound === true;");
        expect(body).toContain("if (!confirmedDead && !isAdmin) return { success: true, data: { removed: false } }");
        expect(body).toContain("const isAdmin = Boolean(user.isAdmin || user.isSuperAdmin);");
        expect(body).not.toContain("isOwner");
        expect(body).toContain("removeGalleryBuildFromGuild(guildConfig.id, url)");
        expect(body).toContain("revalidateGallerySurfaces(parsed.data.guildId)");
        const helperStart = actions.indexOf("async function removeGalleryBuildFromGuild");
        const helperEnd = actions.indexOf("function revalidateGallerySurfaces");
        const helper = actions.slice(helperStart, helperEnd);
        expect(helper).toContain("where: { guildId: guildInternalId, id: { in:");
        expect(helper).toContain("where: { id: profile.id, guildId: guildInternalId }");
        expect(actions).toContain('revalidatePath(`/dashboard/${guildId}/members/[slug]`, "page")');
    });

    it("le refresh manuel d'un skin vérifie le propriétaire (isolation profil)", () => {
        const skinActions = read("src/server/actions/skin-actions.ts");
        expect(skinActions).toContain("where: { id: existingSkinId, profileId: ctx.profileId }");
    });

    it("un admin peut supprimer manuellement un build (fallback quand le WAF Dofusbook bloque)", () => {
        expect(actions).toContain("export async function adminDeleteGalleryBuild");
        expect(actions).toContain("!user.isAdmin && !user.isSuperAdmin");
        expect(actions).toContain("gallery-admin-delete:");
        expect(actions).toContain("removeGalleryBuildFromGuild(guildConfig.id, url)");
        const galleryPage = read("src/app/dashboard/[guildId]/galerie-stuff/page.tsx");
        expect(galleryPage).toContain("isAdmin={Boolean(user.isAdmin || user.isSuperAdmin)}");
        const client = read("src/app/dashboard/[guildId]/galerie-stuff/gallery-client.tsx");
        expect(client).toContain("adminDeleteGalleryBuild");
        expect(client).toContain("onDelete={isAdmin ? () => void handleAdminDelete(build) : undefined}");
    });
});
