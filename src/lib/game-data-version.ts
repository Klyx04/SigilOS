/**
 * Version du client Dofus dont les données SigilOS sont issues (source unique du badge
 * « iso dernière version du jeu »). Formatage pur, importable partout.
 */
export interface GameDataVersionInfo {
    clientVersion: string;
    unityVersion: string | null;
    environment: string;
    completedAt: string | null;
}

export function formatGameDataVersionLabel(
    info: Pick<GameDataVersionInfo, "clientVersion">,
    locale: "fr" | "en" = "fr"
): string {
    const version = String(info.clientVersion ?? "").trim();
    if (!version) return "";
    return locale === "en"
        ? `In sync · Dofus client ${version}`
        : `Iso client Dofus ${version}`;
}

export function formatGameDataVersionTitle(
    info: GameDataVersionInfo,
    locale: "fr" | "en" = "fr"
): string {
    const parts = [
        locale === "en" ? `Dofus client ${info.clientVersion}` : `Client Dofus ${info.clientVersion}`,
        info.unityVersion ? `Unity ${info.unityVersion}` : null,
        info.environment ? (locale === "en" ? `channel ${info.environment}` : `canal ${info.environment}`) : null,
        info.completedAt ? (locale === "en" ? `synced ${info.completedAt.slice(0, 10)}` : `synchronisé le ${info.completedAt.slice(0, 10)}`) : null,
    ].filter(Boolean);
    return parts.join(" · ");
}
