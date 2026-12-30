import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
    BOMB_CONFIG_BOUNDS,
    BOMB_CONFIG_DEBOUNCE_MS,
    BOMB_CONFIG_DISCRETE_DELAY_MS,
    bombConfigsEqual,
    createBombConfigCoalescer,
    mergeBombConfig,
    type BombRoomConfig,
} from "@/lib/bomb-config";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const BASE_CONFIG: BombRoomConfig = {
    startingLives: 3,
    turnTime: 12,
    dictionaryMode: "dofus",
    syllableDifficulty: "medium",
    minWordLength: 1,
    isSoloMode: false,
    minTurnDuration: 2,
    suddenDeathEnabled: true,
    suddenDeathExchanges: 12,
};

afterEach(() => {
    vi.useRealTimers();
});

describe("Sigil-Bomb — file de coalescence des réglages (client)", () => {
    it("fusionne un glissement continu en un seul emit après le debounce", () => {
        vi.useFakeTimers();
        const emit = vi.fn();
        const queue = createBombConfigCoalescer({ emit });

        for (let lives = 4; lives <= 9; lives++) {
            queue.queue({ startingLives: lives });
            vi.advanceTimersByTime(40);
        }
        expect(emit).not.toHaveBeenCalled();

        // Un autre slider pendant la même rafale rejoint le patch en attente.
        queue.queue({ turnTime: 18 });
        vi.advanceTimersByTime(BOMB_CONFIG_DEBOUNCE_MS - 1);
        expect(emit).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);

        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith({ startingLives: 9, turnTime: 18 });
        expect(queue.hasPending()).toBe(false);
    });

    it("flush envoie immédiatement le patch en attente, une seule fois", () => {
        vi.useFakeTimers();
        const emit = vi.fn();
        const queue = createBombConfigCoalescer({ emit });

        queue.queue({ startingLives: 5 });
        queue.flush();
        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith({ startingLives: 5 });

        queue.flush();
        vi.advanceTimersByTime(1_000);
        expect(emit).toHaveBeenCalledTimes(1);
    });

    it("fusionne les clics discrets avec un délai minimal sans repousser un timer plus proche", () => {
        vi.useFakeTimers();
        const emit = vi.fn();
        const queue = createBombConfigCoalescer({ emit });

        queue.queueDiscrete({ syllableDifficulty: "hard" });
        vi.advanceTimersByTime(40);
        queue.queueDiscrete({ dictionaryMode: "fr" });
        expect(emit).not.toHaveBeenCalled();

        vi.advanceTimersByTime(BOMB_CONFIG_DISCRETE_DELAY_MS - 40);
        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith({ syllableDifficulty: "hard", dictionaryMode: "fr" });
    });

    it("un clic discret pendant un debounce de slider rapproche l'émission", () => {
        vi.useFakeTimers();
        const emit = vi.fn();
        const queue = createBombConfigCoalescer({ emit });

        queue.queue({ turnTime: 20 });
        vi.advanceTimersByTime(50);
        queue.queueDiscrete({ suddenDeathEnabled: false });
        vi.advanceTimersByTime(BOMB_CONFIG_DISCRETE_DELAY_MS);
        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith({ turnTime: 20, suddenDeathEnabled: false });
    });

    it("dispose annule le timer et jette le patch en attente", () => {
        vi.useFakeTimers();
        const emit = vi.fn();
        const queue = createBombConfigCoalescer({ emit });

        queue.queue({ startingLives: 7 });
        queue.dispose();
        vi.advanceTimersByTime(1_000);
        expect(emit).not.toHaveBeenCalled();
        expect(queue.hasPending()).toBe(false);
    });

    it("fusionne et compare une configuration de salon sans muter l'original", () => {
        const merged = mergeBombConfig(BASE_CONFIG, { turnTime: 20, isSoloMode: true });
        expect(merged).toEqual({ ...BASE_CONFIG, turnTime: 20, isSoloMode: true });
        expect(BASE_CONFIG.turnTime).toBe(12);
        expect(bombConfigsEqual(BASE_CONFIG, { ...BASE_CONFIG })).toBe(true);
        expect(bombConfigsEqual(BASE_CONFIG, merged)).toBe(false);
        expect(bombConfigsEqual(null, BASE_CONFIG)).toBe(false);
    });

    it("les bornes UI restent dans les bornes serveur", () => {
        expect(BOMB_CONFIG_BOUNDS.startingLives.min).toBeGreaterThanOrEqual(1);
        expect(BOMB_CONFIG_BOUNDS.startingLives.max).toBeLessThanOrEqual(9);
        expect(BOMB_CONFIG_BOUNDS.turnTime).toEqual({ min: 5, max: 25 });
        expect(BOMB_CONFIG_BOUNDS.minTurnDuration).toEqual({ min: 1, max: 10 });
        expect(BOMB_CONFIG_BOUNDS.suddenDeathExchanges).toEqual({ min: 5, max: 40 });
    });
});

describe("Sigil-Bomb — client de réglages : pas de spam serveur", () => {
    const rawBomb = read("src/components/bomb/BombGame.tsx");
    const bomb = codeOnly(rawBomb);

    it("passe par la file coalescée et n'émet jamais update-config depuis un onChange", () => {
        expect(bomb).toContain("createBombConfigCoalescer");
        expect(bomb.match(/"bomb:update-config"/g) ?? []).toHaveLength(1);
        expect(bomb).not.toContain("handleUpdateConfig");
        expect(bomb).toContain("applyConfigPatch");
        expect(bomb).toContain("queueDiscrete");
        expect(bomb).toContain("flushConfig");
        expect(bomb).toContain("configCoalescerRef");
        expect(bomb).toContain("bombConfigsEqual");
        expect(bomb).toContain("!configInteractingRef.current");
        expect(bomb).toContain("!configCoalescerRef.current?.hasPending()");

        // Les sliders branchés sur la file + flush sur pointerup / keyup / blur.
        expect(bomb).toContain("configSliderInteraction");
        for (const handler of ["onPointerUp", "onKeyUp", "onBlur", "onPointerDown", "onKeyDown"]) {
            expect(bomb, handler).toContain(handler);
        }
        expect(bomb).toMatch(/flushConfig\(\);\s*socketRef\.current\?\.emit\("bomb:start-game"\)/);
        expect(bomb).toContain("closeOptionsModal");
    });

    it("la modale Audio reste locale (localStorage) et n'appelle pas le serveur", () => {
        const audioStart = rawBomb.indexOf("{/* --- AUDIO SETTINGS MODAL --- */}");
        expect(audioStart).toBeGreaterThan(-1);
        const audio = codeOnly(rawBomb.slice(audioStart));
        expect(audio).not.toContain("bomb:update-config");
        expect(audio).not.toContain("applyConfigPatch");
        expect(audio).not.toContain("socket");
        expect(bomb).toContain("bomb_master_volume");
        expect(bomb).toContain("bomb_tick_volume");
        expect(audio).toContain("setMasterVolume");
        expect(audio).toContain("setTickVolume");
        expect(audio).toContain("aria-valuetext");
    });

    it("expose une modale de configuration Gouache (en-tête, planches, aide, a11y)", () => {
        const optionsStart = rawBomb.indexOf("{/* --- CONFIGURATION MODAL (Host Only) --- */}");
        const audioStart = rawBomb.indexOf("{/* --- AUDIO SETTINGS MODAL --- */}");
        const options = codeOnly(rawBomb.slice(optionsStart, audioStart));
        expect(options).toContain("className=\"da-minijeux-dialog-settings\"");
        expect(options).toContain("<MiniGameHeader");
        expect(options).toContain("da-minijeux-settings-panel");
        expect(options).toContain("da-minijeux-settings-help");
        expect(options).toContain("da-minijeux-range-scale");
        expect(options).toContain("aria-valuetext");
        expect(options).toContain("aria-describedby");
        expect(options).toContain("role=\"group\"");
        expect(options).toContain("aria-pressed");
        expect(options).toContain("descriptionId=\"bomb-options-desc\"");
        expect(options).toContain("closeOptionsModal");
        for (const id of [
            "bomb-starting-lives",
            "bomb-turn-time",
            "bomb-min-turn",
            "bomb-sudden-exchanges",
        ]) {
            expect(options, id).toContain(`htmlFor="${id}"`);
            expect(options, id).toContain(`id="${id}"`);
        }
        expect(options).toContain("BOMB_CONFIG_BOUNDS.startingLives.min");
        expect(options).toContain("BOMB_CONFIG_BOUNDS.turnTime.max");
    });
});

describe("Sigil-Bomb — styles Gouache de la modale de réglages", () => {
    const css = read("src/app/da-wakfu.css");
    const start = css.indexOf("Modale de réglages Sigil-Bomb");
    const end = css.indexOf(".da-minijeux-tutor-grid", start);
    const block = start > -1 && end > start ? css.slice(start, end) : "";

    it("bloc présent, tokené, sans dette visuelle ni rayon > 12 px", () => {
        expect(block.length).toBeGreaterThan(200);
        expect(block).toContain(".da-minijeux-dialog-settings");
        expect(block).toContain(".da-minijeux-settings-panel");
        expect(block).toContain(".da-minijeux-settings-help");
        expect(block).toContain(".da-minijeux-range-scale");
        expect(block).toContain("var(--da-amber)");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(block).not.toContain("gradient(");
        expect(block).not.toMatch(/backdrop-filter:\s*(?!none)/);
        expect(block).not.toContain("blur(");
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12),
        );
        expect(tooBig).toEqual([]);
    });

    it("les contrôles (sliders, switches, choix) ne sont plus les contrôles verts génériques", () => {
        const rangeBlock = css.slice(
            css.indexOf("[data-da=\"wakfu\"] .da-minijeux-range {"),
            css.indexOf("[data-da=\"wakfu\"] .da-minijeux-range:focus-visible"),
        );
        expect(rangeBlock).toContain("height: 44px");
        expect(rangeBlock).toContain("var(--da-amber)");
        expect(rangeBlock).not.toContain("var(--da-acc)");

        const switchBlock = css.slice(
            css.indexOf("[data-da=\"wakfu\"] .da-minijeux-switch {"),
            css.indexOf("/* ── Lobby, salons, contrôleurs"),
        );
        expect(switchBlock).toContain("var(--da-amber)");
        expect(switchBlock).not.toContain("var(--da-acc)");
        expect(switchBlock).toContain("inset: -6px");

        const choiceBlock = css.slice(
            css.indexOf("[data-da=\"wakfu\"] .da-minijeux-choice {"),
            css.indexOf("[data-da=\"wakfu\"] .da-minijeux-tutor-grid"),
        );
        expect(choiceBlock).toContain("min-height: 44px");
        expect(choiceBlock).toContain("var(--da-amber)");
        expect(choiceBlock).not.toContain("var(--da-acc)");
    });
});
