import { redirect } from "next/navigation";

/**
 * Page orpheline (aucune nav, aucun lien ne pointe ici) — la Bourse aux
 * Archimonstres vit désormais dans l'onglet « Quête Ocre » du profil.
 * Redirection du point d'entrée pour les éventuels bookmarks.
 */
export default async function ArchimonstresPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;
    redirect(`/dashboard/${guildId}/profile?tab=ocre`);
}
