/**
 * Missions de guilde — **anomalies : données client, mappage et rendu**.
 *
 * Garde-fous (lot 18/12/2026) :
 *  ① les textes d'objectif du catalogue 3.8 ne laissent plus de marqueurs bruts
 *     (`{{itemHover,…}}`, `{{monster,…}}`, `{0}`, `{1}`) ni de doublons d'article ;
 *  ② chaque type d'anomalie officielle est mappé sur son vrai type d'éditeur
 *     (zone, gardien, donjon, fragments, stabilisation) avec niveau/élixir/quantité ;
 *  ③ le rendu membre privilégie le texte officiel FRAIS du catalogue (les missions
 *     déjà enregistrées avec un ancien payload restent correctes sans migration) ;
 *  ④ l'illustration de « Stabilisation de donjon » est le portail d'anomalie,
 *     pas le visuel des trois gardiens ;
 *  ⑤ l'icône de catégorie Anomalie est le vrai pictogramme Dofus (spirale), pas `ano1.png`.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
    getAllOfficialMissions,
    getOfficialMissionById,
    mapOfficialToDraftMission,
    refreshOfficialMissionPayload,
} from "@/lib/game-data/guild-missions-catalog";
import { validateMissionDraft } from "@/lib/mission-validation";
import { resolveMissionArtwork } from "@/lib/mission-artwork";
import { MISSION_CATEGORY_IMAGES } from "@/lib/mission-category-images";
import {
    describeAnomalyObjective,
    describeMissionObjective,
    resolveOfficialObjectiveText,
} from "@/lib/mission-description";

const publicExists = (url: string) =>
    fs.existsSync(path.resolve(process.cwd(), "public", url.replace(/^\//, "")));

describe("catalogue 3.8 — textes d'objectif nettoyés", () => {
    it("aucune mission ne laisse de marqueur de template brut", () => {
        for (const mission of getAllOfficialMissions()) {
            expect(mission.objectiveText, `${mission.id} ${mission.title}`)
                .not.toMatch(/\{\{|\}\}|\{0\}|\{1\}/);
        }
    });

    it("corrige les anomalies historiques (niveau, élixir, quantités, famille)", () => {
        expect(getOfficialMissionById(158)?.objectiveText)
            .toBe("Vaincre 50 monstres dans un territoire de niveau 30 ou + sous anomalie avec un élixir uchronique");
        expect(getOfficialMissionById(264)?.objectiveText)
            .toBe("Vaincre un gardien de donjon sous anomalie de niveau 200 ou + avec un élixir uchronique activé");
        expect(getOfficialMissionById(221)?.objectiveText)
            .toBe("Vaincre un gardien de donjon sous anomalie de niveau 30 ou + avec un élixir uchronique activé");
        expect(getOfficialMissionById(162)?.objectiveText)
            .toBe("Vaincre un gardien d'anomalie sous l'effet d'un Élixir uchronique majeur");
        expect(getOfficialMissionById(417)?.objectiveText)
            .toBe("Vaincre 3 Gardiens des anomalies");
        expect(getOfficialMissionById(439)?.objectiveText)
            .toBe("Vaincre 3 Gardiens des anomalies sous l'effet d'un Élixir uchronique majeur");
        expect(getOfficialMissionById(412)?.objectiveText)
            .toBe("Obtenir 5 Fragments d'anomalie dans une anomalie");
        expect(getOfficialMissionById(440)?.objectiveText)
            .toBe("Obtenir 20 Fragments d'anomalie dans une anomalie");
    });

    it("nettoie aussi les autres catégories (articles, monstres, objets, paliers)", () => {
        expect(getOfficialMissionById(42)?.objectiveText)
            .toBe("Vaincre 50 monstres de la Colonie du Magistral sur leur territoire");
        expect(getOfficialMissionById(102)?.objectiveText)
            .toBe("Vaincre 50 monstres de l'Équipage du Grolandais sur leur territoire");
        expect(getOfficialMissionById(246)?.objectiveText)
            .toBe("Vaincre les Tynrils dans leur donjon");
        expect(getOfficialMissionById(374)?.objectiveText)
            .toBe("Vaincre les Cavaliers de l'Eliocalypse ensemble dans leur donjon");
        expect(getOfficialMissionById(201)?.objectiveText)
            .toBe("Démarrer un songe en Paradoxe IV et terminer le Palier 3 : les Espaces imaginaires");
        expect(getOfficialMissionById(504)?.objectiveText)
            .toBe("Obtenir 5 Fragments d'anomalie dans une anomalie durant la saison ocre");
    });
});

describe("mappage des anomalies officielles vers l'éditeur", () => {
    it("mappe chaque famille sur son type réel (et reste enregistrable)", () => {
        const stabilisationDonjon = mapOfficialToDraftMission(getOfficialMissionById(264)!);
        expect(stabilisationDonjon.payload.type).toBe("DONJON");
        expect(stabilisationDonjon.payload.levelRange).toBe("200");
        expect(stabilisationDonjon.payload.elixir).toBe("uchronique");

        const zone = mapOfficialToDraftMission(getOfficialMissionById(158)!);
        expect(zone.payload.type).toBe("ZONE");
        expect(zone.payload.levelRange).toBe("30");

        const gardien = mapOfficialToDraftMission(getOfficialMissionById(162)!);
        expect(gardien.payload.type).toBe("BOSS");
        expect(gardien.payload.levelRange).toBe("200");
        expect(gardien.payload.elixir).toBe("majeur");

        const gardiens = mapOfficialToDraftMission(getOfficialMissionById(417)!);
        expect(gardiens.payload.type).toBe("STABILISATION");
        expect(gardiens.payload.elixir).toBe("aucun");
        const gardiensElixir = mapOfficialToDraftMission(getOfficialMissionById(439)!);
        expect(gardiensElixir.payload.type).toBe("STABILISATION");
        expect(gardiensElixir.payload.elixir).toBe("majeur");

        const fragments = mapOfficialToDraftMission(getOfficialMissionById(412)!);
        expect(fragments.payload.type).toBe("FRAGMENTS");
        expect(fragments.payload.targetCount).toBe(5);
        expect(fragments.payload.levelRange).toBe("50+");
        const fragments20 = mapOfficialToDraftMission(getOfficialMissionById(440)!);
        expect(fragments20.payload.targetCount).toBe(20);
        expect(mapOfficialToDraftMission(getOfficialMissionById(415)!).payload.levelRange).toBe("100+");
    });

    it("les 17 anomalies officielles restent toutes valides et portent leur objectif corrigé", () => {
        const anomalies = getAllOfficialMissions().filter((m) => m.category === "ANOMALIE");
        expect(anomalies).toHaveLength(17);
        for (const mission of anomalies) {
            const draft = mapOfficialToDraftMission(mission);
            expect(validateMissionDraft(draft), mission.title).toBeNull();
            expect(draft.payload.officialObjectiveText).toBe(mission.objectiveText);
        }
    });
});

describe("rendu de l'objectif d'anomalie", () => {
    it("un payload officiel ancien (type ZONE, texte cassé) est rafraîchi depuis le catalogue puis rendu correctement", () => {
        const refreshed = refreshOfficialMissionPayload({
            category: "ANOMALIE",
            payload: {
                officialMissionId: 264,
                officialObjectiveText: "Vaincre un gardien de donjon sous anomalie de niveau Stabilisation de donjon ou + avec un élixir uchronique activé",
                type: "ZONE",
                levelRange: "190-200",
            },
        });
        expect(refreshed.payload?.type).toBe("DONJON");
        expect(refreshed.payload?.levelRange).toBe("200");
        expect(refreshed.payload?.officialObjectiveText).toContain("niveau 200 ou +");
        const text = describeMissionObjective("ANOMALIE", refreshed.payload);
        expect(text).toBe("Vaincre un gardien de donjon sous anomalie de niveau 200 ou + avec un élixir uchronique activé");
        expect(resolveOfficialObjectiveText("  texte frais  ")).toBe("texte frais");
    });

    it("rafraîchit aussi la description des événements officiels (sans marqueur périmé)", () => {
        const refreshed = refreshOfficialMissionPayload({
            category: "EVENT",
            payload: {
                officialMissionId: 504,
                description: "Obtenir 5 dans une anomalie durant la saison ocre",
                officialObjectiveText: "Obtenir 5 dans une anomalie durant la saison ocre",
            },
        });
        expect(refreshed.payload?.description)
            .toBe("Obtenir 5 Fragments d'anomalie dans une anomalie durant la saison ocre");
    });

    it("ignore une clé d'élixir héritée du prototype", () => {
        expect(describeAnomalyObjective({ type: "BOSS", levelRange: "200", elixir: "toString" }))
            .toBe("Vaincre un gardien d'anomalie de niveau 200 sous l'effet d'un Élixir uchronique majeur");
    });

    it("décrit correctement chaque type personnalisé", () => {
        expect(describeAnomalyObjective({ type: "DONJON", levelRange: "200", elixir: "uchronique" }))
            .toBe("Vaincre un gardien de donjon sous anomalie de niveau 200 ou + avec un élixir uchronique activé");
        expect(describeAnomalyObjective({ type: "ZONE", levelRange: "150" }))
            .toBe("Vaincre 50 monstres dans un territoire de niveau 150 ou + sous anomalie avec un élixir uchronique");
        expect(describeAnomalyObjective({ type: "BOSS", levelRange: "200", elixir: "majeur" }))
            .toBe("Vaincre un gardien d'anomalie de niveau 200 sous l'effet d'un Élixir uchronique majeur");
        expect(describeAnomalyObjective({ type: "FRAGMENTS", targetCount: 5 }))
            .toBe("Obtenir 5 Fragments d'anomalie dans une anomalie");
        expect(describeAnomalyObjective({ type: "STABILISATION", elixir: "aucun" }))
            .toBe("Vaincre 3 Gardiens des anomalies");
        expect(describeAnomalyObjective({ type: "STABILISATION", elixir: "majeur" }))
            .toBe("Vaincre 3 Gardiens des anomalies sous l'effet d'un Élixir uchronique majeur");
    });
});

describe("visuels des anomalies", () => {
    it("Stabilisation de donjon utilise le portail, les gardiens gardent leur visuel", () => {
        expect(resolveMissionArtwork({ category: "ANOMALIE", title: "Stabilisation de donjon" }).imageUrl)
            .toBe("/assets/missions/ano1.png");
        expect(resolveMissionArtwork({ category: "ANOMALIE", title: "Stabilisation de gardiens d'anomalie" }).imageUrl)
            .toBe("/assets/missions/3-gardiens.png");
    });

    it("l'icône de catégorie Anomalie est le pictogramme Dofus réel (spirale)", () => {
        expect(MISSION_CATEGORY_IMAGES.ANOMALIE).toBe("/assets/dofus-ui/pictos/anomalie.png");
        expect(publicExists(MISSION_CATEGORY_IMAGES.ANOMALIE)).toBe(true);
    });
});
