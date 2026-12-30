import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

/**
 * Non-régression du lot Sigil-Guesser interne / Panthéon :
 * - une seule source HUD + actions de partie (plus de double barre plein écran) ;
 * - lobby extrait en DA Gouache, modes Normal/Spécial expliqués, actions hôte ;
 * - Panthéon avec avatars Discord, badges top 3 et fallback propre ;
 * - aucune dette visuelle interdite dans les nouveaux composants/CSS.
 */

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const MAP = "src/components/worldmap/interactive-map-v2.tsx";
const LOBBY = "src/components/worldmap/GeoguesserSessionLobby.tsx";
const PAGE = "src/app/dashboard/[guildId]/mini-jeux/page.tsx";
const CSS = "src/app/da-wakfu.css";

const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /\p{Extended_Pictographic}/u;

describe("Sigil-Guesser interne — HUD et actions sans superposition ni doublon", () => {
    const map = codeOnly(read(MAP));

    it("supprime le second bloc plein écran fixe qui recouvrait le header", () => {
        expect(map).not.toContain("z-[10001]");
        expect(map).not.toContain("fixed top-4 left-1/2 -translate-x-1/2");
        expect(map).not.toContain("fixed top-4 right-4");
        expect(map).not.toContain("QUITTER LA PARTIE BUTTON - Portaled to Header");
        expect((map.match(/createPortal\(hud, hudTarget\)/g) ?? []).length).toBe(1);
    });

    it("porte HUD et actions dans les ancres uniques du header, avec une seule barre de repli", () => {
        expect(map).toContain("sigil-geoguesser-header-hud");
        expect(map).toContain("sigil-geoguesser-header-actions");
        expect(map).toContain("createPortal(hud, hudTarget)");
        expect(map).toContain("document.getElementById('sigil-geoguesser-header-hud')");
        expect(map).toContain("document.getElementById('sigil-geoguesser-header-actions')");
        // Une seule barre de repli en flux (HUD + actions ensemble), jamais deux overlays fixes.
        expect(map).toMatch(
            /absolute top-4 left-4 right-4[\s\S]{0,900}Quitter la partie/,
        );
        expect((map.match(/pointer-events-auto min-w-0 max-w-full/g) ?? []).length).toBe(1);
        // Un seul listener de join socket (plus de toast en double).
        expect((map.match(/newSocket\.on\("geoguesser:player:joined"/g) ?? []).length).toBe(1);
    });

    it("conserve les ancres/data-tour et Documentation/Tutoriel de la page mini-jeux", () => {
        const page = read(PAGE);
        expect(page).toContain('data-tour="minijeu-header"');
        expect(page).toContain('data-tour="minijeu-board"');
        expect(page).toContain('id="sigil-geoguesser-header-hud"');
        expect(page).toContain('id="sigil-geoguesser-header-actions"');
        expect(page).toContain("ModuleTourReplayButton");
        expect(page).toContain("MiniGamePageShell");
        expect(page).toContain("initialRoomId");
    });
});

describe("Sigil-Guesser interne — lobby Gouache, modes expliqués et actions hôte", () => {
    const lobby = codeOnly(read(LOBBY));

    it("le composant existe, remplace l'ancien overlay et garde le partage serveur", () => {
        expect(existsSync(LOBBY)).toBe(true);
        const map = codeOnly(read(MAP));
        expect(map).toContain("<GeoguesserSessionLobby");
        expect(map).toContain("buildGuesserRoomShareUrl(window.location.origin, guildId, activeSession.id)");
        expect(map).toContain("socket.emit('geoguesser:room:settings', patch)");
        expect(map).toContain("buildGuesserRoomShareUrl");
    });

    it("explique Normal, Spécial, le format multi 2–8 et le solo", () => {
        expect(lobby).toContain("Monde des Douze");
        expect(lobby).toContain("30 s");
        expect(lobby).toContain("multi-mondes");
        expect(lobby).toContain("affiché automatiquement");
        expect(lobby).toContain("pas de recherche dans un menu");
        expect(lobby).toContain("2 à 8 joueurs");
        expect(lobby).toContain("spectateurs muets");
        expect(lobby).toContain("hôte choisit");
        expect(lobby).toContain("Scores et distances calculés côté serveur");
        expect(lobby).toContain("calculés côté serveur");
        expect(lobby).toContain("Solo");
        expect(lobby).toContain("1 joueur");
    });

    it("montre hôte, connexion, lien copiable, attente et réserve le lancement à l'hôte", () => {
        expect(lobby).toContain("Crown");
        expect(lobby).toContain("Hôte");
        expect(lobby).toContain("Connecté · prêt");
        expect(lobby).toContain("Déconnecté");
        expect(lobby).toContain("Copier le lien d'invitation");
        expect(lobby).toContain("navigator.clipboard.writeText");
        expect(lobby).toContain("toast.success");
        expect(lobby).toContain("En attente de joueurs (2 minimum)");
        expect(lobby).toContain("Lancer l'Épreuve");
        expect(lobby).toContain("Dissoudre le salon");
        expect(lobby).toContain("Quitter le salon");
        expect(lobby).toContain("Confirmer la dissolution");
        expect(lobby).toContain("aria-pressed");
        expect(lobby).toContain('role="status"');
        expect(lobby).toContain("MemberAvatar");
        // Le bouton Lancer n'est rendu que si l'utilisateur est hôte ou en solo.
        expect(lobby).toMatch(/canStart\s*\?[\s\S]{0,2000}Lancer l'Épreuve/);
        expect(lobby).toContain("const canStart = isHost || isSoloMode");
        expect(lobby).toContain("disabled={waitingForPlayers}");
    });

    it("respecte la DA Gouache : aucun legacy, aucune couleur en dur, aucun flou/dégradé", () => {
        expect(lobby).toContain('data-da="wakfu"');
        expect(lobby).toContain("da-minijeux-guesser-lobby");
        expect(lobby).toContain("MiniGameButton");
        expect(lobby).toContain("MiniGameChip");
        expect(lobby).not.toMatch(HEX_COLOR);
        expect(lobby).not.toMatch(PALETTE_TAILWIND);
        expect(lobby).not.toMatch(/\b(?:bg|text|border)-(?:success|danger|warning|info)(?:\/|\b)/);
        expect(lobby).not.toMatch(/bg-gradient|backdrop-blur|rounded-(?:2xl|3xl)|shadow-(?:xl|2xl)/);
        expect(lobby).not.toMatch(EMOJI);
        expect(lobby).not.toContain("console.log");
    });

    it("la feuille CSS porte le bloc lobby/sessions tokené, rayons ≤ 12 px et cibles ≥ 44 px", () => {
        const css = read(CSS);
        const start = css.indexOf("Mini-jeux — Sigil-Guesser interne : salon, sessions et Panthéon");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        for (const selector of [
            ".da-minijeux-guesser-lobby",
            ".da-minijeux-guesser-lobby-grid",
            ".da-minijeux-guesser-lobby-mode",
            ".da-minijeux-guesser-lobby-player",
            ".da-minijeux-guesser-session-panel",
            ".da-minijeux-guesser-result-grid",
            ".da-minijeux-guesser-leaderboard-row",
        ]) {
            expect(block, selector).toContain(selector);
        }
        expect(block).toContain("var(--da-");
        expect(block).toContain("min-height: 44px");
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12),
        );
        expect(tooBig).toEqual([]);
    });
});

describe("Sigil-Guesser interne — écrans de session harmonisés", () => {
    const map = read(MAP);
    const resultStart = map.indexOf("Result Screen Full Overlay (Inter-round)");
    const summaryStart = map.indexOf("Final Game Summary Modal");
    const modalsStart = map.indexOf("Global Modals");
    const countdownStart = map.indexOf("Countdown Overlay");

    it("résultat, fin et countdown partagent les classes de session Gouache", () => {
        expect(resultStart).toBeGreaterThan(-1);
        expect(summaryStart).toBeGreaterThan(resultStart);
        expect(modalsStart).toBeGreaterThan(summaryStart);
        expect(countdownStart).toBeGreaterThan(modalsStart);
        const result = map.slice(resultStart, summaryStart);
        const summary = map.slice(summaryStart, modalsStart);
        const countdown = map.slice(countdownStart, countdownStart + 3000);
        expect(result).toContain("da-minijeux-guesser-session-panel");
        expect(result).toContain("da-minijeux-guesser-result-grid");
        expect(result).toContain("Quitter la partie");
        expect(result).not.toContain("bg-gradient-to");
        expect(result).not.toMatch(/rounded-(?:2xl|3xl)|backdrop-blur/);
        expect(summary).toContain("da-minijeux-guesser-summary-actions");
        expect(summary).toContain("Rejouer");
        expect(summary).toContain("Retour au Menu");
        expect(summary).toMatch(/title="Quitter la partie"[\s\S]{0,200}Retour au Menu/);
        expect(summary).not.toContain("bg-gradient-to");
        expect(countdown).toContain("da-minijeux-guesser-countdown-num");
        expect(countdown).toContain("Quitter la partie");
        expect(countdown).not.toContain("bg-gradient-to");
    });
});

describe("Panthéon — avatars Discord et badges top 3", () => {
    const map = codeOnly(read(MAP));

    it("affiche l'avatar réel avec fallback et un badge de rang pour le top 3", () => {
        expect(map).toContain('className="da-minijeux-arena-ladder-row"');
        expect(map).toContain("data-rank={rank <= 3 ? String(rank) : undefined}");
        expect(map).toContain("da-minijeux-arena-avatar");
        expect(map).toContain("src={entry.userAvatar}");
        expect(map).toContain("fallbackClassName=\"da-minijeux-arena-avatar-fallback\"");
        expect(map).toContain("Medal");
        expect(map).toContain("/assets/dofus/game-icons/crown.png");
        expect(map).toContain("Général");
        expect(map).toContain("Mensuel");
        expect(map).toContain("ARENA_GAMES");
        expect(map).toContain("ladderLabel");
        expect(map).toContain("key={`${entry.userId || entry.id || entry.userName || 'rang'}-${index}`}");
    });

    it("la CSS de l'Arène porte avatar/rank top 3 tokenés sans hex ni rayon > 12 px", () => {
        const css = read(CSS);
        const start = css.indexOf("MINI-JEUX — L'ARÈNE DES SIGILS");
        const end = css.indexOf("L'ATELIER DE KERUBIM", start);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = css.slice(start, end);
        expect(block).toContain(".da-minijeux-arena-avatar");
        expect(block).toContain(".da-minijeux-arena-rank[data-rank=\"1\"]");
        expect(block).toContain(".da-minijeux-arena-ladder-row[data-rank=\"1\"]");
        expect(block).toContain("var(--da-");
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12),
        );
        expect(tooBig).toEqual([]);
    });
});
