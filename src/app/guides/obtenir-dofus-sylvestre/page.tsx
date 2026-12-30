import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, ChevronRight, Compass, ExternalLink } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import {
    SYLVESTRE_CHAPTERS,
    SYLVESTRE_COUNTS,
    SYLVESTRE_DOFUS_GALLERY,
    SYLVESTRE_TRAPS,
} from "@/lib/sylvestre-guide";
import { SylvestreAlignment } from "./_components/SylvestreAlignment";
import { SylvestreDofusGallery } from "./_components/SylvestreDofusGallery";
import { SylvestreExplainer } from "./_components/SylvestreExplainer";
import { SylvestreTimeline } from "./_components/SylvestreTimeline";
import "./sylvestre-guide.css";
import "./sylvestre-explainer.css";

/**
 * Guide public « Dofus Sylvestre : comment l'obtenir » — langage joueur Dofus,
 * sans jargon interne. `noindex` tant que la page n'est pas validée et mergée.
 */
export const metadata: Metadata = {
    title: "Dofus Sylvestre : comment l'obtenir — guide complet",
    description:
        "Prérequis, ordre des quêtes, Dofus obligatoires ou facultatifs, alignement Bonta/Brâkmar et pièges : le guide complet pour obtenir le Dofus Sylvestre.",
    robots: { index: false, follow: false },
};

const HERO_STATS = [
    {
        value: SYLVESTRE_DOFUS_GALLERY.filter((dofus) => dofus.role === "Primordial").length,
        label: "Dofus primordiaux",
    },
    { value: SYLVESTRE_COUNTS.steps, label: "étapes expliquées" },
    { value: SYLVESTRE_TRAPS.length, label: "pièges décryptés" },
] as const;

const HERO_ROUTE_NODES = [
    { x: 46, y: 280 },
    { x: 116, y: 224 },
    { x: 186, y: 246 },
    { x: 254, y: 158 },
    { x: 324, y: 188 },
    { x: 394, y: 76 },
] as const;

export default function SylvestreGuidePage() {
    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-public da-grain syl-page min-h-screen w-full flex flex-col"
        >
            <DaWakfuFilters />
            <PublicHeader activePage="guides" isMember={false} surface="wakfu" />

            <main className="flex-1">
                <section className="syl-hero" aria-labelledby="syl-hero-title">
                    <div className="syl-hero-bg" aria-hidden="true">
                        <Image
                            src="/assets/landing/rush-sylvestre.webp"
                            alt=""
                            fill
                            priority
                            sizes="100vw"
                            className="syl-hero-img"
                        />
                    </div>
                    <div className="syl-hero-veil" aria-hidden="true" />

                    <div className="da-landing-shell syl-hero-shell">
                        <div className="syl-hero-copy">
                            <nav className="syl-breadcrumb" aria-label="Fil d'Ariane">
                                <Link href="/">SigilOS</Link>
                                <span aria-hidden="true">/</span>
                                <Link href="/guides">Guides</Link>
                                <span aria-hidden="true">/</span>
                                <span aria-current="page">Dofus Sylvestre</span>
                            </nav>

                            <p className="da-landing-kicker">Guide Dofus · Dofus Sylvestre</p>
                            <h1 id="syl-hero-title" className="syl-hero-title">
                                <span>Dofus Sylvestre</span>
                                <em>Comment l&apos;obtenir</em>
                            </h1>
                            <p className="syl-hero-lead">
                                Les six Dofus primordiaux, l&apos;Eliocalypse, le Dofus Cauchemar, l&apos;alignement et
                                les pièges : tout ce qu&apos;il faut comprendre pour obtenir le{" "}
                                <strong>Dofus Sylvestre</strong>, expliqué simplement, dans l&apos;ordre où tu joues.
                            </p>

                            <ul className="syl-hero-stats" aria-label="Repères du guide">
                                {HERO_STATS.map((stat) => (
                                    <li key={stat.label}>
                                        <strong>{stat.value}</strong>
                                        <span>{stat.label}</span>
                                    </li>
                                ))}
                            </ul>

                            <div className="syl-hero-actions">
                                <a href="#comprendre" className="da-btn" data-variant="main">
                                    Comprendre les prérequis
                                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                </a>
                                <Link href="/guides/rush-sylvestre" className="da-btn">
                                    Outil Rush (bonus)
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </Link>
                            </div>

                            <p className="syl-hero-note">
                                Guide indépendant, mis à jour le 30 décembre 2026 (mise à jour 3.8 incluse). En bonus,
                                notre outil Rush Sylvestre liste chaque quête une par une avec les coordonnées.
                            </p>
                        </div>

                        <div className="syl-hero-art" aria-hidden="true">
                            <svg className="syl-hero-map" viewBox="0 0 440 340" role="presentation">
                                <path
                                    className="syl-hero-map-line"
                                    pathLength={1}
                                    d="M 46 280 C 76 214, 108 300, 148 238 S 196 168, 222 224 S 258 78, 298 134 S 346 234, 394 76"
                                />
                                <path
                                    className="syl-hero-map-dash"
                                    pathLength={1}
                                    d="M 46 280 C 76 214, 108 300, 148 238 S 196 168, 222 224 S 258 78, 298 134 S 346 234, 394 76"
                                />
                                {HERO_ROUTE_NODES.map((node, index) => (
                                    <g
                                        key={`${node.x}-${node.y}`}
                                        className="syl-hero-map-node"
                                        style={{ animationDelay: `${0.35 + index * 0.13}s` }}
                                    >
                                        <circle cx={node.x} cy={node.y} r={15} />
                                        <text x={node.x} y={node.y + 4} textAnchor="middle">
                                            {index + 1}
                                        </text>
                                    </g>
                                ))}
                            </svg>

                            <div className="syl-hero-medallion">
                                <span className="syl-hero-medallion-kicker">Cap sur</span>
                                <Image
                                    src="/module-dofus/Dofus_Sylvestre.png"
                                    alt=""
                                    width={132}
                                    height={132}
                                    className="syl-hero-dofus"
                                    priority
                                />
                                <span className="syl-hero-medallion-name">Sylvestre</span>
                            </div>
                        </div>
                    </div>

                    <a href="#vue-ensemble" className="syl-hero-scroll">
                        <span>Voir le sommaire</span>
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </a>
                </section>

                <section id="vue-ensemble" className="syl-overview" aria-labelledby="syl-overview-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">Vue d&apos;ensemble</p>
                            <h2 id="syl-overview-title" className="syl-section-title">
                                Les six grandes parties du guide
                            </h2>
                            <p className="syl-section-lead">
                                Chaque partie correspond à un moment du parcours, dans l&apos;ordre où tu joues. Clique
                                une partie pour aller directement à ses étapes expliquées.
                            </p>
                        </div>

                        <ol className="syl-chapter-track">
                            {SYLVESTRE_CHAPTERS.map((chapter) => (
                                <li key={chapter.id}>
                                    <article
                                        className="syl-chapter-card"
                                        data-da="wakfu"
                                        data-block={chapter.theme}
                                    >
                                        <div className="syl-chapter-top">
                                            <span className="syl-chapter-num">
                                                {String(chapter.number).padStart(2, "0")}
                                            </span>
                                            <span className="syl-chapter-kicker">{chapter.kicker}</span>
                                        </div>

                                        {chapter.icons.length > 0 ? (
                                            <div className="syl-chapter-icons" aria-hidden="true">
                                                {chapter.icons.map((icon) => (
                                                    <Image
                                                        key={icon.src}
                                                        src={icon.src}
                                                        alt=""
                                                        width={34}
                                                        height={34}
                                                        className="syl-chapter-icon"
                                                    />
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="syl-chapter-icons" aria-hidden="true">
                                                <span className="syl-chapter-glyph">
                                                    <Compass className="h-5 w-5" />
                                                </span>
                                            </div>
                                        )}

                                        <h3 className="syl-chapter-title">{chapter.title}</h3>
                                        <p className="syl-chapter-question">{chapter.question}</p>
                                        <p className="syl-chapter-summary">{chapter.summary}</p>

                                        <a href={`#chapitre-${chapter.id}`} className="syl-chapter-link">
                                            Voir le détail
                                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                        </a>
                                    </article>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                <SylvestreDofusGallery />

                <section id="comprendre" className="syl-explainer-section" aria-labelledby="syl-explainer-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">Avant de se lancer</p>
                            <h2 id="syl-explainer-title" className="syl-section-title">
                                Comment le Dofus Sylvestre se construit
                            </h2>
                            <p className="syl-section-lead">
                                Le Sylvestre n&apos;est pas une simple liste de quêtes : c&apos;est un empilement de
                                prérequis où chaque série peut en débloquer une autre. Voici les trois niveaux, les
                                pièges classiques et ce que tu peux t&apos;épargner.
                            </p>
                        </div>

                        <SylvestreExplainer />
                    </div>
                </section>

                <section id="alignement" className="syl-align-section" aria-labelledby="syl-align-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">Bonta ou Brâkmar</p>
                            <h2 id="syl-align-title" className="syl-section-title">
                                L&apos;alignement expliqué, sans jargon
                            </h2>
                            <p className="syl-section-lead">
                                Une Cité à choisir une fois, une série de quêtes à monter par paliers et trois Ordres à
                                suivre jusqu&apos;au palier 100 : voici comment l&apos;alignement pèse sur le Dofus Ivoire,
                                le Dofus Ébène et une partie des prérequis du Sylvestre.
                            </p>
                        </div>

                        <SylvestreAlignment />
                    </div>
                </section>

                <section id="guide" className="syl-timeline-section" aria-labelledby="syl-guide-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">Le guide détaillé</p>
                            <h2 id="syl-guide-title" className="syl-section-title">
                                Les {SYLVESTRE_COUNTS.steps} étapes pour obtenir le Dofus Sylvestre
                            </h2>
                            <p className="syl-section-lead">
                                De la sortie d&apos;Incarnam au Dofus de la Source : chaque étape explique pourquoi elle
                                compte, ce qu&apos;elle débloque, quoi préparer et le piège à éviter. Ouvre une étape
                                pour lire son explication complète.
                            </p>
                        </div>

                        <SylvestreTimeline />
                    </div>
                </section>

                <section className="syl-cta" aria-labelledby="syl-cta-title">
                    <div className="da-landing-shell syl-cta-inner">
                        <div>
                            <p className="da-landing-kicker">Bonus : notre outil</p>
                            <h2 id="syl-cta-title" className="syl-cta-title">
                                Envie de la liste des quêtes, une par une ?
                            </h2>
                            <p className="syl-cta-lead">
                                Notre outil Rush Sylvestre rassemble les quêtes dans l&apos;ordre, les coordonnées{" "}
                                <code>/travel</code> et un overlay en jeu. Le guide t&apos;explique le pourquoi, le Rush
                                te donne la liste prête à suivre.
                            </p>
                        </div>
                        <div className="syl-cta-actions">
                            <Link href="/guides/rush-sylvestre" className="da-btn" data-variant="main">
                                Ouvrir l&apos;outil Rush Sylvestre
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </Link>
                            <a href="#comprendre" className="da-btn">
                                Revoir les prérequis
                            </a>
                        </div>
                    </div>
                </section>
            </main>

            <GalacticFooter isMember={false} />
        </div>
    );
}
