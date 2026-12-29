'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
    Copy,
    Target,
    Compass,
    Trophy,
    HelpCircle,
    ChevronRight,
    ArrowUpRight,
} from 'lucide-react';
import { MapOverlayHeader } from './map-overlay-panel';

interface MapHelpCardProps {
    onClose?: () => void;
}

export function MapHelpCard({ onClose }: MapHelpCardProps) {
    const [isVisible, setIsVisible] = useState(true);

    const handleClose = () => {
        setIsVisible(false);
        if (onClose) onClose();
    };

    const features = [
        {
            id: 'travel',
            title: 'Voyage Express',
            description: "Cliquez sur n'importe quelle case pour copier la commande /travel dans votre presse-papier.",
            icon: Copy,
            tone: 'acc',
        },
        {
            id: 'archis',
            title: 'Chasse aux Archis',
            description: "Visualisez la liste des archimonstres présents dans chaque zone pour compléter votre Ocre.",
            icon: Target,
            tone: 'acc',
        },
        {
            id: 'bounties',
            title: 'Avis de Recherche',
            description: "Identifiez les zones de spawn des recherchés célèbres directement sur votre itinéraire.",
            icon: Compass,
            tone: 'acc',
        },
        {
            id: 'dungeons',
            title: 'Piliers de Donjons',
            description: "Consultez les donjons de la zone, leurs niveaux et les succès associés à débloquer.",
            icon: Trophy,
            tone: 'amber',
        }
    ];

    return (
        <AnimatePresence>
            {isVisible && (
                <motion.div
                    data-da="wakfu"
                    data-block="emeraude"
                    initial={{ opacity: 0, y: -20, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
                    className="da-portal relative mx-auto mb-6 w-full max-w-7xl"
                >
                    <div className="da-map-panel overflow-hidden">
                        <MapOverlayHeader
                            icon={<HelpCircle className="h-4 w-4" />}
                            title="Guide de l'Explorateur"
                            subtitle="Découvrez tout le potentiel de la carte interactive."
                            onClose={handleClose}
                            closeLabel="Fermer le guide"
                        />

                        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 md:p-5 lg:grid-cols-4">
                            {features.map((feature, i) => (
                                <motion.div
                                    key={feature.id}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: i * 0.1 + 0.2 }}
                                    className="da-map-card group/item flex flex-col gap-2 overflow-hidden"
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="da-map-head-emblem">
                                            <feature.icon className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                        <h3 className="da-map-title flex items-center gap-1.5">
                                            {feature.title}
                                            <ChevronRight className="h-3 w-3 -translate-x-1 opacity-0 transition-all group-hover/item:translate-x-0 group-hover/item:opacity-100" aria-hidden="true" />
                                        </h3>
                                    </div>
                                    <p className="text-[11px] font-medium leading-relaxed text-muted-foreground">
                                        {feature.description}
                                    </p>
                                </motion.div>
                            ))}
                        </div>

                        <div className="da-map-footer">
                            <div className="flex min-w-0 items-center gap-3">
                                <span className="da-map-thumb-fallback">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src="/assets/icons/dofusdb.png" alt="" className="h-5 w-5 object-contain" />
                                </span>
                                <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="da-map-row-title">Données Cartographiques &amp; Jeu</span>
                                        <span className="da-map-badge" data-tone="acc">DofusDB</span>
                                    </div>
                                    <p className="da-map-hint">
                                        Données géographiques, monstres et objets issues de DofusDB. Utilisation soumise à la LPNC-IA 1.0.
                                    </p>
                                </div>
                            </div>
                            <a
                                href="https://dofusdb.fr/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-map-cta shrink-0"
                            >
                                Visiter DofusDB
                                <ArrowUpRight size={13} aria-hidden="true" />
                            </a>
                        </div>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
