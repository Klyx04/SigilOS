/**
 * Game Data Seed Script
 * 
 * Production-grade seeding with:
 * - Transaction safety
 * - Rollback on error
 * - Detailed logging
 * - Idempotent operations (safe to run multiple times)
 * - Zero data loss
 */

import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import 'dotenv/config';
import { legendaryItems } from './legendary-items';
import { getIgnoredChallenges, getIgnoredDungeons, isIgnoredChallenge, isIgnoredDungeon } from '@/lib/game-data-ignores';
import { resolveUniqueDungeonSlug } from '@/server/game/dungeon-slug';
import { attachCompletionAchievement, ensureCompletionChallengeId } from '@/server/dungeon-completion';

// Clean helper for environment variables
const cleanEnv = (val: string | undefined) => {
    if (!val) return '';
    return val.replace(/^['"]|['"]$/g, '').trim();
};

// URL construction logic (aligned with prisma.config.js)
const getConnectionString = () => {
    if (process.env.DATABASE_URL) {
        return cleanEnv(process.env.DATABASE_URL);
    }

    const user = cleanEnv(process.env.POSTGRES_USER) || 'sigiluser';
    const pwd = cleanEnv(process.env.POSTGRES_PASSWORD);
    const db_name = cleanEnv(process.env.POSTGRES_DB) || 'sigilos';
    const host = process.env.DB_HOST || (process.env.NODE_ENV === 'production' ? 'db-beta' : 'localhost');
    const port = process.env.DB_PORT || '5432';

    const scheme = "postgres" + "ql://";
    return `${scheme}${encodeURIComponent(user)}:${encodeURIComponent(pwd)}@${host}:${port}/${db_name}?schema=public`;
};

// Prisma client will be instantiated inside main() for better reliability.
let db: PrismaClient;

interface SeedData {
    version: string;
    exportedAt: string;
    exportedBy?: string;
    data: {
        zones?: any[];
        families?: any[];
        challenges?: any[];
        dungeons?: any[];
        bounties?: any[];
        monsters?: any[];
        titans?: any[];
    };
}

const SEED_FILE = join(__dirname, 'game-data.json');

async function main() {
    const connectionString = getConnectionString();

    // Initialize Prisma with Adapter
    const pool = new Pool({ connectionString });
    const adapter = new PrismaPg(pool);
    db = new PrismaClient({ adapter });

    console.error('🌱 [SEED] Starting game data seeding...');
    console.error(`📂 [SEED] Reading: ${SEED_FILE}`);

    // Check file exists
    if (!existsSync(SEED_FILE)) {
        console.error('⚠️  [SEED] No seed file found. Skipping...');
        console.error('💡 [SEED] Export data from /god/game-data to generate seed file.');
        return;
    }

    // Parse seed data
    let seedData: SeedData;
    try {
        const fileContent = readFileSync(SEED_FILE, 'utf-8');
        seedData = JSON.parse(fileContent);
    } catch (error) {
        console.error('❌ [SEED] Failed to parse seed file:', error);
        throw new Error('Invalid seed file format');
    }

    // Validate structure
    if (!seedData.version || !seedData.data) {
        throw new Error('Invalid seed data structure (missing version or data)');
    }

    console.log(`✅ [SEED] Loaded version ${seedData.version}`);
    console.log(`📅 [SEED] Data exported at: ${seedData.exportedAt}`);

    let totalProcessed = 0;
    let totalSkipped = 0;
    let totalCreated = 0;
    let totalUpdated = 0;

    // Transaction: All or nothing
    await db.$transaction(async (tx) => {
        // Maps for ID resolution
        const zoneIdMap = new Map<string, string>();
        const challengeIdMap = new Map<string, string>();
        const familyIdMap = new Map<string, string>();

        // === ZONES ===
        if (seedData.data.zones && Array.isArray(seedData.data.zones)) {
            console.log(`\n🗺️  [ZONES] Processing ${seedData.data.zones.length} zones...`);

            for (const zone of seedData.data.zones) {
                if (!zone.name) {
                    console.warn('⚠️  [ZONES] Skipping zone without name:', zone);
                    totalSkipped++;
                    continue;
                }

                try {
                    const existing = await tx.zone.findUnique({
                        where: { name: zone.name }
                    });

                    const upsertedZone = await tx.zone.upsert({
                        where: { name: zone.name },
                        update: {
                            level: zone.level,
                            dpnlUrl: zone.dpnlUrl,
                        },
                        create: {
                            name: zone.name,
                            level: zone.level,
                            dpnlUrl: zone.dpnlUrl,
                        }
                    });

                    // Map JSON ID to DB ID
                    zoneIdMap.set(zone.id, upsertedZone.id);

                    if (existing) {
                        console.log(`  ✏️  Updated: ${zone.name}`);
                        totalUpdated++;
                    } else {
                        console.log(`  ➕ Created: ${zone.name}`);
                        totalCreated++;
                    }
                    totalProcessed++;
                } catch (error) {
                    console.error(`  ❌ Error processing zone "${zone.name}":`, error);
                    throw error; // Rollback transaction
                }
            }
        }

        // === MONSTER FAMILIES ===
        if (seedData.data.families && Array.isArray(seedData.data.families)) {
            console.log(`\n🦎 [FAMILIES] Processing ${seedData.data.families.length} families...`);

            for (const family of seedData.data.families) {
                if (!family.name) {
                    console.warn('⚠️  [FAMILIES] Skipping family without name:', family);
                    totalSkipped++;
                    continue;
                }

                try {
                    const existing = await tx.monsterFamily.findUnique({
                        where: { name: family.name }
                    });

                    const upsertedFamily = await tx.monsterFamily.upsert({
                        where: { name: family.name },
                        update: {
                            description: family.description,
                            imageUrl: family.imageUrl,
                            zones: family.zoneIds ? {
                                set: family.zoneIds
                                    .map((id: string) => zoneIdMap.get(id))
                                    .filter((id: string | undefined): id is string => !!id)
                                    .map((id: string) => ({ id }))
                            } : undefined
                        },
                        create: {
                            name: family.name,
                            description: family.description,
                            imageUrl: family.imageUrl,
                            zones: family.zoneIds ? {
                                connect: family.zoneIds
                                    .map((id: string) => zoneIdMap.get(id))
                                    .filter((id: string | undefined): id is string => !!id)
                                    .map((id: string) => ({ id }))
                            } : undefined
                        }
                    });
                    if (family.id) familyIdMap.set(String(family.id), upsertedFamily.id);

                    if (existing) {
                        console.log(`  ✏️  Updated: ${family.name}`);
                        totalUpdated++;
                    } else {
                        console.log(`  ➕ Created: ${family.name}`);
                        totalCreated++;
                    }
                    totalProcessed++;
                } catch (error) {
                    console.error(`  ❌ Error processing family "${family.name}":`, error);
                    throw error;
                }
            }
        }

        // === MONSTERS (bestiaire 3.8 absent des familles déjà synchronisées) ===
        if (seedData.data.monsters && Array.isArray(seedData.data.monsters)) {
            console.log(`\n🐾 [MONSTERS] Processing ${seedData.data.monsters.length} monsters...`);
            for (const monster of seedData.data.monsters) {
                if (!monster?.name) continue;
                // Mapping famille par id JSON, puis par nom (les ids d'export peuvent différer
                // entre environnements), puis lecture directe en base si besoin.
                let resolvedFamilyId = monster.familyId ? familyIdMap.get(String(monster.familyId)) : undefined;
                if (!resolvedFamilyId && monster.familyName) {
                    const byName = seedData.data.families?.find((f: any) => f.name === monster.familyName);
                    if (byName?.id) resolvedFamilyId = familyIdMap.get(String(byName.id));
                }
                if (!resolvedFamilyId && monster.familyName) {
                    const found = await tx.monsterFamily.findUnique({ where: { name: String(monster.familyName) }, select: { id: true } });
                    resolvedFamilyId = found?.id;
                }
                if (!resolvedFamilyId) continue;
                const existing = await tx.monster.findFirst({ where: { name: monster.name, familyId: resolvedFamilyId } });
                if (existing) {
                    await tx.monster.update({
                        where: { id: existing.id },
                        data: {
                            level: monster.level ?? existing.level,
                            imageUrl: monster.imageUrl ?? existing.imageUrl,
                        },
                    });
                } else {
                    await tx.monster.create({
                        data: {
                            name: monster.name,
                            familyId: resolvedFamilyId,
                            level: monster.level ?? null,
                            imageUrl: monster.imageUrl ?? null,
                        },
                    });
                }
                totalProcessed++;
            }
        }

        // === CHALLENGES ===
        if (seedData.data.challenges && Array.isArray(seedData.data.challenges)) {
            console.log(`\n⚔️  [CHALLENGES] Processing ${seedData.data.challenges.length} challenges...`);

            /* 🛡️ Anti-résurrection (27/09/2026) : ce que le God a supprimé à la main est mémorisé
               dans `ignored-challenges.json` — le seed ne le recrée pas. */
            const ignoredChallenges = getIgnoredChallenges();

            for (const challenge of seedData.data.challenges) {
                if (!challenge.slug) {
                    console.warn('⚠️  [CHALLENGES] Skipping challenge without slug:', challenge);
                    totalSkipped++;
                    continue;
                }

                if (isIgnoredChallenge(challenge.slug, ignoredChallenges)) {
                    console.log(`  🚫 Ignoré (supprimé à la main) : ${challenge.name ?? challenge.slug}`);
                    totalSkipped++;
                    continue;
                }

                try {
                    const existing = await tx.challenge.findUnique({
                        where: { slug: challenge.slug }
                    });

                    // Remove deprecated fields
                    const { difficulty, ...cleanChallenge } = challenge;

                    const upsertedChallenge = await tx.challenge.upsert({
                        where: { slug: challenge.slug },
                        update: {
                            name: cleanChallenge.name,
                            description: cleanChallenge.description,
                            iconUrl: cleanChallenge.iconUrl,
                            conditions: cleanChallenge.conditions,
                        },
                        create: {
                            name: cleanChallenge.name,
                            slug: cleanChallenge.slug,
                            description: cleanChallenge.description,
                            iconUrl: cleanChallenge.iconUrl,
                            conditions: cleanChallenge.conditions,
                        }
                    });

                    // Map JSON ID to DB ID
                    challengeIdMap.set(challenge.id, upsertedChallenge.id);

                    if (existing) {
                        console.log(`  ✏️  Updated: ${challenge.name}`);
                        totalUpdated++;
                    } else {
                        console.log(`  ➕ Created: ${challenge.name}`);
                        totalCreated++;
                    }
                    totalProcessed++;
                } catch (error) {
                    console.error(`  ❌ Error processing challenge "${challenge.slug}":`, error);
                    throw error;
                }
            }
        }

        // === DUNGEONS ===
        if (seedData.data.dungeons && Array.isArray(seedData.data.dungeons)) {
            console.log(`\n🏰 [DUNGEONS] Processing ${seedData.data.dungeons.length} dungeons...`);

            /* 🛡️ Anti-résurrection (27/09/2026) : les donjons supprimés à la main sont mémorisés
               dans `ignored-dungeons.json` — le seed ne les recrée pas (c'était la cause n°1 des
               « choses qui se recréent à chaque déploiement »). */
            const ignoredDungeons = getIgnoredDungeons();

            /* Pseudo-succès **« Donjon validé »** (25/10/2026) : les doubles boss n'ont aucun succès
               propre — DofusDB ne les liste pas. Ce challenge unique rend la coche « je l'ai fait »
               possible. Il n'est **rendu** que s'il est le seul succès du donjon. */
            const completionChallengeId = await ensureCompletionChallengeId(tx);

            for (const dungeon of seedData.data.dungeons) {
                if (!dungeon.name) {
                    console.warn('⚠️  [DUNGEONS] Skipping dungeon without name:', dungeon);
                    totalSkipped++;
                    continue;
                }

                if (isIgnoredDungeon({ name: dungeon.name, bossName: dungeon.bossName }, ignoredDungeons)) {
                    console.log(`  🚫 Ignoré (supprimé à la main) : ${dungeon.name} / ${dungeon.bossName}`);
                    totalSkipped++;
                    continue;
                }

                if (!dungeon.bossName) {
                    console.warn(`⚠️  [DUNGEONS] Skipping dungeon "${dungeon.name}" without bossName (required for unique key).`);
                    totalSkipped++;
                    continue;
                }

                try {
                    const existing = await tx.dungeon.findUnique({
                        where: { name_bossName: { name: dungeon.name, bossName: dungeon.bossName } }
                    });

                    const upsertedDungeon = await tx.dungeon.upsert({
                        where: { name_bossName: { name: dungeon.name, bossName: dungeon.bossName } },
                        update: {
                            bossName: dungeon.bossName,
                            level: dungeon.level,
                            dpnlUrl: dungeon.dpnlUrl,
                            imageUrl: dungeon.imageUrl,
                            isExpedition: dungeon.isExpedition,
                            expeditionModes: dungeon.expeditionModes,
                            expeditionMechanics: dungeon.expeditionMechanics,
                            ...(dungeon.dofusdbId != null ? { dofusdbId: dungeon.dofusdbId } : {}),
                            ...(dungeon.mapId != null ? { mapId: dungeon.mapId } : {}),
                            ...(dungeon.isOcreQuest != null ? { isOcreQuest: dungeon.isOcreQuest } : {}),
                        },
                        create: {
                            name: dungeon.name,
                            bossName: dungeon.bossName,
                            /* Slug public `/boss/<slug>` — colonne REQUISE et UNIQUE : sans lui,
                               Prisma rejette l'upsert AVANT de savoir si la ligne existe
                               (« Argument `slug` is missing ») et la transaction annule TOUTE
                               la synchronisation (mesure prod du 22/10/2026 sur un donjon neuf).
                               Même règle que le God, le siphon et le backfill : une seule. */
                            slug: await resolveUniqueDungeonSlug(dungeon.bossName, { client: tx }),
                            level: dungeon.level,
                            dpnlUrl: dungeon.dpnlUrl,
                            imageUrl: dungeon.imageUrl,
                            isExpedition: dungeon.isExpedition ?? false,
                            expeditionModes: dungeon.expeditionModes,
                            expeditionMechanics: dungeon.expeditionMechanics,
                            dofusdbId: dungeon.dofusdbId ?? null,
                            mapId: dungeon.mapId ?? null,
                            isOcreQuest: dungeon.isOcreQuest ?? false,
                        }
                    });

                    // Seed achievements if present
                    if (dungeon.achievements && Array.isArray(dungeon.achievements)) {
                        for (const ach of dungeon.achievements) {
                            if (!ach.challengeId) continue;

                            // Ensure current database ID is used
                            const dbChallengeId = challengeIdMap.get(ach.challengeId);
                            if (!dbChallengeId) {
                                console.warn(`  ⚠️  Challenge ID not found for ach: ${ach.challengeId}. Skipping achievement.`);
                                continue;
                            }

                            await tx.dungeonAchievement.upsert({
                                where: {
                                    dungeonId_challengeId: {
                                        dungeonId: upsertedDungeon.id,
                                        challengeId: dbChallengeId
                                    }
                                },
                                update: {
                                    points: ach.points
                                },
                                create: {
                                    dungeonId: upsertedDungeon.id,
                                    challengeId: dbChallengeId,
                                    points: ach.points
                                }
                            });
                        }
                    }

                    /* Donjon **sans aucun succès** (double boss, expédition…) : on rattache le
                       pseudo-succès « Donjon validé » — la coche « je l'ai fait » redevient possible. */
                    if (!dungeon.achievements || dungeon.achievements.length === 0) {
                        await attachCompletionAchievement(tx, upsertedDungeon.id, completionChallengeId);
                    }

                    if (existing) {
                        console.log(`  ✏️  Updated: ${dungeon.name} (${dungeon.achievements?.length || 0} achievements)`);
                        totalUpdated++;
                    } else {
                        console.log(`  ➕ Created: ${dungeon.name} (${dungeon.achievements?.length || 0} achievements)`);
                        totalCreated++;
                    }
                    totalProcessed++;
                } catch (error) {
                    console.error(`  ❌ Error processing dungeon "${dungeon.name}":`, error);
                    throw error;
                }
            }
        }

        // === TITANS ===
        if (seedData.data.titans && Array.isArray(seedData.data.titans)) {
            console.log(`\n👑 [TITANS] Processing ${seedData.data.titans.length} titans...`);
            for (const titan of seedData.data.titans) {
                if (!titan?.slug || !titan?.name) continue;
                // Upsert idempotent : slug d'abord, puis dofusdbId (un Titan déjà seedé
                // sous un ancien slug est corrigé au lieu de créer un doublon).
                const bySlug = await tx.titan.findUnique({ where: { slug: titan.slug } });
                const existing = bySlug ?? (titan.dofusdbId != null
                    ? await tx.titan.findFirst({ where: { dofusdbId: titan.dofusdbId } })
                    : null);
                const update: any = {
                    name: titan.name,
                    level: titan.level ?? 200,
                    zone: titan.zone ?? null,
                    mapName: titan.mapName ?? null,
                    dofusdbId: titan.dofusdbId ?? null,
                };
                if (titan.imageUrl) update.imageUrl = titan.imageUrl;
                if (existing) {
                    if (existing.slug !== titan.slug) update.slug = titan.slug;
                    await tx.titan.update({ where: { id: existing.id }, data: update });
                } else {
                    await tx.titan.create({
                        data: {
                            ...update,
                            slug: titan.slug,
                            description: titan.description ?? null,
                            imageUrl: titan.imageUrl ?? null,
                            dpnlUrl: titan.dpnlUrl ?? null,
                            dofensiveUrl: titan.dofensiveUrl ?? null,
                            dofuspourlesnoobsUrl: titan.dofuspourlesnoobsUrl ?? null,
                            questName: titan.questName ?? null,
                            questUrl: titan.questUrl ?? null,
                            scheduleConfig: titan.scheduleConfig ?? {},
                            seasonBosses: titan.seasonBosses ?? [],
                            seasons: titan.seasons ?? [],
                            currentSeason: titan.currentSeason ?? null,
                            maxMembers: titan.maxMembers ?? 4,
                            isPermanent: titan.isPermanent ?? true,
                        },
                    });
                }
                totalProcessed++;
            }
        }

        // === BOUNTIES ===
        if (seedData.data.bounties && Array.isArray(seedData.data.bounties)) {
            console.log(`\n🎯 [BOUNTIES] Processing ${seedData.data.bounties.length} bounties...`);

            for (const bounty of seedData.data.bounties) {
                if (!bounty.name) {
                    console.warn('⚠️  [BOUNTIES] Skipping bounty without name:', bounty);
                    totalSkipped++;
                    continue;
                }

                try {
                    // `Bounty.name` n'est plus unique (chantier « Avis de recherche » : 3 avis
                    // homonymes « Ronce » 3530/3555/3531) ⇒ l'upsert par nom n'est plus possible.
                    const existing = await tx.bounty.findFirst({
                        where: { name: bounty.name }
                    });

                    const bountyData = {
                        level: bounty.level,
                        zoneName: bounty.zoneName,
                        imageUrl: bounty.imageUrl,
                        reward: bounty.reward,
                        levelMin: bounty.levelMin,
                        levelMax: bounty.levelMax,
                        dpnlUrl: bounty.dpnlUrl,
                        doplons: bounty.doplons || 0,
                        rewardType: bounty.rewardType || "Doplon",
                        milice: bounty.milice,
                        mechanics: bounty.mechanics,
                        mapUrl: bounty.mapUrl,
                        rewards: bounty.rewards || [],
                    };

                    if (existing) {
                        await tx.bounty.update({ where: { id: existing.id }, data: bountyData });
                    } else {
                        await tx.bounty.create({ data: { name: bounty.name, ...bountyData } });
                    }

                    if (existing) {
                        console.log(`  ✏️  Updated: ${bounty.name}`);
                        totalUpdated++;
                    } else {
                        console.log(`  ➕ Created: ${bounty.name}`);
                        totalCreated++;
                    }
                    totalProcessed++;
                } catch (error) {
                    console.error(`  ❌ Error processing bounty "${bounty.name}":`, error);
                    throw error;
                }
            }
        }

        // === LEGENDARY ITEMS ===
        console.log(`\n✨ [LEGENDARY] Seeding ${legendaryItems.length} legendary items...`);
        for (const item of legendaryItems) {
            const existing = await tx.legendaryItem.findUnique({
                where: { name: item.name }
            });

            await tx.legendaryItem.upsert({
                where: { name: item.name },
                update: item,
                create: item
            });

            if (existing) {
                totalUpdated++;
            } else {
                totalCreated++;
            }
            totalProcessed++;
        }
    }, {
        maxWait: 10000, // 10s max wait for transaction lock
        timeout: 60000, // 60s total timeout
    });

    // Summary
    console.error('\n' + '='.repeat(60));
    console.error('✅ [SEED] Seeding completed successfully!');
    console.error(`📊 [SEED] Total processed: ${totalProcessed}`);
    console.error(`➕ [SEED] Created: ${totalCreated}`);
    console.error(`✏️  [SEED] Updated: ${totalUpdated}`);
    console.error(`⚠️  [SEED] Skipped: ${totalSkipped}`);
    console.error('='.repeat(60));
}

main()
    .catch((error) => {
        console.error('\n' + '='.repeat(60));
        console.error('❌ [SEED] Fatal error during seeding:');
        console.error('Name:', error.name);
        console.error('Message:', error.message);
        if (error.stack) {
            console.error('Stack trace:');
            console.error(error.stack);
        }
        console.error('='.repeat(60));
        console.error('⚠️  [SEED] Transaction rolled back. Database unchanged.');
        process.exit(1);
    })
    .finally(async () => {
        await db.$disconnect();
    });
