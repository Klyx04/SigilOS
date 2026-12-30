import { redirect } from "next/navigation";

/**
 * Ancienne page du module de guilde « Quête Ocre ».
 * La gestion personnelle (progression, registre Metamob, échanges entre
 * guildeux) vit désormais dans l'onglet « Quête Ocre » du profil.
 * On conserve la redirection pour les favoris / anciens liens, en
 * transmettant une éventuelle recherche (`?search=…`).
 */
export const dynamic = "force-dynamic";

export default async function QueteOcrePage({
    params,
    searchParams,
}: {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ search?: string }>;
}) {
    const { guildId } = await params;
    const { search } = await searchParams;
    const target = new URLSearchParams({ tab: "ocre" });
    if (typeof search === "string" && search.trim()) {
        target.set("search", search.trim().slice(0, 100));
    }
    redirect(`/dashboard/${guildId}/profile?${target.toString()}`);
}
