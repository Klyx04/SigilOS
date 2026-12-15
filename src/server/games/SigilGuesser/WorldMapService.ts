import fs from 'fs';
import path from 'path';
import { logger } from "@/lib/logger";

export interface MapData {
    id: number;
    x: number;
    y: number;
    worldMap: number;
    outdoor: boolean;
    subAreaId: number;
}

const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Correspondance mot à mot (avec variantes de pluriel français kw, kw+s, kw+x) pour les
// mots-clés simples, afin d'éviter les faux positifs de sous-chaîne (ex: "villa" qui
// matcherait à tort "village", "cave" qui matcherait "caverne"). Les phrases multi-mots
// (ex: "salle du trône", "map de combat") restent en correspondance de sous-chaîne.
function keywordMatch(name: string, keyword: string): boolean {
    if (keyword.includes(' ')) return name.includes(keyword);
    const variants = [keyword, keyword + 's', keyword + 'x'];
    return variants.some(v => new RegExp(`(^|[^a-zà-ÿ])${escapeRegExp(v)}($|[^a-zà-ÿ])`).test(name));
}

export class WorldMapService {
    private static instance: WorldMapService;
    private maps = new Map<number, MapData>();
    private playableMaps: MapData[] = [];
    private blacklist = new Set<number>();
    private isLoaded = false;

    private constructor() {}

    public static getInstance(): WorldMapService {
        if (!WorldMapService.instance) {
            WorldMapService.instance = new WorldMapService();
        }
        return WorldMapService.instance;
    }

    public loadData() {
        if (this.isLoaded) return;
        try {
            const filePath = path.join(process.cwd(), 'public', 'game-data', 'worldmap.json');
            const fileContent = fs.readFileSync(filePath, 'utf8');
            const data = JSON.parse(fileContent);

            // Source de vérité des mondes = `worlds.json` (comme la carte interactive).
            // `worldmap.json.worlds` n'est qu'un ancien sous-ensemble (3 lignes) : s'y fier
            // excluait les cartes Dofus 3 (id >= 200 000 000) du monde 1 — dont La Source.
            let declaredWorldIds = new Set<number>();
            try {
                const worldsPath = path.join(process.cwd(), 'public', 'game-data', 'worlds.json');
                const worldsRaw = JSON.parse(fs.readFileSync(worldsPath, 'utf8'));
                if (Array.isArray(worldsRaw)) {
                    declaredWorldIds = new Set(
                        worldsRaw
                            .map((w: any) => Number(w?.id))
                            .filter((id: number) => Number.isSafeInteger(id) && id > 0)
                    );
                }
            } catch {
                declaredWorldIds = new Set();
            }
            if (declaredWorldIds.size === 0) {
                declaredWorldIds = new Set((data.worlds || []).map((w: any) => Number(w.id)));
            }

            const excludedKeywords = [
                // General Interiors/Dungeons/Kanojedo
                "donjon", "tunnel", "souterrain", "cave", "crypt", "labyrinthe", 
                "bâtiment", "intérieur", "tactique", "défis", "arène", "mine", 
                "égout", "cellule", "prison", "temple", "salle", "château",
                "laboratoire", "secret", "caché", "salle du trône", "boss",
                "technique", "combat", "kolizéum", "kolyzéum", "tutoriel", "test", "base",
                "map de combat", "salle de boss", "salle du boss",
                "kanojédo", "kanojedo", "dojo", "havre-sac", "havre", "sac",
                
                // Divine Dimensions (Usually hard to guess/find)
                "dimension", "ecaflipus", "enutrosor", "srambad", "xelorium", 
                "écafli", "énutro", "sram", "xélor", "défi",
                
                // Specific Bosses/Areas
                "chaloeil", "vortex", "nidas", "reine des voleurs", "koutoulou", 
                "dantinéa", "meno", "merkab", "trône", "sommet", "antre",
                "fond de la mer", "profondeurs", "obscur", "sombre", "cachot",
                "laboratoire", "infirmerie", "forge", "atelier", "bibliothèque",
                "taverne", "maison", "villa", "palais", "résidence"
            ];

            const subAreaNames = new Map<number, string>();
            if (data.subareas) {
                // Also load subarea names from a different property if possible
                data.subareas.forEach((s: any) => {
                    const nameFR = s.nameFR || s.name_fr || (typeof s.name === 'string' ? s.name : s.name?.fr || "");
                    const name = nameFR.toLowerCase();
                    subAreaNames.set(s.id, name);
                });
            }

            this.playableMaps = []; // Clear current list for reload
            const seenCoords = new Set<string>();

            if (data.maps) {
                data.maps.forEach((m: any) => {
                    const subAreaName = subAreaNames.get(m.subAreaId) || "";
                    const isExcluded = excludedKeywords.some(key => keywordMatch(subAreaName, key));

                    // Strict check: must be outdoor AND from a primary world map AND not excluded by keyword
                    // Allowed worlds: Amakna(1), Incarnam(2), and valid external world maps.
                    // We exclude World 3 (Souterrains) and other known technical/interior worlds.
                    const isPlayableWorld = m.worldMap > 0 && m.worldMap !== 3;
                    
                    // Tactical / technical maps often have extreme IDs.
                    // NOTE: les mondes Dofus 3 (37, 40, 41, 43...) utilisent des IDs de cartes >= 200 000 000 ;
                    // toute carte rattachée à un monde déclaré dans `worlds.json` est jouable (La Source en 3.8).
                    const isTechnicalMap = m.id >= 200000000 && !declaredWorldIds.has(Number(m.worldMap));

                    // FIX KANOJEDO / [0, 0] BUG:
                    // In Dofus client dumps, unanchored interior/dungeon maps default to (0, 0).
                    // We discard any map falling back to (0, 0) and enforce 1 map per surface coordinate.
                    const isZeroFallback = m.x === 0 && m.y === 0;
                    const coordKey = `${m.worldMap}:${m.x}:${m.y}`;
                    const isDuplicateCoord = seenCoords.has(coordKey);
                    
                    if (m.outdoor && m.worldMap !== -1 && isPlayableWorld && !isExcluded && !isTechnicalMap && !isZeroFallback && !isDuplicateCoord) {
                        seenCoords.add(coordKey);
                        this.playableMaps.push({
                            id: m.id,
                            x: m.x,
                            y: m.y,
                            worldMap: m.worldMap,
                            outdoor: m.outdoor,
                            subAreaId: m.subAreaId
                        });
                    }
                    
                    this.maps.set(m.id, {
                        id: m.id,
                        x: m.x,
                        y: m.y,
                        worldMap: m.worldMap,
                        outdoor: m.outdoor,
                        subAreaId: m.subAreaId
                    });
                });
            }
            this.isLoaded = true;
            
            const stats: Record<number, number> = {};
            this.playableMaps.forEach(m => {
                stats[m.worldMap] = (stats[m.worldMap] || 0) + 1;
            });
            logger.info("[WorldMapService] Worldmap data loaded", { maps: this.maps.size, playable: this.playableMaps.length });
        } catch (error) {
            logger.error("[WorldMapService] Failed to load worldmap data", { error: String(error) });
        }
    }

    public getMap(id: number): MapData | undefined {
        return this.maps.get(id);
    }

    public getRandomMaps(count: number, mode: 'NORMAL' | 'SPECIAL' = 'NORMAL'): number[] {
        let filtered = this.playableMaps;
        
        // Apply blacklist filtering
        if (this.blacklist.size > 0) {
            filtered = filtered.filter(m => !this.blacklist.has(m.id));
        }

        if (mode === 'NORMAL') {
            // Normal mode is World of Twelve (Amakna)
            filtered = filtered.filter(m => m.worldMap === 1);
        } else {
            // Mode SPECIAL: Include Incarnam (World 2) and others if allowed, 
            // but we usually want to stay on identifiable maps.
            // Exclude World 1, World 19 (Mappemondes), World 29 (Ecaflip City)
            filtered = filtered.filter(m => m.worldMap !== 1 && m.worldMap !== 19 && m.worldMap !== 29);
        }

        if (filtered.length === 0) return [];

        const result: number[] = [];
        const usedSubAreas = new Set<number>();
        const usedWorlds = new Set<number>();
        const copy = [...filtered];
        
        while (result.length < count && copy.length > 0) {
            const idx = Math.floor(Math.random() * copy.length);
            const selectedMap = copy[idx];
            copy.splice(idx, 1); // Avoid duplicates
            
            // In NORMAL mode, ensure unique subArea per party
            if (mode === 'NORMAL' && selectedMap.subAreaId) {
                if (usedSubAreas.has(selectedMap.subAreaId)) {
                    continue; // Skip because we already have a map from this zone
                }
                usedSubAreas.add(selectedMap.subAreaId);
            }

            // In SPECIAL mode, ensure unique world per party (at least for the first 5 rounds)
            if (mode === 'SPECIAL') {
                if (usedWorlds.has(selectedMap.worldMap)) {
                    // If we have enough other worlds available, we skip this one
                    const availableOtherWorlds = copy.some(m => !usedWorlds.has(m.worldMap));
                    if (availableOtherWorlds) continue;
                }
                usedWorlds.add(selectedMap.worldMap);
            }
            
            result.push(selectedMap.id);
        }
        
        // Fallback if we couldn't find enough unique zones (highly unlikely)
        if (result.length < count) {
            const remaining = count - result.length;
            const fallbackFiltered = filtered.filter(m => !result.includes(m.id));
            for (let i = 0; i < remaining; i++) {
                if (fallbackFiltered.length === 0) break;
                const idx = Math.floor(Math.random() * fallbackFiltered.length);
                result.push(fallbackFiltered[idx].id);
                fallbackFiltered.splice(idx, 1);
            }
        }
        
        return result;
    }

    public calculateScore(mapId: number, guessX: number, guessY: number, guessWorldId: number): { distance: number, score: number } {
        const target = this.getMap(mapId);
        if (!target) return { distance: 1000, score: 0 };

        let distance = 1000;
        if (target.worldMap === guessWorldId) {
            const dx = guessX - target.x;
            const dy = guessY - target.y;
            // Dofus uses Manhattan distance for maps
            distance = Math.abs(dx) + Math.abs(dy);
        }

        const maxDistPossible = 100;
        let score = 0;
        if (distance < maxDistPossible) {
            score = Math.round(1000 * Math.pow(1 - distance / maxDistPossible, 2));
        }

        // Difficulty Bonus for exact guesses
        if (distance === 0) {
            // Standard bonus for server-side score calculation
            score += 250; 
        }

        return { distance, score };
    }

    public setBlacklist(ids: number[]) {
        this.blacklist = new Set(ids);
        logger.info("[WorldMapService] Blacklist updated", { mapCount: ids.length });
    }
}
