"use client";

import Link from "next/link";
import Image from "next/image";
import { Maximize2, ExternalLink } from "lucide-react";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";

/** Icônes officielles du jeu (dump HD `dofus_assets/icons_assets_2x`). */
const FEATURES = [
    { icon: "/assets/dofus/icons/world.png", title: "Tous les mondes", text: "Le monde des Douze complet, en tuiles HD navigables." },
    { icon: "/assets/dofus/icons/zaap.png", title: "Zaaps", text: "Chaque zaap positionné, avec ses destinations." },
    { icon: "/assets/dofus/icons/boss.png", title: "Donjons", text: "Chaque donjon et son boss, Quête Ocre incluse." },
    { icon: "/assets/dofus/icons/archimonster.png", title: "Archimonstres", text: "Leur position exacte, map par map." },
    { icon: "/assets/dofus/icons/pickaxe.png", title: "Ressources", text: "Localisation des spots de récolte par métier." },
    { icon: "/assets/dofus/icons/magnifier.png", title: "Recherche", text: "Une recherche, la carte se centre sur la map." }
];

export function WorldmapLanding({ guildId }: { guildId: string }) {
    const handleOpenOverlay = () => {
        const width = 560;
        const height = 720;
        const left = Math.max(0, (typeof window !== 'undefined' ? window.screen.width : 1920) - width - 40);
        const top = 60;
        window.open(
            `/overlay/worldmap/${guildId}`,
            'sigil-worldmap-overlay',
            `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=no,toolbar=no,menubar=no,location=no,status=no`
        );
    };
    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-portal da-map-page da-worldmap-landing fixed top-[64px] md:top-[88px] bottom-[76px] left-0 right-0 z-[40] mx-2 flex flex-col overflow-hidden md:left-[280px]"
        >
            <div className="da-map-chrome worldmap-header flex-shrink-0 px-3 py-2 md:px-5">
                <UnifiedModuleHeader
                    title="Carte du Monde"
                    description="Explorez le monde des Douze"
                    imageSrc="/assets/dofus/modules/map.png"
                    backHref={`/dashboard/${guildId}`}
                    compact={true}
                    className="mb-0"
                    actions={<ModuleHelpActions docSlug="worldmap" docTitle="Carte Interactive Dofus HD" />}
                />
            </div>

            <div className="flex-1 overflow-y-auto">
                <div className="da-worldmap-shell">
                    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,42%)] lg:items-stretch">
                        {/* Colonne gauche : intro + fonctionnalités + CTA */}
                        <div className="flex min-w-0 flex-col gap-4 lg:justify-center">
                            <div className="da-worldmap-hero">
                                <div className="da-worldmap-kicker">
                                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                                    <span>Explorer le monde des Douze</span>
                                </div>
                                <h1 className="da-worldmap-title">
                                    Bienvenue sur la Carte du Monde
                                </h1>
                                <p className="da-worldmap-lead">
                                    Retrouvez d&apos;un seul coup d&apos;œil toutes les cartes du jeu, les zaaps, les donjons, les
                                    archimonstres et les ressources récoltables. Ouvrez la carte en plein écran pour une navigation
                                    fluide sur tous les mondes disponibles.
                                </p>
                            </div>

                            <div className="da-worldmap-grid">
                                {FEATURES.map((f) => (
                                    <div key={f.title} className="da-worldmap-card">
                                        <div className="da-worldmap-card-head">
                                            <span className="da-worldmap-icon-frame">
                                                <Image src={f.icon} alt="" width={22} height={22} className="da-worldmap-icon" />
                                            </span>
                                            <h2 className="da-worldmap-card-title">{f.title}</h2>
                                        </div>
                                        <p className="da-worldmap-card-text">{f.text}</p>
                                    </div>
                                ))}
                            </div>

                            <div className="da-worldmap-cta-box">
                                <div className="space-y-0.5">
                                    <h2 className="da-worldmap-card-title">Prêt à explorer ?</h2>
                                    <p className="da-worldmap-note">La croix vous ramène à cet accueil.</p>
                                </div>
                                <div className="da-worldmap-cta-actions">
                                    <button
                                        onClick={handleOpenOverlay}
                                        type="button"
                                        className="da-map-cta"
                                        title="Ouvrir la carte dans une fenêtre overlay autonome"
                                    >
                                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                        Ouvrir l&apos;overlay
                                    </button>
                                    <Link
                                        href={`/dashboard/${guildId}/worldmap?play=1`}
                                        className="da-map-cta"
                                        data-variant="main"
                                    >
                                        <Maximize2 className="h-4 w-4" aria-hidden="true" />
                                        Ouvrir la carte en plein écran
                                    </Link>
                                </div>
                            </div>
                        </div>

                        {/* Colonne droite : aperçu HD (Astrub, cité) */}
                        <div className="flex min-w-0 flex-col lg:min-h-0">
                            <div className="da-worldmap-preview flex-1 overflow-hidden lg:min-h-0">
                                <Image
                                    src="/assets/worldmap/astrub-apercu.webp"
                                    alt="Aperçu HD de la carte : la cité d'Astrub"
                                    fill
                                    loading="lazy"
                                    sizes="(max-width: 1024px) 100vw, 42vw"
                                    className="object-cover"
                                />
                                <span className="da-worldmap-caption">
                                    Astrub — cartes HD
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
