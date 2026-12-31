// @vitest-environment jsdom
import { act, useState } from "react";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    SKULL_KING_TEMPO_HINT,
    describeSkullKingConfig,
    describeSkullKingTempo,
} from "@/lib/games/skull-king/lobby-copy";
import {
    SKULL_KING_PRESETS,
    type SkullKingLobbyPlayerMessage,
    type SkullKingStateMessage,
    type SkullKingTempo,
} from "@/lib/games/skull-king/protocol";
import type { SkullKingConfig } from "@/lib/games/skull-king/types";
import {
    SkullKingLobbyRoom,
    SkullKingRoomBrowser,
} from "@/components/games/skull-king/SkullKingLobby";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function buttonByText(container: ParentNode, text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button")).find(
        (item) => item.textContent?.trim() === text,
    );
    if (!button) throw new Error(`Bouton introuvable : ${text}`);
    return button;
}

function groupByLabelPrefix(container: ParentNode, prefix: string): HTMLElement {
    const group = Array.from(container.querySelectorAll<HTMLElement>('[role="group"]')).find(
        (item) => item.getAttribute("aria-label")?.startsWith(prefix),
    );
    if (!group) throw new Error(`Groupe introuvable : ${prefix}`);
    return group;
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
});

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

/** Lit le texte rendu via le parseur HTML inerte (mêmes entités que le navigateur). */
function textOf(html: string): string {
    const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    return parsed.body.textContent ?? "";
}

const CLASSIC_CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function samplePlayers(hostIds: { host: string; guest: string }): SkullKingLobbyPlayerMessage[] {
    return [
        {
            id: hostIds.host,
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
            id: hostIds.guest,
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

function sampleLobbyState(
    isHost: boolean,
    config: SkullKingConfig = CLASSIC_CONFIG,
    tempo: SkullKingTempo = "normal",
): SkullKingStateMessage {
    const ids = { host: "u-host", guest: "u-guest" };
    return {
        roomId: "SK-SALON1",
        status: "LOBBY",
        view: null,
        lobby: {
            hostUserId: ids.host,
            players: samplePlayers(ids),
            spectators: 0,
            config: { ...config },
            tempo,
            maxPlayers: 8,
            canStart: true,
            you: {
                userId: isHost ? ids.host : ids.guest,
                isHost,
                isSpectator: false,
                playerId: isHost ? ids.host : ids.guest,
                ready: true,
            },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
    };
}

function renderBrowser(draftConfig: SkullKingConfig = CLASSIC_CONFIG): string {
    return textOf(
        renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, {
                roomList: [],
                activeRoom: null,
                connected: true,
                busy: false,
                draftConfig,
                presetId: "classique",
                onPresetSelect: () => undefined,
                onDraftConfigChange: () => undefined,
                onCreate: () => undefined,
                onJoin: () => undefined,
                onList: () => undefined,
            }),
        ),
    );
}

function renderLobby(isHost: boolean): string {
    return textOf(
        renderToStaticMarkup(
            React.createElement(SkullKingLobbyRoom, {
                state: sampleLobbyState(isHost),
                guildId: "g-1",
                busy: false,
                copied: false,
                linkCopied: false,
                onCopyCode: () => undefined,
                onCopyLink: () => undefined,
                onConfigUpdate: () => undefined,
                onTempoChange: () => undefined,
                onReady: () => undefined,
                onAddBot: () => undefined,
                onRemoveBot: () => undefined,
                onKick: () => undefined,
                onStart: () => undefined,
                onLeave: () => undefined,
            }),
        ),
    );
}

/** Reproduction du parent contrôlé : fusionne les partiels comme SkullKingGame. */
function BrowserHarness({ onPartial }: { onPartial?: (partial: Partial<SkullKingConfig>) => void }) {
    const [config, setConfig] = useState<SkullKingConfig>({ ...CLASSIC_CONFIG });
    return React.createElement(SkullKingRoomBrowser, {
        roomList: [],
        activeRoom: null,
        connected: true,
        busy: false,
        draftConfig: config,
        presetId: null,
        onPresetSelect: () => undefined,
        onDraftConfigChange: (partial: Partial<SkullKingConfig>) => {
            onPartial?.(partial);
            setConfig((previous) => ({ ...previous, ...partial }));
        },
        onCreate: () => undefined,
        onJoin: () => undefined,
        onList: () => undefined,
    });
}

function LobbyHarness({
    isHost,
    onConfigUpdate,
    onTempoChange,
}: {
    isHost: boolean;
    onConfigUpdate?: (partial: Partial<SkullKingConfig>) => void;
    onTempoChange?: (tempo: SkullKingTempo) => void;
}) {
    const [config, setConfig] = useState<SkullKingConfig>({ ...CLASSIC_CONFIG });
    const [tempo, setTempo] = useState<SkullKingTempo>("normal");
    return React.createElement(SkullKingLobbyRoom, {
        state: sampleLobbyState(isHost, config, tempo),
        guildId: "g-1",
        busy: false,
        copied: false,
        linkCopied: false,
        onCopyCode: () => undefined,
        onCopyLink: () => undefined,
        onConfigUpdate: (partial: Partial<SkullKingConfig>) => {
            onConfigUpdate?.(partial);
            setConfig((previous) => ({ ...previous, ...partial }));
        },
        onTempoChange: (next: SkullKingTempo) => {
            onTempoChange?.(next);
            setTempo(next);
        },
        onReady: () => undefined,
        onAddBot: () => undefined,
        onRemoveBot: () => undefined,
        onKick: () => undefined,
        onStart: () => undefined,
        onLeave: () => undefined,
    });
}

describe("Skull King — Salon clair : textes des options", () => {
    it("chaque option a un libellé et une explication en nos mots, sans « Extension Pack 2025 »", () => {
        expect(SKULL_KING_OPTION_COPY.includeExtension.label).toContain("Cartes légendaires");
        expect(SKULL_KING_OPTION_COPY.includeExtension.label).not.toContain("Extension Pack");
        for (const copy of Object.values(SKULL_KING_OPTION_COPY)) {
            expect(copy.label.length).toBeGreaterThan(2);
            expect(copy.help.length).toBeGreaterThan(30);
        }
        expect(SKULL_KING_SCORING_COPY.classic.help).toContain("20 points par pli");
        expect(SKULL_KING_SCORING_COPY.classic.help).toContain("Mise à 0 réussie");
        expect(SKULL_KING_SCORING_COPY.classic.help).toContain("ratée : −10 par carte");
        expect(SKULL_KING_SCORING_COPY.rascal.help).toContain("10 points par carte distribuée");
        expect(SKULL_KING_OPTION_COPY.includeAdvanced.help).toContain("Tortue Colossale de Moon");
        expect(SKULL_KING_OPTION_COPY.includeExtension.help).toContain("Mamie Voudou");
        expect(SKULL_KING_OPTION_COPY.includeExtension.help).toContain("une par couleur");
        expect(SKULL_KING_OPTION_COPY.piratePowers.help).toContain("Jack Martel");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("Grapeshot");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("10 points par carte distribuée");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("Cannonball");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("15 points par carte");
        expect(SKULL_KING_CANNONBALL_NOTE).toContain("Rascal");
        expect(SKULL_KING_TEMPO_HINT).toContain("chrono");
        expect(SKULL_KING_TEMPO_HINT).toContain("réserve");
    });

    it("les presets parlent de cartes légendaires, plus de Extension Pack 2025", () => {
        const legende = SKULL_KING_PRESETS.find((preset) => preset.id === "legende");
        expect(legende).toBeDefined();
        expect(legende?.description).toContain("légendaires");
        expect(legende?.description).not.toContain("Extension Pack");
        const lobbySource = read("src/components/games/skull-king/SkullKingLobby.tsx");
        expect(lobbySource).not.toContain("Extension Pack 2025");
        const tutorialSource = read("src/lib/games/tutorials/skull-king.ts");
        expect(tutorialSource).not.toContain("Extension Pack 2025");
    });

    it("décrit les chronos de chaque rythme et les trois paliers de cartes", () => {
        expect(describeSkullKingTempo("normal")).toBe(
            "Mise 30 s · Carte 20 s + réserve 30 s · Pouvoirs 20 s · Scores 20 s.",
        );
        expect(describeSkullKingTempo("tranquille")).toContain("Mise 60 s");
        expect(describeSkullKingTempo("tranquille")).toContain("Carte 40 s");
        expect(describeSkullKingTempo("rapide")).toContain("Mise 18 s");
        expect(describeSkullKingTempo("rapide")).toContain("réserve 18 s");

        const byLabel = (config: SkullKingConfig) =>
            new Map(describeSkullKingConfig(config).map((row) => [row.label, row.value]));
        expect(byLabel(CLASSIC_CONFIG).get("Cartes")).toContain("70 cartes");
        expect(byLabel(CLASSIC_CONFIG).get("Score")).toBe("Classique");
        expect(byLabel(CLASSIC_CONFIG).get("Pouvoirs des pirates")).toBe("Désactivés");
        expect(
            byLabel({ ...CLASSIC_CONFIG, includeAdvanced: true }).get("Cartes"),
        ).toContain("74 cartes");
        expect(
            byLabel({ ...CLASSIC_CONFIG, includeExtension: true }).get("Cartes"),
        ).toContain("89 cartes");
        expect(
            byLabel({ ...CLASSIC_CONFIG, includeAdvanced: true, includeExtension: true }).get("Cartes"),
        ).toContain("93 cartes");
        expect(
            byLabel({
                ...CLASSIC_CONFIG,
                includeAdvanced: true,
                scoringMode: "rascal",
            }).get("Score"),
        ).toBe("Rascal (Grapeshot)");
        expect(
            byLabel({
                includeAdvanced: true,
                includeExtension: true,
                scoringMode: "rascal",
                cannonball: true,
                piratePowers: true,
            }).get("Score"),
        ).toContain("Cannonball / Grapeshot");
    });
});

describe("Skull King — Salon clair : création et lobby", () => {
    it("la création de salon explique chaque option et n'emploie plus le nom officiel de l'extension", () => {
        const html = renderBrowser();
        expect(html).not.toContain("Extension Pack");
        for (const copy of Object.values(SKULL_KING_OPTION_COPY)) {
            expect(html).toContain(copy.label);
            expect(html).toContain(copy.help);
        }
        expect(html).toContain(SKULL_KING_SCORING_COPY.classic.help);
        expect(html).toContain(SKULL_KING_SCORING_COPY.rascal.label);
        expect(html).toContain(SKULL_KING_CANNONBALL_NOTE);
        expect(html).toContain("70 cartes · Classique · sans pouvoirs");
    });

    it("les contrôles de création basculent score, cartes et Cannonball avec les bonnes transitions", () => {
        const onPartial = vi.fn();
        const container = mount(React.createElement(BrowserHarness, { onPartial }));

        const cannonGroup = () => groupByLabelPrefix(container, "Cannonball / Grapeshot");
        const cannonButton = () => cannonGroup().querySelector("button") as HTMLButtonElement;
        expect(cannonButton().disabled).toBe(true);
        expect(cannonButton().textContent).toBe("Grapeshot");
        expect(cannonGroup().textContent).toContain(SKULL_KING_CANNONBALL_NOTE);

        click(buttonByText(groupByLabelPrefix(container, "Mode de score"), "Rascal"));
        expect(onPartial).toHaveBeenLastCalledWith({ scoringMode: "rascal" });
        expect(
            buttonByText(groupByLabelPrefix(container, "Mode de score"), "Rascal").getAttribute(
                "aria-pressed",
            ),
        ).toBe("true");
        expect(cannonButton().disabled).toBe(false);
        expect(cannonGroup().textContent).not.toContain(SKULL_KING_CANNONBALL_NOTE);

        click(cannonButton());
        expect(onPartial).toHaveBeenLastCalledWith({ cannonball: true });
        expect(cannonButton().textContent).toBe("Cannonball");
        expect(cannonButton().getAttribute("aria-pressed")).toBe("true");

        click(buttonByText(groupByLabelPrefix(container, "Mode de score"), "Classique"));
        expect(onPartial).toHaveBeenLastCalledWith({ scoringMode: "classic", cannonball: false });
        expect(cannonButton().disabled).toBe(true);
        expect(cannonButton().textContent).toBe("Grapeshot");

        const advancedGroup = () => groupByLabelPrefix(container, "Cartes avancées");
        const extensionGroup = () => groupByLabelPrefix(container, "Cartes légendaires");
        click(buttonByText(extensionGroup(), "Désactivées"));
        expect(onPartial).toHaveBeenLastCalledWith({ includeExtension: true });
        expect(buttonByText(advancedGroup(), "Désactivées")).toBeDefined();
        expect(buttonByText(extensionGroup(), "Activées")).toBeDefined();
        expect(container.textContent).toContain("89 cartes · Classique · sans pouvoirs");

        click(buttonByText(advancedGroup(), "Désactivées"));
        expect(onPartial).toHaveBeenLastCalledWith({ includeAdvanced: true });
        expect(buttonByText(advancedGroup(), "Activées")).toBeDefined();
        expect(buttonByText(extensionGroup(), "Activées")).toBeDefined();
        expect(container.textContent).toContain("93 cartes · Classique · sans pouvoirs");

        click(buttonByText(extensionGroup(), "Activées"));
        expect(onPartial).toHaveBeenLastCalledWith({ includeExtension: false });
        expect(buttonByText(advancedGroup(), "Activées")).toBeDefined();
        expect(buttonByText(extensionGroup(), "Désactivées")).toBeDefined();
        expect(container.textContent).toContain("74 cartes · Classique · sans pouvoirs");

        click(buttonByText(advancedGroup(), "Activées"));
        expect(onPartial).toHaveBeenLastCalledWith({ includeAdvanced: false });
        expect(buttonByText(extensionGroup(), "Désactivées")).toBeDefined();
        expect(container.textContent).toContain("70 cartes · Classique · sans pouvoirs");
    });

    it("le lobby hôte montre un récapitulatif et un bouton pour modifier, pas le formulaire complet", () => {
        const html = renderLobby(true);
        expect(html).toContain("Réglages de la partie");
        expect(html).toContain("Modifier les réglages");
        expect(html).toContain("70 cartes (base)");
        expect(html).toContain("Pouvoirs des pirates");
        expect(html).toContain("Rythme des chronos");
        expect(html).toContain(describeSkullKingTempo("normal"));
        expect(html).toContain(SKULL_KING_TEMPO_HINT);
        expect(html).not.toContain("da-sk-presets");
        expect(html).not.toContain("Choisis ton cap");
        expect(html).not.toContain("Extension Pack");
        expect(html).not.toMatch(/aria-controls="/);
    });

    it("le lobby invité montre le même récapitulatif sans bouton de modification", () => {
        const html = renderLobby(false);
        expect(html).toContain("Réglages de la partie");
        expect(html).toContain("70 cartes (base)");
        expect(html).toContain(describeSkullKingTempo("normal"));
        expect(html).toContain("L'hôte choisit le preset");
        expect(html).not.toContain("Modifier les réglages");
        expect(html).not.toContain("da-sk-presets");
    });

    it("l'hôte ouvre et referme les réglages, et les actions mettent à jour config et rythme", () => {
        const onConfigUpdate = vi.fn();
        const onTempoChange = vi.fn();
        const container = mount(
            React.createElement(LobbyHarness, { isHost: true, onConfigUpdate, onTempoChange }),
        );

        const toggle = buttonByText(container, "Modifier les réglages");
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        expect(toggle.getAttribute("aria-controls")).toBeNull();
        expect(container.querySelector(".da-sk-presets")).toBeNull();

        click(toggle);
        const finish = buttonByText(container, "Terminé");
        expect(finish.getAttribute("aria-expanded")).toBe("true");
        const panelId = finish.getAttribute("aria-controls");
        expect(panelId).toBeTruthy();
        expect(document.getElementById(panelId as string)).not.toBeNull();
        expect(container.querySelector(".da-sk-presets")).not.toBeNull();

        click(buttonByText(groupByLabelPrefix(container, "Mode de score"), "Rascal"));
        expect(onConfigUpdate).toHaveBeenLastCalledWith({ scoringMode: "rascal" });
        expect(container.textContent).toContain("Rascal (Grapeshot)");

        click(buttonByText(container, "Rapide (×0,6)"));
        expect(onTempoChange).toHaveBeenLastCalledWith("rapide");
        expect(container.textContent).toContain("Mise 18 s");

        click(buttonByText(container, "Terminé"));
        expect(buttonByText(container, "Modifier les réglages").getAttribute("aria-expanded")).toBe(
            "false",
        );
        expect(container.querySelector(".da-sk-presets")).toBeNull();
        expect(container.textContent).toContain("Mise 18 s");
    });

    it("l'invité ne voit jamais de formulaire ni de bouton de modification", () => {
        const container = mount(React.createElement(LobbyHarness, { isHost: false }));
        expect(container.querySelector(".da-sk-presets")).toBeNull();
        expect(
            Array.from(container.querySelectorAll("button")).some(
                (button) => button.textContent?.trim() === "Modifier les réglages",
            ),
        ).toBe(false);
        expect(container.textContent).toContain("L'hôte choisit le preset");
        expect(container.textContent).toContain(describeSkullKingTempo("normal"));
    });
});
