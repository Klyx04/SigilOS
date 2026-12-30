import type { Metadata } from "next";
import { headers } from "next/headers";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { JsonLd } from "@/components/shared/json-ld";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { PublicGuesserClient } from "./_components/PublicGuesserClient";
import { PublicGuesserCommunity } from "./_components/PublicGuesserCommunity";

const BASE_URL = `${getAppBaseUrl()}/sigil-guesser`;

export const metadata: Metadata = {
    title: {
        absolute: "Sigil-Guesser Dofus : le jeu de géolocalisation | SigilOS",
    },
    description:
        "Jouez au Sigil-Guesser : devinez la carte HD du Monde des Douze en 5 manches. Mode Normal (30 s) ou Spécial multi-mondes (10 s), salons publics jusqu'à 8 joueurs et classement public séparé, gratuit et sans compte.",
    alternates: {
        canonical: BASE_URL,
    },
    robots: {
        index: true,
        follow: true,
    },
    openGraph: {
        title: "Sigil-Guesser — Le jeu de géolocalisation Dofus | SigilOS",
        description:
            "Devinez où se trouve chaque tuile HD : 5 manches en mode Normal (30 s) ou Spécial multi-mondes (10 s). Gratuit, sans compte, salons publics et classement public séparé.",
        url: BASE_URL,
        siteName: "SigilOS",
        locale: "fr_FR",
        type: "website",
        images: [
            {
                url: `${getAppBaseUrl()}/assets/worldmap/astrub-apercu.webp`,
                width: 1200,
                height: 630,
                alt: "Sigil-Guesser — Aperçu de la carte du Monde des Douze",
            },
        ],
    },
    twitter: {
        card: "summary_large_image",
        title: "Sigil-Guesser — Le jeu de géolocalisation Dofus | SigilOS",
        description:
            "Devinez la carte du Monde des Douze en 5 manches : mode Normal 30 s ou Spécial multi-mondes 10 s. Salons publics et classement public, gratuit et sans compte.",
        images: [`${getAppBaseUrl()}/assets/worldmap/astrub-apercu.webp`],
    },
};

export default async function SigilGuesserPublicPage() {
    const session = await auth();
    const user = session?.user ?? null;

    const headersList = await headers();
    const nonce = headersList.get("x-nonce") ?? "";

    const jsonLdData = [
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: "Accueil", item: getAppBaseUrl() },
                {
                    "@type": "ListItem",
                    position: 2,
                    name: "Carte du Monde",
                    item: `${getAppBaseUrl()}/carte-du-monde`,
                },
                {
                    "@type": "ListItem",
                    position: 3,
                    name: "Sigil-Guesser",
                    item: BASE_URL,
                },
            ],
        },
        {
            "@context": "https://schema.org",
            "@type": ["WebApplication", "Game"],
            name: "Sigil-Guesser — Devinez la carte du Monde des Douze",
            description:
                "Jeu de géolocalisation Dofus gratuit et sans compte : 5 manches en mode Normal (30 s, Monde des Douze) ou Spécial (10 s, multi-mondes), salons publics jusqu'à 8 joueurs et classement public séparé des classements de guilde.",
            url: BASE_URL,
            applicationCategory: "GameApplication",
            operatingSystem: "Web",
            inLanguage: "fr",
            isAccessibleForFree: true,
            offers: {
                "@type": "Offer",
                price: "0",
                priceCurrency: "EUR",
            },
        },
    ];

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-public da-grain da-map-page da-guesser-page flex min-h-dvh flex-col bg-background text-foreground"
        >
            <DaWakfuFilters />
            <JsonLd id="json-ld-sigil-guesser" data={jsonLdData} nonce={nonce} />
            <PublicHeader
                activePage="sigil-guesser"
                surface="wakfu"
                backHref="/carte-du-monde"
                backLabel="Carte du Monde"
                user={user ? { name: user.name ?? undefined, image: user.image ?? undefined } : undefined}
            />
            <main className="flex-1">
                <PublicGuesserClient />
                <PublicGuesserCommunity />
            </main>
            <GalacticFooter />
        </div>
    );
}
