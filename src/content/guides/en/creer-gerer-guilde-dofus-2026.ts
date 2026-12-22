export const guide = {
    slug: "creer-gerer-guilde-dofus-2026",
    title: "Creating and Managing Your Dofus 3 Guild",
    description:
        "Create and manage a Dofus 3 guild: creation, ranks, hall, tiers × milestones, 1,890 XP, Guild Gratitude, Guildokens and raids (3.4–3.8).",
    publishedAt: "2026-08-02",
    updatedAt: "2026-12-22",
    draft: false,
    body: `
        <div class="callout callout-tip">
            <strong>Dofus Unity 2026 — Updates 3.4 to 3.8</strong>
            <p>This guide is based on the official guild mechanics after Updates 3.4, 3.6 and 3.8: end of automatic XP gifting, weekly missions, 5 tiers × 4 milestones, Guild Gratitude, Guildokens, Guild Hall and weekly raids.</p>
        </div>

        <h2>I. Creating Your Guild</h2>

        <div class="flex flex-col sm:flex-row items-start gap-6 my-6 p-5 rounded-2xl bg-surface border border-border">
            <div class="flex flex-col gap-3 text-sm text-foreground leading-relaxed">
                <p>Everything starts at the <strong>Guild Temple</strong> in <strong>[0, -8]</strong> (Crackler Mountain). The NPC <strong>Guilda</strong> sells the <strong>Guildalogem for 30,000 kamas</strong>. If you already own one, there is no need to buy another. Creation happens in the next room through the magic book: name, emblem and colors.</p>
                <ul class="text-xs text-muted-foreground space-y-1 mt-2">
                    <li>• Maximum capacity: <strong>350 members</strong></li>
                    <li>• Maximum level: <strong>20</strong> (i.e. <strong>1,890 cumulative XP</strong>)</li>
                    <li>• XP cap per week: <strong>100 points</strong> (resets every Tuesday at 7 am)</li>
                </ul>
            </div>
        </div>

        <h3>Starting costs and prerequisites</h3>
        <p>Prepare 30,000 kamas for the Guildalogem, a clear identity (name, emblem, motto) and at least one shared goal (PvM, quests, achievements, raids or social) to attract your first recruits. Consider listing your guild on the <a href="/guilds">SigilOS guild directory</a> afterwards.</p>

        <h2>II. Recruiting and Welcoming</h2>
        <p>From the Members tab, the leader sets the recruitment mode matching the guild's size and vibe:</p>
        <ul>
            <li><strong>Closed</strong>: no visible applications, direct invitation only.</li>
            <li><strong>Open automatic</strong>: any eligible player joins immediately via “Apply”.</li>
            <li><strong>Open manual</strong>: application submitted, then accepted or declined by an authorised member.</li>
        </ul>
        <h3>Onboarding the first 7 days</h3>
        <p>The first 24 hours do not yet grant access to weekly missions or Guild Kama donations. Use that window to introduce the hall, explain the active tier, share outing schedules and point the recruit to your <a href="/guides/gerer-discord-guilde-dofus">secure guild Discord server</a>.</p>

        <h2>III. Ranks and Rights</h2>
        <p>Four default ranks: <strong>Guild Master</strong>, <strong>Officer</strong>, <strong>Initiate</strong> and <strong>On Trial</strong>. The “On Trial” rank cannot be granted any right. Rights are grouped into <strong>5 families</strong>:</p>

        <table>
            <thead>
                <tr>
                    <th>Family of rights</th>
                    <th>Available permissions</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Members</strong></td>
                    <td>Recruitment, invitations, managing ranks and rights</td>
                </tr>
                <tr>
                    <td><strong>Activities</strong></td>
                    <td>Missions, purchases, guild hall, raids</td>
                </tr>
                <tr>
                    <td><strong>Log</strong></td>
                    <td>Guild message, internal information</td>
                </tr>
                <tr>
                    <td><strong>Paddock</strong></td>
                    <td>Use, layout, mount management</td>
                </tr>
                <tr>
                    <td><strong>Guild Chest</strong></td>
                    <td>Viewing, depositing, withdrawing</td>
                </tr>
            </tbody>
        </table>

        <h2>IV. The Guild Hall</h2>

        <div class="my-6 rounded-2xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_hall.jpg" alt="Dofus guild hall" class="w-full max-h-64 object-cover" />
        </div>

        <p>Each guild picks its hall among <strong>7 major cities</strong>. You can change it at any time, but with a <strong>1-hour cooldown</strong> between each switch. Halls are <strong>instanced</strong>: only the members of your guild can see each other inside.</p>

        <table>
            <thead>
                <tr>
                    <th>City</th>
                    <th>Coordinates</th>
                    <th>Merchant Room</th>
                    <th>Training Room</th>
                </tr>
            </thead>
            <tbody>
                <tr><td><strong>Amakna</strong></td><td>[-1, -1]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Astrub</strong></td><td>[1, -15]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Bonta</strong></td><td>[-35, -61]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Brakmar</strong></td><td>[-29, 37]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Frigost</strong></td><td>[-76, -34]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Pandala</strong></td><td>[19, -26]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
                <tr><td><strong>Sufokia</strong></td><td>[23, 23]</td><td>Lv. 2</td><td>Lv. 17</td></tr>
            </tbody>
        </table>

        <div class="callout callout-info">
            <strong>4 rooms in the hall</strong>
            <p><strong>Main Room</strong> (Zaap) · <strong>Mission Room</strong> (NPC Homer Cenary, expeditions) · <strong>Merchant Room</strong> (from level 2, merchant NPCs + chest) · <strong>Training Room</strong> (from level 17, Poutch Ingball)</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
            <div class="rounded-xl overflow-hidden border border-border">
                <img src="/images/guides/guilde/guild_hall_int.png" alt="Guild hall interior appearances" class="w-full h-40 object-cover" />
                <p class="text-xs text-muted-foreground p-3">5 interior appearances available per hall — the façade evolves automatically with the guild level.</p>
            </div>
            <div class="rounded-xl overflow-hidden border border-border">
                <img src="/images/guides/guilde/guild_niveaux.jpg" alt="Guild levels and bonuses" class="w-full h-40 object-cover" />
                <p class="text-xs text-muted-foreground p-3">Each guild level (max 20) unlocks bonuses for every member.</p>
            </div>
        </div>

        <h2>V. Progressing Your Guild — Tiers, Milestones and XP</h2>
        <p>
            Guild experience comes exclusively from <strong>weekly missions</strong> and raids. Each guild selects an <strong>activity tier (1 to 5)</strong> that sets thresholds for the <strong>4 milestones</strong> of the shared gauge. The cycle resets <strong>every Tuesday at 7 am</strong>. Reaching max level (<strong>20</strong>) requires <strong>1,890 cumulative XP</strong>, capped strictly at <strong>100 XP per week</strong>.
        </p>

        <div class="my-4 rounded-xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_palier.png" alt="Choosing the activity tier" class="w-full object-cover max-h-48" />
        </div>

        <h3>Complete table: 5 tiers × 4 milestones</h3>
        <table>
            <thead>
                <tr>
                    <th>Tier</th>
                    <th>Suggested actives</th>
                    <th>Milestone 1</th>
                    <th>Milestone 2</th>
                    <th>Milestone 3</th>
                    <th>Milestone 4 (max)</th>
                    <th>XP M1 (+4/step)</th>
                    <th>Gratitude M1 (+1/step)</th>
                    <th>Mission reroll cost</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>Tier 1</strong></td>
                    <td>~10</td>
                    <td><strong>5,000</strong></td>
                    <td>10,000</td>
                    <td>16,000</td>
                    <td>25,000</td>
                    <td>40 XP</td>
                    <td>10 (+1/step)</td>
                    <td>50 G.K.</td>
                </tr>
                <tr>
                    <td><strong>Tier 2</strong></td>
                    <td>~30</td>
                    <td><strong>25,000</strong></td>
                    <td>38,000</td>
                    <td>54,000</td>
                    <td>75,000</td>
                    <td>52 XP</td>
                    <td>13 (+1/step)</td>
                    <td>150 G.K.</td>
                </tr>
                <tr>
                    <td><strong>Tier 3</strong></td>
                    <td>~50</td>
                    <td><strong>75,000</strong></td>
                    <td>95,000</td>
                    <td>120,000</td>
                    <td>150,000</td>
                    <td>64 XP</td>
                    <td>16 (+1/step)</td>
                    <td>250 G.K.</td>
                </tr>
                <tr>
                    <td><strong>Tier 4</strong></td>
                    <td>~100</td>
                    <td><strong>150,000</strong></td>
                    <td>190,000</td>
                    <td>235,000</td>
                    <td>300,000</td>
                    <td>76 XP</td>
                    <td>19 (+1/step)</td>
                    <td>500 G.K.</td>
                </tr>
                <tr>
                    <td><strong>Tier 5</strong></td>
                    <td>~150</td>
                    <td><strong>300,000</strong></td>
                    <td>360,000</td>
                    <td>425,000</td>
                    <td>500,000</td>
                    <td>88 XP</td>
                    <td>22 (+1/step)</td>
                    <td>750 G.K.</td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-warning">
            <strong>The first milestone matters most (~80% of rewards)</strong>
            <p>Milestones 2, 3 and 4 only add <strong>+4 guild XP</strong> and <strong>+1 Guild Gratitude</strong> each. Your weekly priority is therefore to lock in <strong>Milestone 1</strong> without burning out members on an oversized tier. Going from level 1 to 20 with Tier 5 Milestone 4 (100 XP/week) takes roughly <strong>19 weeks</strong>; a steady Tier 2–3 pace takes around 7 to 9 months.</p>
        </div>

        <div class="callout callout-important">
            <strong>Guild Gratitude: claim before Tuesday reset!</strong>
            <p>To earn Guild Gratitude from a reached milestone, each player must complete <strong>at least one mission</strong> during the week. Rewards must be <strong>claimed manually from the Missions tab chest before Tuesday 7 am</strong>: any unclaimed Gratitude is permanently lost on reset.</p>
        </div>
        <h2>VI. Guild Missions</h2>

        <div class="my-4 rounded-xl overflow-hidden border border-border">
            <img src="/images/guides/guilde/guild_missions.png" alt="Mission selection interface" class="w-full object-cover max-h-56" />
        </div>

        <div class="callout callout-info">
            <strong>Participation requirement</strong>
            <p>You must have been in the guild for <strong>at least 24 hours</strong> to take part in missions.</p>
        </div>

        <p>12 standard missions per week, spread across several categories: <strong>Dungeon</strong>, <strong>Culling</strong>, <strong>Anomaly</strong>, <strong>Infinite Dreams</strong>, <strong>Guild Contracts</strong> and <strong>Special</strong>. You choose the tier and the categories your guild prefers.</p>
        <ul>
            <li>A character <strong>cannot complete the same mission twice</strong>.</li>
            <li>Flag a mission with the star icon to show your interest.</li>
            <li>A tier change only takes effect <strong>the following week</strong>.</li>
        </ul>

        <h2>VII. Guildokens and Guild Kamas</h2>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 my-6">
            <div class="p-5 rounded-xl bg-surface border border-amber-500/20">
                <strong class="text-amber-300 text-sm block mb-2">🪙 Guildokens</strong>
                <p class="text-xs text-muted-foreground">Earned by completing missions. Can be traded for cosmetic rewards (ornaments, titles, hall decoration…) with the Guildoken Lover in the hall.</p>
            </div>
            <div class="p-5 rounded-xl bg-surface border border-purple-500/20">
                <strong class="text-purple-300 text-sm block mb-2">💰 Guild Kamas</strong>
                <p class="text-xs text-muted-foreground">Donations: <strong>10,000-kama</strong> increments, max 50,000/week/account (after 24h of membership). 10,000 kamas = 10 Guild Kamas. Used to reroll missions and buy bonuses and raids.</p>
            </div>
        </div>

        <h2>VIII. Guild Raids (Update 3.6)</h2>
        <p>Raids are bought in the guild shop with <strong>Guild Kamas</strong>. You do not need to belong to the organising guild to take part.</p>

        <table>
            <thead>
                <tr>
                    <th>Raid</th>
                    <th>Players</th>
                    <th>Duration</th>
                    <th>Cost</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong><a href="/guides/raid-sanctuaire-jardins-eternels-dofus-guide">Eternal Gardens Sanctuary</a></strong></td>
                    <td>8 to 16</td>
                    <td>~2 hours</td>
                    <td>480 Guild Kamas</td>
                </tr>
                <tr>
                    <td><strong><a href="/guides/raid-gigalodon-dofus-guide">Gigalodon's Chasm</a></strong></td>
                    <td>8 to 12</td>
                    <td>~1 hour</td>
                    <td>360 Guild Kamas</td>
                </tr>
            </tbody>
        </table>

        <div class="callout callout-info">
            <strong>Raid rewards</strong>
            <p>They depend on the score obtained: resources, XP and Guildokens. You may help allies across multiple runs, but rewards cap at <strong>one raid track per week</strong> (choose between the two). Your guild's best score counts for the weekly leaderboard (resets Tuesday morning).</p>
        </div>

        <h2>IX. Human organisation: keeping a guild alive</h2>
        <h3>Delegating cleanly without burning out</h3>
        <p>A leader handling recruitment, missions, raids and conflicts alone eventually burns out. Assign crisp officer roles: one lead for <strong>recruitment and onboarding</strong>, one for <strong>missions / Guild Kama treasury</strong>, and one or two <strong>outing / raid leads</strong>. Structure channels and permissions with our <a href="/guides/gerer-discord-guilde-dofus">Dofus guild Discord guide</a>.</p>
        <h3>Setting short, readable rules</h3>
        <p>A solid charter fits in 5 lines: respect and anti-toxicity, clear chest and loot sharing rules, policy for extended absences, transparency around mission rerolls, and anti-phishing safety (never click suspicious external links or Discord QR codes). Take advantage of the community tools and Zaap autopilot added in Update 3.8 alongside your guild routines.</p>

        <h2>Organisation Tips</h2>

        <div class="callout callout-tip">
            <strong>Weekly rhythm</strong>
            <p>The week resets on <strong>Tuesday at 7 am</strong>. Assign the 12 missions early in the cycle, then send a Sunday evening or Monday reminder so every participant remembers to <strong>claim Guild Gratitude</strong> before reset.</p>
        </div>

        <div class="callout callout-info">
            <strong>Coordinate your members</strong>
            <p>A character cannot complete the same mission twice. SigilOS centralises this tracking from the dashboard — assign every mission to a group to avoid duplicates and lock in Milestone 1 without overload.</p>
        </div>

        <div class="callout callout-warning">
            <strong>Pick the right tier</strong>
            <p>A tier that is too ambitious creates pointless pressure and wastes Guild Kamas on mission rerolls. Favour a tier where you always reach <strong>Milestone 1</strong> — that is where rewards concentrate.</p>
        </div>
    `,
};
