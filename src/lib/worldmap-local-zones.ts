/**
 * Sous-zones locales de `worldmap.json` pour le filet de sécurité du siphon Zones.
 *
 * Pourquoi : le client 3.8 expose La Source (22 sous-zones) et quelques zones
 * nouvelles avant/indépendamment de l'API DofusDB (ou quand la synchro God n'a pas
 * encore tourné). Le fichier `worldmap.json` versionné porte déjà ces sous-zones
 * (siphon client) : on les upsert dans `Zone` en complément de DofusDB, sans
 * jamais écraser une zone existante ni ses réglages.
 *
 * Règle pure ici (l'IO et Prisma restent dans `zones-siphon.ts`).
 */

export interface LocalWorldmapZone {
    name: string;
    level: number;
}

/**
 * Extrait les noms + niveaux des sous-zones de `worldmap.json`.
 * - nom vide ignoré ;
 * - doublons de nom fusionnés (on garde le niveau le plus élevé, ex. « Arène
 *   Vitrifiée » existe en version Aventure 10 et donjon 200) ;
 * - niveau absent / 0 / invalide → 200 (même repli que le siphon DofusDB).
 */
export function collectLocalWorldmapZones(raw: unknown): LocalWorldmapZone[] {
    const source = raw as { subareas?: unknown } | null | undefined;
    const subareas = Array.isArray(source?.subareas) ? source!.subareas : [];
    const byName = new Map<string, number>();

    for (const entry of subareas as Array<Record<string, unknown>>) {
        if (!entry || typeof entry !== "object") continue;
        const rawName = entry.name;
        const name = typeof rawName === "string"
            ? rawName.trim()
            : String((rawName as { fr?: unknown } | null)?.fr ?? "").trim();
        if (!name) continue;

        const rawLevel = Number(entry.level);
        const level = Number.isFinite(rawLevel) && rawLevel > 0 ? Math.floor(rawLevel) : 200;
        const current = byName.get(name);
        if (current === undefined || level > current) byName.set(name, level);
    }

    return Array.from(byName, ([name, level]) => ({ name, level }))
        .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}
