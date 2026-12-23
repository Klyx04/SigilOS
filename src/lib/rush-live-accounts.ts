/**
 * Rush Live — regroupement **compte → personnages** (règle pure).
 *
 * La présence WebSocket reste par personnage (`profileId::characterSlot`) pour
 * connaître la position exacte, la classe et le badge Overlay de chaque mule. Mais
 * l'affichage « Rush Live » ne doit jamais démultiplier un joueur : une seule carte,
 * un seul avatar, un seul compteur par **compte** (`profileId`), les personnages
 * (principal + mules) vivant dans le détail.
 *
 * Décision user du 23/12/2026 : « ce joueur a plusieurs mules mais il semble se
 * démultiplier dans le rush live ». Les compteurs « N en ligne » et le bouton de
 * l'overlay comptent donc des comptes / joueurs ; le détail expose aussi le nombre
 * de personnages.
 */

export type RushLiveGroupableMember = {
    profileId?: string | null;
    characterSlot?: string | null;
    userName?: string | null;
    name?: string | null;
    userAvatar?: string | null;
    avatar?: string | null;
    surfaces?: readonly string[] | null;
    isViewer?: boolean | null;
};

export type RushLiveAccountCharacter<T> = {
    member: T;
    key: string;
    profileId: string;
    characterSlot: string;
    name: string;
    avatar?: string;
    surfaces: string[];
    isViewer: boolean;
    /** `characterSlot === "PRINCIPAL"`. */
    isMain: boolean;
};

export type RushLiveAccount<T> = {
    profileId: string;
    ownerLabel: string;
    avatar?: string;
    characters: RushLiveAccountCharacter<T>[];
    /** Union des surfaces de tous les personnages du compte. */
    surfaces: string[];
    isViewer: boolean;
    /** Au moins un personnage du compte a l'overlay ouvert. */
    onOverlay: boolean;
};

export type RushLiveAccountsSummary<T> = {
    accounts: RushLiveAccount<T>[];
    /** Personnages en ligne (après dédoublonnage défensif). */
    characterCount: number;
    /** Comptes ayant au moins un personnage sur l'overlay. */
    overlayAccountCount: number;
    /** Personnages sur l'overlay, tous comptes confondus. */
    overlayCharacterCount: number;
};

const clean = (value: string | null | undefined): string => (value ?? "").trim();

const memberName = (member: RushLiveGroupableMember): string =>
    clean(member.userName) || clean(member.name) || "Membre";

const memberAvatar = (member: RushLiveGroupableMember): string | undefined => {
    const raw = clean(member.userAvatar) || clean(member.avatar);
    return raw || undefined;
};

const memberSlot = (member: RushLiveGroupableMember): string =>
    clean(member.characterSlot) || "PRINCIPAL";

const memberProfileKey = (member: RushLiveGroupableMember): string =>
    clean(member.profileId) || `name:${memberName(member)}`;

const memberSurfaces = (member: RushLiveGroupableMember): string[] => {
    if (!Array.isArray(member.surfaces)) return [];
    return [...new Set(member.surfaces.filter((surface): surface is string => typeof surface === "string" && surface.trim() !== ""))];
};

/**
 * Regroupe les membres live par compte. Défensif : un doublon
 * `profileId::characterSlot` est fusionné (surfaces + statut lecteur) au lieu
 * d'apparaître deux fois. La fonction ne mute jamais l'entrée.
 */
export function groupRushLiveAccounts<T extends RushLiveGroupableMember>(
    members: readonly T[],
    options: { ownerLabelByProfile?: ReadonlyMap<string, string> } = {}
): RushLiveAccountsSummary<T> {
    const byAccount = new Map<string, Map<string, RushLiveAccountCharacter<T>>>();
    const accountOrder: string[] = [];

    for (const member of members) {
        const profileId = memberProfileKey(member);
        let characters = byAccount.get(profileId);
        if (!characters) {
            characters = new Map();
            byAccount.set(profileId, characters);
            accountOrder.push(profileId);
        }
        const characterSlot = memberSlot(member);
        const key = `${profileId}::${characterSlot}`;
        const surfaces = memberSurfaces(member);
        const existing = characters.get(key);
        if (existing) {
            existing.surfaces = [...new Set([...existing.surfaces, ...surfaces])];
            existing.isViewer = existing.isViewer || member.isViewer === true;
            continue;
        }
        characters.set(key, {
            member,
            key,
            profileId,
            characterSlot,
            name: memberName(member),
            avatar: memberAvatar(member),
            surfaces,
            isViewer: member.isViewer === true,
            isMain: characterSlot === "PRINCIPAL",
        });
    }

    const accounts: RushLiveAccount<T>[] = accountOrder.map((profileKey) => {
        const characters = [...(byAccount.get(profileKey)?.values() ?? [])].sort(
            (a, b) =>
                Number(b.isMain) - Number(a.isMain) ||
                Number(b.isViewer) - Number(a.isViewer) ||
                a.name.localeCompare(b.name, "fr")
        );
        const representative = characters.find((entry) => entry.isMain) ?? characters[0];
        const surfaces = [...new Set(characters.flatMap((entry) => entry.surfaces))];
        const ownerOverride = options.ownerLabelByProfile?.get(representative.profileId)?.trim();
        return {
            profileId: representative.profileId,
            ownerLabel: ownerOverride || representative.name,
            avatar: representative.avatar ?? characters.find((entry) => entry.avatar)?.avatar,
            characters,
            surfaces,
            isViewer: characters.some((entry) => entry.isViewer),
            onOverlay: surfaces.includes("overlay"),
        };
    });

    accounts.sort(
        (a, b) =>
            Number(b.isViewer) - Number(a.isViewer) ||
            a.ownerLabel.localeCompare(b.ownerLabel, "fr")
    );

    return {
        accounts,
        characterCount: accounts.reduce((total, account) => total + account.characters.length, 0),
        overlayAccountCount: accounts.filter((account) => account.onOverlay).length,
        overlayCharacterCount: accounts.reduce(
            (total, account) =>
                total + account.characters.filter((entry) => entry.surfaces.includes("overlay")).length,
            0
        ),
    };
}
