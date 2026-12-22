import { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Construction } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { getPublicGuideDetail } from "@/server/actions/optimized-guide-actions";
import { getPublicAccount } from "@/server/public-account";
import { toPublicGuideVisitor } from "@/lib/public-guide-visitor";
import { PublicRushGuideClient } from "./_components/PublicRushGuideClient";
import { DOFUSDEX_COVERAGE_INDEX } from "@/lib/dofusdex-index";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { TourProvider } from "@/components/tour/tour-provider";
import { getServerI18n } from "@/lib/i18n/server";
import { compactPublicRushGuide } from "@/lib/rush-public-payload";

export const revalidate = 3600; // Cache ISR 1h pour indexation Google rapide

/**
 * Lecture du guide **une seule fois par requête** : l'état « En construction » est lu par les
 * métadonnées (⇒ `noindex`) **et** par la page — on ne paie pas deux fois les chapitres et leurs
 * quêtes. Source de vérité : `OptimizedGuide.isPublicUnderConstruction`, le drapeau de la **page
 * publique**. L'avis de l'**espace membres** est un autre champ (`isUnderConstruction`) : ouvrir le
 * guide au public ne ferme pas le chantier interne, et l'inverse est vrai aussi.
 */
const getRushGuide = cache(() => getPublicGuideDetail("rush-sylvestre"));

export async function generateMetadata(): Promise<Metadata> {
  const res = await getRushGuide();
  const underConstruction = !!res.success && !!res.guide?.isPublicUnderConstruction;

  return {
  title: { absolute: "Dofus Sylvestre : quêtes, trajets et overlay" },
  description:
    "Les quêtes du Dofus Sylvestre dans l'ordre : coordonnées /travel copiables, ressources à prévoir et overlay en jeu gratuit.",
  alternates: {
    canonical: `${getAppBaseUrl()}/guides/rush-sylvestre`,
  },
  openGraph: {
    title: "Guide Rush Sylvestre Dofus Unity — Trajets & Overlay | SigilOS",
    description:
      "Obtenez le Dofus Sylvestre facilement : quêtes ordonnées, coordonnées /travel, ressources à prévoir et mini-fenêtre overlay flottante par-dessus votre jeu Dofus. 100% gratuit et sans compte requis.",
    url: `${getAppBaseUrl()}/guides/rush-sylvestre`,
    type: "article",
    images: [
      {
        url: `${getAppBaseUrl()}/api/og?title=${encodeURIComponent("Guide Rush Sylvestre Dofus")}&subtitle=${encodeURIComponent("Quêtes, Trajets & Overlay In-Game")}`,
        width: 1200,
        height: 630,
        alt: "Guide Rush Sylvestre Dofus Unity — SigilOS",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Guide Rush Sylvestre Dofus Unity — SigilOS",
    description: "Quêtes, coordonnées /travel, ressources et overlay in-game gratuit.",
    images: [`${getAppBaseUrl()}/api/og?title=${encodeURIComponent("Guide Rush Sylvestre Dofus")}&subtitle=${encodeURIComponent("Quêtes, Trajets & Overlay In-Game")}`],
  },
    // 🚧 Tant que le toggle God « Mode Construction » est actif, la page n'est qu'un avis de
    // chantier : Google ne doit pas l'indexer comme le guide complet (`follow` conservé pour le
    // maillage interne). Le toggle s'applique tout de suite — la Server Action revalide la route,
    // sans attendre l'ISR d'une heure.
    robots: underConstruction ? { index: false, follow: true } : { index: true, follow: true },
  };
}

export default async function PublicRushSylvestrePage() {
  const session = await auth();
  const { getUserContext } = await import("@/server/actions/user-actions");
  const [userContext, { t, locale }] = await Promise.all([getUserContext(), getServerI18n()]);

  const guideRes = await getRushGuide();
  if (!guideRes.success || !guideRes.guide) {
    notFound();
  }

  const guide = compactPublicRushGuide(guideRes.guide as Record<string, unknown>) as any;

  /**
   * V2a — identité du visiteur connecté, lue **une seule fois** et **jamais** pour un anonyme
   * (aucune requête en plus sur le chemin public). Le DTO ne transporte que cinq scalaires.
   */
  const visitorAccount = session?.user ? await getPublicAccount() : null;
  const guideVisitor = visitorAccount ? toPublicGuideVisitor(visitorAccount.profile) : null;
  /**
   * 🚧 Drapeau PUBLIC (`isPublicUnderConstruction`, toggle `/god/rush-sylvestre`) : la page PUBLIQUE
   * n'affiche pas le guide interactif mais l'avis « En construction — l'arrivée du guide est prévue
   * dans les jours qui suivent ! ». La vue MEMBRES garde son propre champ (`isUnderConstruction`) :
   * deux surfaces, deux états, aucune dépendance croisée.
   */
  const isUnderConstruction = !!guide.isPublicUnderConstruction;
  const milestones = guide.milestones as any[];

  const rushFaqItems =
    locale === "en"
      ? [
          {
            question: "How does the In-Game Overlay work?",
            answer:
              "The In-Game Overlay opens a compact always-on-top window directly over your Dofus game. You can check off steps, view objectives, and copy /travel coordinates in 1 click without ever alt-tabbing.",
          },
          {
            question: "Is my progress saved without an account?",
            answer:
              "Yes. All your completed steps and markers are automatically saved in your browser's local storage. If you later connect your Discord account, you can synchronize your progress with your guild.",
          },
          {
            question: "What are the prerequisites for the Sylvan Dofus?",
            answer:
              "The Sylvan Dofus requires completing a long quest series spanning Amakna, Frigost, Divine Dimensions, and the Pandala archipelago, as well as several profession crafting levels.",
          },
          {
            question: "How do I use this guide with my guild?",
            answer:
              "By creating a free guild space on SigilOS, you unlock the collective view: you can see each member's current step in real-time and coordinate dungeon groups and crafting requests.",
          },
        ]
      : [
          {
            question: "Comment fonctionne la mini-fenêtre Overlay en jeu ?",
            answer:
              "L'Overlay en jeu ouvre une petite fenêtre toujours au premier plan directement par-dessus votre jeu Dofus. Vous pouvez cocher vos étapes, voir vos objectifs et copier les coordonnées /travel en 1 clic sans jamais alt-tab.",
          },
          {
            question: "Ma progression est-elle sauvegardée sans compte ?",
            answer:
              "Oui. Toutes vos étapes cochées et vos repères sont automatiquement mémorisés dans le stockage local de votre navigateur. Si vous connectez plus tard votre compte Discord, vous pourrez synchroniser vos données avec votre guilde.",
          },
          {
            question: "Quels sont les prérequis pour le Dofus Sylvestre ?",
            answer:
              "Le Dofus Sylvestre nécessite d'accomplir une vaste série de quêtes sur le continent d'Amakna, Frigost, les dimensions divines et l'archipel de Pandala, ainsi que certains niveaux de métiers pour confectionner des objets de quête.",
          },
          {
            question: "Comment jouer ce guide avec ma guilde ?",
            answer:
              "En créant un espace de guilde gratuit sur SigilOS, vous débloquez la vue collective : vous voyez en temps réel sur quelle étape se trouve chaque membre et pouvez lancer des alertes d'entraide pour les donjons et crafts.",
          },
        ];

  /**
   * V2a-5 (07/11/2026) — le bandeau du guide **n'a plus d'image de fond** : demande
   * user « j'avais demandé de virer l'image floue ». Le flou n'était pas un `filter`
   * mais l'agrandissement d'une source basse résolution en `cover` ; le fond est
   * désormais le dégradé peint de la DA (`.da-guide-hero`) et le **Dofus Sylvestre**
   * est posé à côté du titre. Plus aucune prop d'image à passer.
   */

  // Nonce pour inline scripts de sécurité
  const headersList = await headers();
  const nonce = headersList.get("x-nonce") ?? "";

  // Schema.org HowTo & Breadcrumbs
  const jsonLdData = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: t.almanaxPage.breadcrumbHome, item: getAppBaseUrl() },
        { "@type": "ListItem", position: 2, name: t.rushGuide.breadcrumbGuides, item: `${getAppBaseUrl()}/guides` },
        {
          "@type": "ListItem",
          position: 3,
          name: t.rushGuide.breadcrumbRush,
          item: `${getAppBaseUrl()}/guides/rush-sylvestre`,
        },
      ],
    },
    // Le `HowTo` ne décrit que ce qui est réellement disponible : une page « En construction »
    // n'annonce pas 370 étapes (le BreadcrumbList, lui, reste pour le maillage).
    ...(isUnderConstruction
      ? []
      : [
          {
            "@context": "https://schema.org",
            "@type": "HowTo",
            name: locale === "en" ? "How to obtain the Sylvan Dofus in Dofus Unity" : "Comment obtenir le Dofus Sylvestre sur Dofus Unity",
            description: locale === "en" ? "Complete step-by-step guide to complete quests and obtain the Sylvan Dofus." : "Guide complet étape par étape pour accomplir les quêtes et obtenir le Dofus Sylvestre.",
            image: `${getAppBaseUrl()}/module-dofus/Dofus_Sylvestre.png`,
            totalTime: "PT24H",
            step: milestones.slice(0, 15).map((ms, idx) => ({
              "@type": "HowToStep",
              position: idx + 1,
              name: ms.title,
              text: `Accomplir les quêtes et étapes du chapitre : ${ms.title}`,
            })),
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: rushFaqItems.map((item) => ({
              "@type": "Question",
              name: item.question,
              acceptedAnswer: {
                "@type": "Answer",
                text: item.answer,
              },
            })),
          },
        ]),
  ];

  return (
    <div className="registre min-h-screen w-full flex flex-col bg-background text-foreground">
      <PublicHeader user={session?.user} activePage="guides" isMember={userContext.isMember} />

      <JsonLd id="json-ld-rush-sylvestre" nonce={nonce} data={jsonLdData} />

      <main className="flex-1">
        {/* Filtres de la DA (#da-rough / #da-brush) : montés UNE fois par page —
            sans eux, `filter: url(#da-rough)` ne résout rien et les bords de carte
            restent droits (« si les bords ne sont pas tremblés, c'est qu'il manque »). */}
        <DaWakfuFilters />

        {isUnderConstruction ? (
        <div className="reg-shell py-10 lg:py-14">
          <nav aria-label="Fil d'Ariane" className="mb-6">
            <Link href="/guides" className="reg-link-quiet text-sm">
              ← {t.rushGuide.breadcrumbGuides}
            </Link>
          </nav>

          <header className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="max-w-[62ch]">
              <p className="reg-eyebrow">
                {locale === "en" ? "Sylvan Rush · Interactive Guide" : "Rush Sylvestre · guide interactif"}
              </p>
              <h1 className="mt-3 text-[clamp(1.75rem,3.2vw,2.4rem)] font-bold leading-[1.12] tracking-tight text-foreground">
                {t.rushGuide.title}
              </h1>
              <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
                {t.rushGuide.subtitle}
              </p>
            </div>

            <div className="h-24 w-24 shrink-0 sm:h-28 sm:w-28">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={guide.imageUrl || "/module-dofus/Dofus_Sylvestre.png"}
                alt="Dofus Sylvestre"
                className="h-full w-full object-contain"
                width={112}
                height={112}
              />
            </div>
          </header>

          {/* 🚧 Guide en construction (toggle God `/god/rush-sylvestre` → « Mode Construction ») :
              le guide interactif est remplacé par l'avis d'arrivée — aucun contenu incomplet servi,
              aucun overlay proposé, la page reste accessible et lisible. Ce mode garde la DA
              « Carnet » du site : il n'y a pas de guide à habiller. */}
          <div className="mt-10">
              <div className="flex flex-col items-start gap-4 rounded-2xl border border-warning/30 bg-warning/10 p-6 sm:flex-row sm:items-center sm:gap-5">
                <span
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-warning/30 bg-warning/15"
                  aria-hidden="true"
                >
                  <Construction className="h-6 w-6 text-warning" />
                </span>
                <div>
                  <p className="text-lg font-bold text-foreground">{t.rushGuide.underConstructionTitle}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t.rushGuide.underConstructionHint}</p>
                </div>
              </div>
          </div>
        </div>
        ) : (
          <>
            <TourProvider
              scope="public"
              visitorConnected={!!session?.user}
              locale={locale === "en" ? "en" : "fr"}
            >
              <PublicRushGuideClient
                guide={guide}
                milestones={milestones}
                dofusIndex={DOFUSDEX_COVERAGE_INDEX}
                isConnected={!!session?.user}
                visitor={guideVisitor}
              />
            </TourProvider>

            {/* La FAQ reste hors du guide interactif : c'est du contenu de page,
                pas une brique de la fenêtre (elle garde la DA « Carnet » du site). */}
            <div className="reg-shell py-10 lg:py-14">

          {/* Questions fréquentes — masquées tant que le guide n'est pas disponible (elles
              décrivent l'overlay et le suivi de guilde, donc des fonctions pas encore ouvertes). */}
          {!isUnderConstruction && (
          <section aria-labelledby="faq-rush" className="mt-14 border-t border-border pt-10">
            <h2 id="faq-rush" className="reg-eyebrow">
              {locale === "en" ? "Frequently Asked Questions about Sylvan Dofus" : "Questions fréquentes sur le Dofus Sylvestre"}
            </h2>

            <div className="reg-faq mt-4">
              {rushFaqItems.map((item) => (
                <details key={item.question}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          </section>
          )}
            </div>
          </>
        )}
      </main>

      <GalacticFooter isMember={userContext.isMember} />
    </div>
  );
}
