import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown, ChevronRight, Compass, ExternalLink, Flag, MapPin } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { SYLVESTRE_CHAPTERS, SYLVESTRE_COUNTS } from "@/lib/sylvestre-guide";
import { SylvestreTimeline } from "./_components/SylvestreTimeline";
import { SylvestreChecklist } from "./_components/SylvestreChecklist";
import "./sylvestre-guide.css";

/**
 * Tranche verticale du guide « La route du Dofus Sylvestre » (validation user).
 * `noindex` tant que les chapitres II à VI et le sélecteur de route ne sont pas livrés.
 */
export const metadata: Metadata = {
    title: "Dofus Sylvestre : la route complète (démonstration)",
    description:
        "Carnet de route Dofus Sylvestre : 6 chapitres, 29 étapes et 522 séquences, avec timeline interactive, progression locale et checklist avant départ.",
    robots: { index: false, follow: false },
};

const HERO_STATS = [
    { value: SYLVESTRE_COUNTS.chapters, label: "chapitres" },
    { value: SYLVESTRE_COUNTS.steps, label: "étapes" },
    { value: SYLVESTRE_COUNTS.sequences, label: "séquences" },
] as const;

const HERO_ROUTE_NODES = [
    { x: 46, y: 280 },
    { x: 116, y: 224 },
    { x: 186, y: 246 },
    { x: 254, y: 158 },
    { x: 324, y: 188 },
    { x: 394, y: 76 },
] as const;

export default function SylvestreGuideSlicePage() {
    const nextChapters = SYLVESTRE_CHAPTERS.slice(1);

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

                            <p className="da-landing-kicker">Carnet de route · Dofus Sylvestre</p>
                            <h1 id="syl-hero-title" className="syl-hero-title">
                                <span>Dofus Sylvestre</span>
                                <em>La route complète</em>
                            </h1>
                            <p className="syl-hero-lead">
                                Six chapitres, vingt-neuf étapes et <strong>522 séquences</strong> : la carte qui te
                                prend par la main, du premier pas à Incarnam jusqu&apos;au Dofus. Tu n&apos;as pas besoin
                                de tout comprendre — juste de suivre la route.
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
                                <a href="#chapitre-1" className="da-btn" data-variant="main">
                                    Commencer la route
                                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                </a>
                                <Link href="/guides/rush-sylvestre" className="da-btn">
                                    Ouvrir le Rush
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                </Link>
                            </div>

                            <p className="syl-hero-note">
                                Tranche de validation : chapitre I jouable, checklist active. Les chapitres II à VI et
                                le sélecteur de Cité arrivent ensuite.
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
                        <span>Voir la route</span>
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </a>
                </section>

                <section id="vue-ensemble" className="syl-overview" aria-labelledby="syl-overview-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">La route en un écran</p>
                            <h2 id="syl-overview-title" className="syl-section-title">
                                Six chapitres, une seule traversée
                            </h2>
                            <p className="syl-section-lead">
                                Chaque chapitre regroupe les blocs de la trame Rush dans l&apos;ordre où tu les joues.
                                Le chapitre I est ouvert dans cette tranche ; les suivants en montrent déjà la
                                structure.
                            </p>
                        </div>

                        <ol className="syl-chapter-track">
                            {SYLVESTRE_CHAPTERS.map((chapter) => (
                                <li key={chapter.id}>
                                    <article
                                        className="syl-chapter-card"
                                        data-da="wakfu"
                                        data-block={chapter.theme}
                                        data-state={chapter.state}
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
                                                    {chapter.number === 1 ? (
                                                        <Compass className="h-5 w-5" />
                                                    ) : (
                                                        <Flag className="h-5 w-5" />
                                                    )}
                                                </span>
                                            </div>
                                        )}

                                        <h3 className="syl-chapter-title">{chapter.title}</h3>
                                        <p className="syl-chapter-summary">{chapter.summary}</p>

                                        {chapter.state === "open" ? (
                                            <a href="#chapitre-1" className="syl-chapter-link">
                                                Dérouler le chapitre
                                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                            </a>
                                        ) : (
                                            <span className="syl-chapter-soon">Aperçu · suite du guide</span>
                                        )}
                                    </article>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                <section id="chapitre-1" className="syl-timeline-section" aria-labelledby="syl-chapter-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">Chapitre I · Départ et bases</p>
                            <h2 id="syl-chapter-title" className="syl-section-title">
                                Les six premiers pas
                            </h2>
                            <p className="syl-section-lead">
                                Fais défiler la route : chaque jalon s&apos;ouvre pour te dire quoi faire, quoi
                                préparer et quel piège éviter. Coche une étape pour faire avancer ta progression locale.
                            </p>
                        </div>

                        <SylvestreTimeline />
                    </div>
                </section>

                <section className="syl-next-section" aria-labelledby="syl-next-title">
                    <div className="da-landing-shell">
                        <div className="syl-section-head">
                            <p className="da-landing-kicker">La suite de la route</p>
                            <h2 id="syl-next-title" className="syl-section-title">
                                Ce qui t&apos;attend ensuite
                            </h2>
                            <p className="syl-section-lead">
                                Les cinq chapitres suivants reprennent les 23 blocs restants de la trame. La
                                présentation ci-dessous montre le découpage prévu.
                            </p>
                        </div>

                        <ol className="syl-next-list">
                            {nextChapters.map((chapter) => (
                                <li key={chapter.id} className="syl-next-row" data-da="wakfu" data-block={chapter.theme}>
                                    <span className="syl-next-num">{String(chapter.number).padStart(2, "0")}</span>
                                    <div className="syl-next-icons" aria-hidden="true">
                                        {chapter.icons.length > 0 ? (
                                            chapter.icons.map((icon) => (
                                                <Image
                                                    key={icon.src}
                                                    src={icon.src}
                                                    alt=""
                                                    width={30}
                                                    height={30}
                                                    className="syl-chapter-icon"
                                                />
                                            ))
                                        ) : (
                                            <span className="syl-chapter-glyph">
                                                <MapPin className="h-4 w-4" />
                                            </span>
                                        )}
                                    </div>
                                    <div className="syl-next-copy">
                                        <p className="syl-next-kicker">
                                            {chapter.kicker} · {chapter.title}
                                        </p>
                                        <p className="syl-next-summary">{chapter.summary}</p>
                                    </div>
                                    <span className="syl-next-badge">À suivre</span>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                <SylvestreChecklist />

                <section className="syl-cta" aria-labelledby="syl-cta-title">
                    <div className="da-landing-shell syl-cta-inner">
                        <div>
                            <p className="da-landing-kicker">Le détail des 522 séquences</p>
                            <h2 id="syl-cta-title" className="syl-cta-title">
                                Le guide te donne la carte. Le Rush te donne chaque quête.
                            </h2>
                            <p className="syl-cta-lead">
                                Coordonnées <code>/travel</code>, quêtes ordonnées, ressources et overlay en jeu :
                                tout est déjà disponible dans l&apos;outil Rush.
                            </p>
                        </div>
                        <div className="syl-cta-actions">
                            <Link href="/guides/rush-sylvestre" className="da-btn" data-variant="main">
                                Ouvrir le Rush Sylvestre
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </Link>
                            <a href="#chapitre-1" className="da-btn">
                                Revoir le chapitre I
                            </a>
                        </div>
                    </div>
                </section>
            </main>

            <GalacticFooter isMember={false} />
        </div>
    );
}
