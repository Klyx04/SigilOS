/**
 * Fiche Dofus (L5) — préparation de la trame officielle DofusDex.
 *
 * Les chaînes `DOFUSDEX_PREREQUISITE` / `DOFUSDEX_MAIN` importées en L4 portent la
 * trame du client. On ne garde que celles-là (repli sur les chaînes historiques
 * uniquement si aucune n'existe), et on résout pour chaque quête :
 *   · le lien DofusDB (dofusdbId → URL officielle) ;
 *   · le lien DofusPourLesNoobs (champ stocké, ancienne chaîne au même dofusdbId/nom,
 *     sinon table locale issue du sitemap — aucun appel réseau à l'exécution).
 */
import NOOBS_LINKS from "@/data/dofus-noobs-links.json";

export type DofusFicheStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";

export type DofusFicheEntry = {
    id: string;
    name: string;
    level: number | null;
    entryKind: string;
    parentEntryId: string | null;
    stepOrder: number;
    isOptional: boolean;
    isDungeon: boolean;
    status: DofusFicheStatus;
    dofusdbUrl: string | null;
    noobsUrl: string | null;
};

export type DofusFicheChain = {
    id: string;
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
    entries: DofusFicheEntry[];
};

type RawEntry = {
    id: string;
    name?: string | null;
    level?: number | null;
    entryKind?: string | null;
    parentEntryId?: string | null;
    stepOrder?: number | null;
    isOptional?: boolean | null;
    isDungeon?: boolean | null;
    status?: string | null;
    dofusdbId?: number | null;
    dofusdbUrl?: string | null;
    dofuspourlesnoobsUrl?: string | null;
    externalRef?: string | null;
};

type RawChain = {
    id: string;
    sectionType?: string | null;
    sectionName?: string | null;
    description?: string | null;
    chainOrder?: number | null;
    entries?: RawEntry[] | null;
};

const OFFICIAL_SECTION_TYPES = new Set(["DOFUSDEX_PREREQUISITE", "DOFUSDEX_MAIN"]);

/** Clé insensible aux accents/casse/ponctuation (même règle que le générateur de liens). */
export function dofusNoobsKey(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/rsquooelig/g, "oe")
        .replace(/ccedila/g, "c")
        .replace(/[^a-z0-9]/g, "");
}

const NOOBS_BY_KEY = new Map<string, string>();
for (const [name, url] of Object.entries(NOOBS_LINKS as Record<string, string>)) {
    const key = dofusNoobsKey(name);
    if (key && !NOOBS_BY_KEY.has(key)) NOOBS_BY_KEY.set(key, url);
}
const NOOBS_BY_NAME = new Map(Object.entries(NOOBS_LINKS as Record<string, string>));

function safeHttpsUrl(raw: unknown, hostSuffix: string): string | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    try {
        const url = new URL(raw.trim());
        if (url.protocol !== "https:") return null;
        const host = url.hostname.toLowerCase();
        if (host !== hostSuffix && !host.endsWith(`.${hostSuffix}`)) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function toStatus(value: unknown): DofusFicheStatus {
    return value === "COMPLETED" || value === "IN_PROGRESS" ? value : "NOT_STARTED";
}

export function resolveNoobsUrl(name: string | null | undefined, explicit?: unknown): string | null {
    const direct = safeHttpsUrl(explicit, "dofuspourlesnoobs.com");
    if (direct) return direct;
    const rawName = String(name ?? "").trim();
    if (!rawName) return null;
    const byName = NOOBS_BY_NAME.get(rawName);
    if (byName) return byName;
    return NOOBS_BY_KEY.get(dofusNoobsKey(rawName)) ?? null;
}

export function buildDofusFicheChains(chains: ReadonlyArray<RawChain>): DofusFicheChain[] {
    const allEntries = chains.flatMap((chain) => chain.entries ?? []);

    // Liens portés par les anciennes chaînes / entrées réutilisées (même dofusdbId ou même nom).
    const legacyNoobsByDbId = new Map<number, string>();
    const legacyNoobsByName = new Map<string, string>();
    const legacyDbUrlByDbId = new Map<number, string>();
    const legacyDbUrlByName = new Map<string, string>();
    for (const entry of allEntries) {
        const noobs = safeHttpsUrl(entry.dofuspourlesnoobsUrl, "dofuspourlesnoobs.com")
            ?? safeHttpsUrl(entry.externalRef, "dofuspourlesnoobs.com");
        const dbUrl = safeHttpsUrl(entry.dofusdbUrl, "dofusdb.fr");
        if (entry.dofusdbId) {
            if (noobs) legacyNoobsByDbId.set(entry.dofusdbId, noobs);
            if (dbUrl) legacyDbUrlByDbId.set(entry.dofusdbId, dbUrl);
        }
        const key = dofusNoobsKey(entry.name);
        if (key) {
            if (noobs && !legacyNoobsByName.has(key)) legacyNoobsByName.set(key, noobs);
            if (dbUrl && !legacyDbUrlByName.has(key)) legacyDbUrlByName.set(key, dbUrl);
        }
    }

    const official = chains.filter((chain) => OFFICIAL_SECTION_TYPES.has(String(chain.sectionType ?? "")));
    const source = official.length > 0 ? official : chains;

    return source
        .map((chain) => ({
            id: chain.id,
            sectionType: String(chain.sectionType ?? "MAIN_CHAIN"),
            sectionName: (chain.sectionName ?? "").trim() || "Trame Dofus",
            description: chain.description ?? null,
            chainOrder: chain.chainOrder ?? 0,
            entries: [...(chain.entries ?? [])]
                .sort((a, b) => (a.stepOrder ?? 0) - (b.stepOrder ?? 0) || String(a.id).localeCompare(String(b.id)))
                .map((entry): DofusFicheEntry => {
                    const entryKind = entry.entryKind === "ACHIEVEMENT" ? "ACHIEVEMENT" : "QUEST";
                    const key = dofusNoobsKey(entry.name);
                    const dbFromLegacy =
                        (entry.dofusdbId ? legacyDbUrlByDbId.get(entry.dofusdbId) : undefined) ??
                        (key ? legacyDbUrlByName.get(key) : undefined);
                    const generatedDb =
                        entry.dofusdbId
                            ? `https://dofusdb.fr/fr/database/${entryKind === "ACHIEVEMENT" ? "achievement" : "quest"}/${entry.dofusdbId}`
                            : null;
                    const dofusdbUrl =
                        safeHttpsUrl(entry.dofusdbUrl, "dofusdb.fr") ?? dbFromLegacy ?? generatedDb ?? null;
                    const noobsUrl =
                        entryKind === "ACHIEVEMENT"
                            ? null
                            : resolveNoobsUrl(entry.name, entry.dofuspourlesnoobsUrl)
                                ?? safeHttpsUrl(entry.externalRef, "dofuspourlesnoobs.com")
                                ?? (entry.dofusdbId ? legacyNoobsByDbId.get(entry.dofusdbId) : undefined)
                                ?? (key ? legacyNoobsByName.get(key) : undefined)
                                ?? null;
                    return {
                        id: entry.id,
                        name: entry.name ?? "Quête",
                        level: typeof entry.level === "number" ? entry.level : null,
                        entryKind,
                        parentEntryId: entry.parentEntryId ?? null,
                        stepOrder: entry.stepOrder ?? 0,
                        isOptional: !!entry.isOptional,
                        isDungeon: !!entry.isDungeon,
                        status: toStatus(entry.status),
                        dofusdbUrl,
                        noobsUrl,
                    };
                }),
        }))
        .sort((a, b) => {
            const rank = (type: string) => (type === "DOFUSDEX_PREREQUISITE" ? 0 : 1);
            return rank(a.sectionType) - rank(b.sectionType) || a.chainOrder - b.chainOrder || a.id.localeCompare(b.id);
        });
}
