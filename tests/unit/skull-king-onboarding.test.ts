// @vitest-environment jsdom
import React, { useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    SKULL_KING_ONBOARDING_CONCEPT_COUNT,
    SKULL_KING_ONBOARDING_CONCEPTS,
    SKULL_KING_ONBOARDING_STORAGE_PREFIX,
    listSkullKingAdvancedConcepts,
    normalizeSkullKingOnboardingPlayerKey,
    readSkullKingOnboardingSeen,
    requiresSkullKingOnboardingWarning,
    resolveSkullKingPresetId,
    shouldShowSkullKingAdvancedReminder,
    skullKingOnboardingStorageKey,
    writeSkullKingOnboardingSeen,
    type SkullKingOnboardingStorage,
} from "@/lib/games/skull-king/onboarding";
import {
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
} from "@/lib/games/skull-king/lobby-copy";
import { SKULL_KING_PRESETS } from "@/lib/games/skull-king/protocol";
import type {
    SkullKingLobbyPlayerMessage,
    SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import type { SkullKingConfig } from "@/lib/games/skull-king/types";
import {
    SkullKingOnboardingDialog,
    useSkullKingOnboarding,
} from "@/components/games/skull-king/SkullKingOnboarding";
import {
    SkullKingLobbyRoom,
    SkullKingRoomBrowser,
} from "@/components/games/skull-king/SkullKingLobby";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;

const CLASSIC_CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function presetConfig(id: "classique" | "capitaine" | "legende"): SkullKingConfig {
    const preset = SKULL_KING_PRESETS.find((item) => item.id === id);
    if (!preset) throw new Error(`Preset introuvable : ${id}`);
    return { ...preset.config };
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mount(element: React.ReactElement) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container);
    act(() => {
        root.render(element);
    });
    return container;
}

function click(element: Element) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function pressEscape() {
    act(() => {
        document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
    });
}

function buttonByText(container: ParentNode, text: string): HTMLButtonElement {
    const find = (scope: ParentNode) =>
        Array.from(scope.querySelectorAll("button")).find(
            (item) => item.textContent?.trim() === text,
        );
    const button = find(container) ?? find(document);
    if (!button) throw new Error(`Bouton introuvable : ${text}`);
    return button;
}

function buttonByLabel(container: ParentNode, label: string): HTMLButtonElement {
    const find = (scope: ParentNode) =>
        Array.from(scope.querySelectorAll("button")).find(
            (item) => item.getAttribute("aria-label") === label,
        );
    const button = find(container) ?? find(document);
    if (!button) throw new Error(`Bouton introuvable : ${label}`);
    return button;
}

function samplePlayers(): SkullKingLobbyPlayerMessage[] {
    return [
        {
            id: "u-host",
            name: "Capitaine",
            avatar: null,
            isBot: false,
            botLevel: null,
            ready: true,
            connected: true,
            isHost: true,
            absent: false,
            left: false,
        },
        {
            id: "u-guest",
            name: "Mousse",
            avatar: null,
            isBot: false,
            botLevel: null,
            ready: true,
            connected: true,
            isHost: false,
            absent: false,
            left: false,
        },
    ];
}

function sampleLobbyState(isHost: boolean, config: SkullKingConfig): SkullKingStateMessage {
    const hostId = "u-host";
    const guestId = "u-guest";
    return {
        roomId: "SK-ONBOARD",
        status: "LOBBY",
        view: null,
        lobby: {
            hostUserId: hostId,
            players: samplePlayers(),
            spectators: 0,
            config: { ...config },
            tempo: "normal",
            maxPlayers: 8,
            canStart: true,
            you: {
                userId: isHost ? hostId : guestId,
                isHost,
                isSpectator: false,
                playerId: isHost ? hostId : guestId,
                ready: true,
            },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
    };
}

function LobbyHarness({
    isHost,
    initialConfig = CLASSIC_CONFIG,
}: {
    isHost: boolean;
    initialConfig?: SkullKingConfig;
}) {
    const [config, setConfig] = useState<SkullKingConfig>({ ...initialConfig });
    return React.createElement(SkullKingLobbyRoom, {
        state: sampleLobbyState(isHost, config),
        guildId: "g-1",
        busy: false,
        copied: false,
        linkCopied: false,
        onCopyCode: () => undefined,
        onCopyLink: () => undefined,
        onConfigUpdate: (partial: Partial<SkullKingConfig>) =>
            setConfig((previous) => ({ ...previous, ...partial })),
        onTempoChange: () => undefined,
        onReady: () => undefined,
        onAddBot: () => undefined,
        onRemoveBot: () => undefined,
        onKick: () => undefined,
        onStart: () => undefined,
        onLeave: () => undefined,
    });
}

function HookHarness({ playerKey }: { playerKey?: string | null }) {
    const onboarding = useSkullKingOnboarding(playerKey);
    return React.createElement(
        "div",
        null,
        React.createElement(
            "button",
            { type: "button", onClick: onboarding.openOnboarding },
            "Ouvrir test",
        ),
        React.createElement(
            "button",
            { type: "button", onClick: onboarding.markSeen },
            "Marquer test",
        ),
        React.createElement("span", { "data-testid": "seen" }, String(onboarding.seen)),
        React.createElement(SkullKingOnboardingDialog, {
            open: onboarding.open,
            onClose: onboarding.closeOnboarding,
            onComplete: onboarding.markSeen,
        }),
    );
}

beforeEach(() => {
    window.localStorage.clear();
});

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    window.localStorage.clear();
});

describe("Le Roi des Crânes — module de découverte", () => {
    it("expose exactement 5 concepts courts, complets et sans emoji ni HTML", () => {
        expect(SKULL_KING_ONBOARDING_CONCEPT_COUNT).toBe(5);
        expect(SKULL_KING_ONBOARDING_CONCEPTS).toHaveLength(5);
        expect(SKULL_KING_ONBOARDING_CONCEPTS.map((concept) => concept.id)).toEqual([
            "pli-couleur",
            "mise-score",
            "cartes-speciales",
            "cartes-avancees",
            "modes-avances",
        ]);
        for (const concept of SKULL_KING_ONBOARDING_CONCEPTS) {
            expect(concept.kicker.trim().length).toBeGreaterThan(0);
            expect(concept.title.trim().length).toBeGreaterThan(0);
            expect(concept.summary.trim().length).toBeGreaterThan(20);
            expect(concept.example.trim().length).toBeGreaterThan(20);
            expect(concept.keyPoints.length).toBeGreaterThan(0);
            for (const point of concept.keyPoints) expect(point.trim().length).toBeGreaterThan(10);
        }
        const allText = JSON.stringify(SKULL_KING_ONBOARDING_CONCEPTS);
        expect(allText).not.toMatch(EMOJI);
        expect(allText).not.toMatch(/<[a-z][^>]*>/i);
        for (const needle of [
            "couleur demandée",
            "atout",
            "mise",
            "20 points par pli",
            "Pirate",
            "Sirène",
            "Chouque",
            "0/14",
            "Tigrokoko",
            "Tortue Colossale de Moon",
            "Baleine de Moon",
            "Œuf de Kokoko",
            "pouvoirs",
            "Rascal",
            "Cannonball",
            "légendaires",
        ]) {
            expect(allText.toLowerCase(), needle).toContain(needle.toLowerCase());
        }
    });

    it("réutilise les textes de lobby-copy pour les règles complètes", () => {
        const byId = new Map(
            SKULL_KING_ONBOARDING_CONCEPTS.map((concept) => [concept.id, concept]),
        );
        expect(byId.get("mise-score")?.details).toContain(SKULL_KING_SCORING_COPY.classic.help);
        expect(byId.get("cartes-avancees")?.details).toContain(
            SKULL_KING_OPTION_COPY.includeAdvanced.help,
        );
        const advanced = byId.get("modes-avances")?.details ?? [];
        expect(advanced).toContain(SKULL_KING_OPTION_COPY.piratePowers.help);
        expect(advanced).toContain(SKULL_KING_SCORING_COPY.rascal.help);
        expect(advanced).toContain(SKULL_KING_OPTION_COPY.cannonball.help);
        expect(advanced).toContain(SKULL_KING_OPTION_COPY.includeExtension.help);
    });

    it("détecte les concepts avancés de chaque preset et de chaque option", () => {
        expect(listSkullKingAdvancedConcepts(CLASSIC_CONFIG)).toEqual([]);
        expect(requiresSkullKingOnboardingWarning(CLASSIC_CONFIG)).toBe(false);

        expect(listSkullKingAdvancedConcepts(presetConfig("classique"))).toEqual([]);
        expect(listSkullKingAdvancedConcepts(presetConfig("capitaine")).map((c) => c.id)).toEqual([
            "includeAdvanced",
            "piratePowers",
        ]);
        expect(listSkullKingAdvancedConcepts(presetConfig("legende")).map((c) => c.id)).toEqual([
            "includeAdvanced",
            "includeExtension",
            "piratePowers",
        ]);

        expect(
            listSkullKingAdvancedConcepts({ ...CLASSIC_CONFIG, includeAdvanced: true }).map(
                (c) => c.id,
            ),
        ).toEqual(["includeAdvanced"]);
        expect(
            listSkullKingAdvancedConcepts({
                ...CLASSIC_CONFIG,
                includeExtension: true,
            }).map((c) => c.id),
        ).toEqual(["includeAdvanced", "includeExtension"]);
        expect(
            listSkullKingAdvancedConcepts({ ...CLASSIC_CONFIG, piratePowers: true }).map(
                (c) => c.id,
            ),
        ).toEqual(["piratePowers"]);
        expect(
            listSkullKingAdvancedConcepts({ ...CLASSIC_CONFIG, scoringMode: "rascal" }).map(
                (c) => c.id,
            ),
        ).toEqual(["rascal"]);
        expect(
            listSkullKingAdvancedConcepts({ ...CLASSIC_CONFIG, cannonball: true }),
        ).toEqual([]);
        expect(
            listSkullKingAdvancedConcepts({
                ...CLASSIC_CONFIG,
                scoringMode: "rascal",
                cannonball: true,
            }).map((c) => c.id),
        ).toEqual(["rascal", "cannonball"]);
        expect(
            listSkullKingAdvancedConcepts({
                includeAdvanced: true,
                includeExtension: true,
                scoringMode: "rascal",
                cannonball: true,
                piratePowers: true,
            }).map((c) => c.id),
        ).toEqual([
            "includeAdvanced",
            "includeExtension",
            "piratePowers",
            "rascal",
            "cannonball",
        ]);

        expect(requiresSkullKingOnboardingWarning(presetConfig("capitaine"))).toBe(true);
        expect(requiresSkullKingOnboardingWarning(presetConfig("legende"))).toBe(true);
        const capitaine = listSkullKingAdvancedConcepts(presetConfig("capitaine"));
        expect(capitaine.map((c) => c.label)).toEqual([
            SKULL_KING_OPTION_COPY.includeAdvanced.label,
            SKULL_KING_OPTION_COPY.piratePowers.label,
        ]);
        expect(capitaine.every((c) => c.help.length > 30)).toBe(true);
        expect(resolveSkullKingPresetId(presetConfig("capitaine"))).toBe("capitaine");
        expect(resolveSkullKingPresetId({ ...CLASSIC_CONFIG, scoringMode: "rascal" })).toBeNull();
    });

    it("recommande le rappel seulement si des concepts avancés sont actifs et non vus", () => {
        expect(shouldShowSkullKingAdvancedReminder(presetConfig("capitaine"), false)).toBe(true);
        expect(shouldShowSkullKingAdvancedReminder(presetConfig("capitaine"), true)).toBe(false);
        expect(shouldShowSkullKingAdvancedReminder(CLASSIC_CONFIG, false)).toBe(false);
        expect(shouldShowSkullKingAdvancedReminder(CLASSIC_CONFIG, true)).toBe(false);
    });

    it("versionne la clé de mémorisation par joueur et tolère un stockage cassé", () => {
        expect(SKULL_KING_ONBOARDING_STORAGE_PREFIX).toContain("onboarding:v1");
        expect(skullKingOnboardingStorageKey("u-host")).toBe(
            `${SKULL_KING_ONBOARDING_STORAGE_PREFIX}:u-host`,
        );
        expect(normalizeSkullKingOnboardingPlayerKey("  ")).toBe("local");
        expect(normalizeSkullKingOnboardingPlayerKey(null)).toBe("local");
        expect(skullKingOnboardingStorageKey("")).toBe(
            `${SKULL_KING_ONBOARDING_STORAGE_PREFIX}:local`,
        );
        expect(normalizeSkullKingOnboardingPlayerKey("x".repeat(100))).toHaveLength(64);

        expect(readSkullKingOnboardingSeen(null, "u-host")).toBe(false);
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(false);
        expect(writeSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(true);
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(true);
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-guest")).toBe(false);

        window.localStorage.setItem(skullKingOnboardingStorageKey("u-host"), "pas du json");
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(false);
        window.localStorage.setItem(
            skullKingOnboardingStorageKey("u-host"),
            JSON.stringify({ version: 999, seen: true }),
        );
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(false);

        const throwing: SkullKingOnboardingStorage = {
            getItem() {
                throw new Error("bloqué");
            },
            setItem() {
                throw new Error("bloqué");
            },
        };
        expect(readSkullKingOnboardingSeen(throwing, "u-host")).toBe(false);
        expect(writeSkullKingOnboardingSeen(throwing, "u-host")).toBe(false);
    });
});

describe("Le Roi des Crânes — fiche Découvrir les bases", () => {
    it("rend un dialogue accessible fermé puis ouvert en SSR, sans hex ni emoji", () => {
        expect(
            renderToStaticMarkup(
                React.createElement(SkullKingOnboardingDialog, {
                    open: false,
                    onClose: () => undefined,
                }),
            ),
        ).toBe("");

        const html = renderToStaticMarkup(
            React.createElement(SkullKingOnboardingDialog, {
                open: true,
                onClose: () => undefined,
            }),
        );
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const dialog = parsed.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.getAttribute("aria-modal")).toBe("true");
        expect(dialog?.getAttribute("aria-labelledby")).toBe("skull-king-onboarding-title");
        expect(dialog?.getAttribute("aria-describedby")).toBe("skull-king-onboarding-desc");
        expect(dialog?.querySelector("h2")?.textContent).toBe("Découvrir les bases");
        expect(dialog?.textContent).toContain("Étape 1 sur 5");
        expect(dialog?.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[0].title);
        expect(dialog?.querySelector('[aria-live="polite"]')?.textContent).toBe("Étape 1 sur 5");
        const buttons = Array.from(dialog?.querySelectorAll("button") ?? []);
        expect(buttons.map((button) => button.textContent?.trim())).toEqual(
            expect.arrayContaining(["Précédent", "Suivant"]),
        );
        expect(
            buttons.find((button) => button.getAttribute("aria-label") === "Fermer la découverte"),
        ).toBeTruthy();
        expect(
            buttons.find((button) => button.textContent?.trim() === "Précédent")?.disabled,
        ).toBe(true);
        expect(html).not.toMatch(HEX_COLOR);
        expect(html).not.toMatch(EMOJI);
        expect(html).not.toMatch(PALETTE_TAILWIND);
    });

    it("navigue entre les 5 concepts, ferme par Échap et valide par Terminer", () => {
        const onComplete = vi.fn();
        const onClose = vi.fn();
        const container = mount(
            React.createElement(SkullKingOnboardingDialog, {
                open: true,
                onClose,
                onComplete,
            }),
        );
        expect(document.activeElement).toBe(document.querySelector('[role="dialog"]'));
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[0].title);

        click(buttonByText(container, "Suivant"));
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[1].title);
        expect(document.body.textContent).toContain("Étape 2 sur 5");

        click(buttonByText(container, "Précédent"));
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[0].title);
        expect(document.body.textContent).toContain("Étape 1 sur 5");

        for (let index = 0; index < 4; index += 1) {
            click(buttonByText(container, "Suivant"));
        }
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[4].title);
        expect(document.body.textContent).toContain("Étape 5 sur 5");
        expect(buttonByText(container, "Terminer")).toBeTruthy();
        click(buttonByText(container, "Terminer"));
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalledTimes(1);

        // La modale reste contrôlée par le parent : on teste Échap et la croix séparément.
        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
        });
        expect(onClose).toHaveBeenCalledTimes(2);
        click(buttonByLabel(container, "Fermer la découverte"));
        expect(onClose).toHaveBeenCalledTimes(3);
    });

    it("respecte la DA et ne laisse aucun debug dans les nouveaux fichiers", () => {
        for (const file of [
            "src/components/games/skull-king/SkullKingOnboarding.tsx",
            "src/lib/games/skull-king/onboarding.ts",
        ]) {
            const source = read(file);
            expect(source, file).not.toContain("console.log");
            expect(source, file).not.toMatch(HEX_COLOR);
            expect(source, file).not.toMatch(EMOJI);
            expect(source, file).not.toMatch(PALETTE_TAILWIND);
        }
        const component = read("src/components/games/skull-king/SkullKingOnboarding.tsx");
        expect(component).not.toContain("backdrop-blur");
        expect(component).not.toMatch(/rounded-(?:2xl|3xl|\[[^\]]+\])/);
        expect(component).not.toMatch(/linear-gradient|radial-gradient/);
        expect(component).not.toContain("style={");
        const lobby = read("src/components/games/skull-king/SkullKingLobby.tsx");
        expect(lobby).not.toContain("console.log");
        expect(lobby).not.toMatch(HEX_COLOR);
        expect(lobby).not.toMatch(EMOJI);
        expect(lobby).not.toMatch(PALETTE_TAILWIND);
    });
});

describe("Le Roi des Crânes — garde-fou et mémorisation dans le salon", () => {
    it("ouvre la découverte depuis le lobby, navigue, se ferme et mémorise la validation", () => {
        const container = mount(React.createElement(LobbyHarness, { isHost: true }));
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        click(buttonByText(container, "Découvrir les bases"));
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[0].title);
        click(buttonByText(container, "Suivant"));
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[1].title);
        click(buttonByText(container, "Précédent"));
        expect(document.body.textContent).toContain(SKULL_KING_ONBOARDING_CONCEPTS[0].title);
        pressEscape();
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(window.localStorage.getItem(skullKingOnboardingStorageKey("u-host"))).toBeNull();

        click(buttonByText(container, "Découvrir les bases"));
        for (let index = 0; index < 4; index += 1) {
            click(buttonByText(container, "Suivant"));
        }
        click(buttonByText(container, "Terminer"));
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(true);
    });

    it("affiche le rappel pour un preset avancé non vu, laisse lancer, puis le masque une fois vu", () => {
        const container = mount(
            React.createElement(LobbyHarness, {
                isHost: true,
                initialConfig: presetConfig("capitaine"),
            }),
        );
        const reminder = () => container.querySelector('[data-sk-onboarding-reminder="true"]');
        expect(reminder()).not.toBeNull();
        expect(reminder()?.textContent).toContain(SKULL_KING_OPTION_COPY.includeAdvanced.label);
        expect(reminder()?.textContent).toContain(SKULL_KING_OPTION_COPY.piratePowers.label);
        expect(buttonByText(container, "Lancer la partie").disabled).toBe(false);

        click(buttonByText(container, "Voir en 30 s"));
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        click(buttonByLabel(container, "Fermer la découverte"));
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(reminder()).not.toBeNull();

        click(buttonByText(container, "J'ai compris, continuer"));
        expect(reminder()).toBeNull();
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(true);
    });

    it("réaffiche le rappel à la création si non vu, sans bloquer, et le masque après validation", () => {
        const onCreate = vi.fn();
        const container = mount(
            React.createElement(SkullKingRoomBrowser, {
                roomList: [],
                activeRoom: null,
                connected: true,
                busy: false,
                draftConfig: presetConfig("legende"),
                presetId: "legende",
                onPresetSelect: () => undefined,
                onDraftConfigChange: () => undefined,
                onCreate,
                onJoin: () => undefined,
                onList: () => undefined,
                viewerId: "u-browser",
            }),
        );
        const reminder = () => container.querySelector('[data-sk-onboarding-reminder="true"]');
        expect(reminder()).not.toBeNull();
        expect(reminder()?.textContent).toContain(
            SKULL_KING_OPTION_COPY.includeExtension.label,
        );
        const create = buttonByText(container, "Créer le salon");
        expect(create.disabled).toBe(false);
        click(create);
        expect(onCreate).toHaveBeenCalledTimes(1);

        click(buttonByText(container, "Découvrir les bases"));
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();
        pressEscape();
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        click(buttonByText(container, "J'ai compris, continuer"));
        expect(reminder()).toBeNull();
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-browser")).toBe(true);
    });

    it("n'affiche jamais le rappel à un invité et isole la mémorisation par joueur", () => {
        const guest = mount(
            React.createElement(LobbyHarness, {
                isHost: false,
                initialConfig: presetConfig("capitaine"),
            }),
        );
        expect(guest.querySelector('[data-sk-onboarding-reminder="true"]')).toBeNull();
        expect(buttonByText(guest, "Découvrir les bases")).toBeTruthy();
        click(buttonByText(guest, "Découvrir les bases"));
        expect(document.querySelector('[role="dialog"]')).not.toBeNull();

        const otherContainer = mount(
            React.createElement(HookHarness, { playerKey: "u-other" }),
        );
        expect(otherContainer.querySelector('[data-testid="seen"]')?.textContent).toBe("false");
        click(buttonByText(otherContainer, "Marquer test"));
        expect(otherContainer.querySelector('[data-testid="seen"]')?.textContent).toBe("true");
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-other")).toBe(true);
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-host")).toBe(false);
        expect(readSkullKingOnboardingSeen(window.localStorage, "u-guest")).toBe(false);
    });
});
