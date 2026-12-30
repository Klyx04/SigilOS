/**
 * Correspondance **serveur Dofus Unity → serveur Metamob**.
 *
 * Les identifiants Metamob sont ceux du sélecteur public `/kralove/{id}`
 * (mesurés le 30/12/2026 : `1=Brial`, `2=Rafal`, `3=Salar`, `4=Kourial`, `5=Dakal`,
 * `6=Mikhal`, `7=Imagiro`, `8=Hell Mina`, `9=Tylezia`, `10=Orukam`,
 * `11=Tal Kasha`, `12=Draconiros`, `13=Ombre`). L'ancienne table `401..407`
 * n'était plus alignée sur l'API actuelle : les événements Kralamoure étaient
 * filtrés sur un serveur inexistant.
 *
 * `48` est l'ancien identifiant Draconiros (Unity) conservé comme alias.
 */
export type MetamobServer = { id: number; name: string };

type MetamobServerEntry = MetamobServer & { dofusServerIds: readonly number[] };

export const METAMOB_SERVERS: readonly MetamobServerEntry[] = [
    { id: 1, name: "Brial", dofusServerIds: [351] },
    { id: 2, name: "Rafal", dofusServerIds: [350] },
    { id: 3, name: "Salar", dofusServerIds: [352] },
    { id: 4, name: "Kourial", dofusServerIds: [355] },
    { id: 5, name: "Dakal", dofusServerIds: [353] },
    { id: 6, name: "Mikhal", dofusServerIds: [354] },
    { id: 7, name: "Imagiro", dofusServerIds: [291] },
    { id: 8, name: "Hell Mina", dofusServerIds: [294] },
    { id: 9, name: "Tylezia", dofusServerIds: [293] },
    { id: 10, name: "Orukam", dofusServerIds: [292] },
    { id: 11, name: "Tal Kasha", dofusServerIds: [290] },
    { id: 12, name: "Draconiros", dofusServerIds: [295, 48] },
    { id: 13, name: "Ombre", dofusServerIds: [50] },
] as const;

function normalizeServerName(value: string | null | undefined): string {
    return (value ?? "")
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

/** Résout le serveur Metamob depuis l'identifiant ou le nom configuré par la guilde. */
export function resolveMetamobServer(input: {
    dofusServerId?: string | number | null;
    dofusServerName?: string | null;
}): MetamobServer | null {
    const rawId = input.dofusServerId;
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== "") {
        const numericId = Number(rawId);
        if (Number.isFinite(numericId)) {
            const byId = METAMOB_SERVERS.find((server) => server.dofusServerIds.includes(numericId));
            if (byId) return { id: byId.id, name: byId.name };
        }
    }

    const byName = normalizeServerName(input.dofusServerName);
    if (byName) {
        const match = METAMOB_SERVERS.find((server) => normalizeServerName(server.name) === byName);
        if (match) return { id: match.id, name: match.name };
    }

    return null;
}

/** Nom officiel d'un serveur Metamob (null si l'identifiant est inconnu). */
export function getMetamobServerName(id: number | null | undefined): string | null {
    if (id === null || id === undefined) return null;
    return METAMOB_SERVERS.find((server) => server.id === id)?.name ?? null;
}
