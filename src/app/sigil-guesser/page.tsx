import type { Metadata } from "next";
import { headers } from "next/headers";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { JsonLd } from "@/components/shared/json-ld";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { PublicGuesserClient } from "./_components/PublicGuesserClient";

const BASE_URL = `${getAppBaseUrl()}/sigil-guesser`;

export const metadata: Metadata = {
    title: {
        absolute: "Sigil-Guesser Dofus : devinez la carte du Monde des Douze | SigilOS",
    },
    description:
        "Jouez au Sigil-Guesser, le jeu de géolocalisation Dofus inspiré du Monde des Douze : 5 manches de 30 secondes, tuiles HD, carte interactive et score calculé côté serveur. Gratuit, sans compte.",
    alternates: {
        canonical: BASE_URL,
    },
    openGraph: {
        title: "Sigil-Guesser — Le jeu de géolocalisation Dofus | SigilOS",
        description:
            "Devinez où se trouve chaque tuile HD du Monde des Douze en 30 secondes. 5 manches gratuites, sans compte, sans classement public.",
        url: BASE_URL,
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
            "Devinez la carte du Monde des Douze en 5 manches de 30 secondes. Gratuit et sans compte.",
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
                "Jeu de géolocalisation Dofus gratuit et sans compte : 5 manches de 30 secondes pour retrouver la tuile HD sur la carte interactive du Monde des Douze.",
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
                activePage="carte-du-monde"
                surface="wakfu"
                backHref="/carte-du-monde"
                backLabel="Carte du Monde"
                user={user ? { name: user.name ?? undefined, image: user.image ?? undefined } : undefined}
            />
            <main className="flex-1">
                <PublicGuesserClient />
            </main>
            <GalacticFooter />
        </div>
    );
}
