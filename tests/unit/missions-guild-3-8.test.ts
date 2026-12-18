/**
 * Missions de guilde — catalogue client 3.8, variantes d'expédition et validation.
 *
 * Garde-fous :
 * ① le catalogue suit le client Dofus Unity 3.8 (473 missions, 5 donjons 3.8 ajoutés) ;
 * ② une expédition « Audace » et son équivalent « Bravoure » restent distincts
 *    (même titre officiel, mode et récompense différents) ;
 * ③ toute mission officielle mappée vers l'éditeur est valide — le bouton
 *    Enregistrer ne doit jamais être grisé sur une sélection du catalogue ;
 * ④ les variantes manuelles incomplètes restent refusées (fail-closed).
 */
import { describe, expect, it } from "vitest";
import {
    getAllOfficialMissions,
    getOfficialMissionById,
    mapOfficialToDraftMission,
    searchOfficialGuildMissions,
    OFFICIAL_MISSIONS_TOTAL,
    OFFICIAL_MISSION_COUNTS,
} from "@/lib/game-data/guild-missions-catalog";
import {
    detectExpeditionMode,
    expeditionModeLabel,
} from "@/lib/mission-payloads";
import { validateMissionDraft } from "@/lib/mission-validation";

describe("catalogue des missions de guilde — client 3.8", () => {
    it("charge les 473 missions du client 3.8 (118 donjons)", () => {
        expect(OFFICIAL_MISSIONS_TOTAL).toBe(473);
        expect(getAllOfficialMissions()).toHaveLength(473);
        expect(OFFICIAL_MISSION_COUNTS.DONJON).toBe(118);
        expect(OFFICIAL_MISSION_COUNTS.EXPEDITION).toBe(60);
    });

    it("contient les 5 donjons ajoutés en 3.8 avec leur donjon résolu", () => {
        for (const id of [527, 528, 529, 530, 531]) {
            const mission = getOfficialMissionById(id);
            expect(mission, `mission ${id}`).toBeDefined();
            expect(mission?.category).toBe("DONJON");
            expect(mission?.dungeonId).not.toBeNull();
        }
    });
});

describe("expéditions — Audace vs Bravoure", () => {
    it("distingue les deux variantes de Solar dans la recherche et le mappage", () => {
        const solar = searchOfficialGuildMissions({ query: "Expédition de Solar", limit: 20 })
            .filter((m) => m.category === "EXPEDITION");
        expect(solar).toHaveLength(2);
        const modes = solar.map((m) => mapOfficialToDraftMission(m).payload.mode).sort();
        expect(modes).toEqual(["audace", "bravoure"]);

        const audace = getOfficialMissionById(298);
        const bravoure = getOfficialMissionById(318);
        expect(audace).toBeDefined();
        expect(bravoure).toBeDefined();
        expect(mapOfficialToDraftMission(audace!).payload.mode).toBe("audace");
        expect(mapOfficialToDraftMission(bravoure!).payload.mode).toBe("bravoure");
        expect(mapOfficialToDraftMission(audace!).xpReward).toBe(900);
        expect(mapOfficialToDraftMission(bravoure!).xpReward).toBe(1000);
    });

    it("laisse les expéditions sans variante en mode aucun", () => {
        const standard = getOfficialMissionById(195); // Tofu Royal
        expect(standard).toBeDefined();
        expect(mapOfficialToDraftMission(standard!).payload.mode).toBe("aucun");
        expect(detectExpeditionMode("Expédition du Tofu Royal", "Vaincre le Tofu Royal dans son expédition"))
            .toBe("aucun");
        expect(expeditionModeLabel("bravoure")).toBe("Bravoure");
        expect(expeditionModeLabel("audace")).toBe("Audace");
        expect(expeditionModeLabel("aucun")).toBeNull();
    });

    it("mappe les expéditions officielles avec leur cible et sans faux donjon", () => {
        const draft = mapOfficialToDraftMission(getOfficialMissionById(318)!);
        expect(draft.title).toBe("Expédition de Solar");
        expect(draft.payload.dungeonName).toBe("Solar");
        expect(draft.payload.bossName).toBe("Solar");
        expect(draft.payload.dungeonId).toBeUndefined();
        expect(draft.payload.officialMissionId).toBe(318);
    });
});

describe("validation de l'éditeur — sélection officielle toujours enregistrable", () => {
    it("accepte les 473 missions officielles une fois mappées", () => {
        for (const mission of getAllOfficialMissions()) {
            const draft = mapOfficialToDraftMission(mission);
            expect(validateMissionDraft(draft), `${mission.id} ${mission.title} (${mission.category})`)
                .toBeNull();
        }
    });

    it("refuse encore une expédition manuelle sans donjon", () => {
        expect(validateMissionDraft({
            category: "EXPEDITION",
            title: "Expédition maison",
            payload: { mode: "audace" },
        })).toBe("Sélectionnez un donjon pour l’expédition.");
    });

    it("refuse encore une mission sans titre", () => {
        expect(validateMissionDraft({ category: "DONJON", title: "", payload: {} }))
            .toBe("Sélectionnez un donjon.");
    });
});
