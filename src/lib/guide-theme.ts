import type { DaScopeBlock } from "./da-scope";
import { raidImagePath } from "./calendar-event-images";
import { loadHtml } from "./html-lite";

export type GuideDaBlock = Exclude<DaScopeBlock, "custom">;

export interface GuideTheme {
  block: GuideDaBlock;
  banner: string;
  bannerAlt: { fr: string; en: string };
  /** Cadrage vertical de la bannière quand l'illustration est portrait (ex. visuels officiels de raid). */
  bannerPosition?: string;
  /** Dimensions intrinsèques du visuel (indice de ratio avant chargement). */
  bannerWidth?: number;
  bannerHeight?: number;
}

const DEFAULT_GUIDE_THEME: GuideTheme = {
  block: "emeraude",
  banner: "/assets/landing/guides-carte.webp",
  bannerAlt: {
    fr: "Illustration gouache d'une carte et de guides de guilde",
    en: "Gouache illustration of a guild map and guides",
  },
};

const GUIDE_THEMES: Record<string, GuideTheme> = {
  "guide-elevage-enclos-guilde-dofus": {
    block: "ocre",
    banner: "/assets/landing/guides-carte.webp",
    bannerAlt: {
      fr: "Illustration gouache d'exploration pour le guide d'élevage",
      en: "Gouache exploration illustration for the breeding guide",
    },
  },
  "poids-runes-forgemagie-dofus": {
    block: "ocre",
    banner: "/assets/landing/modules-qg.webp",
    bannerAlt: {
      fr: "Illustration gouache d'atelier pour la forgemagie",
      en: "Gouache workshop illustration for smithmagic",
    },
  },
  "guide-brisage-rentabilite-runes": {
    block: "ocre",
    banner: "/assets/landing/modules-qg.webp",
    bannerAlt: {
      fr: "Illustration gouache d'atelier pour le brisage de runes",
      en: "Gouache workshop illustration for rune crushing",
    },
  },
  "raid-gigalodon-dofus-guide": {
    block: "cauchemar",
    banner: raidImagePath("gigalodon"),
    bannerPosition: "center 30%",
    bannerWidth: 765,
    bannerHeight: 1024,
    bannerAlt: {
      fr: "Illustration officielle du Gouffre du Gigalodon : le boss abyssal et son équipe de guilde",
      en: "Official illustration of the Gigalodon Abyss: the abyssal boss and its guild party",
    },
  },
  "raid-sanctuaire-jardins-eternels-dofus-guide": {
    block: "cauchemar",
    banner: raidImagePath("jardin"),
    bannerPosition: "center 32%",
    bannerWidth: 765,
    bannerHeight: 1024,
    bannerAlt: {
      fr: "Illustration officielle du Sanctuaire des Jardins Éternels : la reine et le gardien face aux aventuriers",
      en: "Official illustration of the Eternal Gardens Sanctuary: the queen and guardian facing adventurers",
    },
  },
  "creer-gerer-guilde-dofus-2026": {
    block: "emeraude",
    banner: "/assets/landing/communaute-camp.webp",
    bannerAlt: {
      fr: "Illustration gouache de campement pour la gestion de guilde",
      en: "Gouache camp illustration for guild management",
    },
  },
  "gerer-discord-guilde-dofus": {
    block: "emeraude",
    banner: "/assets/landing/communaute-camp.webp",
    bannerAlt: {
      fr: "Illustration gouache communautaire pour le Discord de guilde",
      en: "Gouache community illustration for guild Discord",
    },
  },
};

export function guideThemeFor(slug: string): GuideTheme {
  return GUIDE_THEMES[slug] ?? DEFAULT_GUIDE_THEME;
}

export interface GuideFaqItem {
  question: string;
  answer: string;
}

/**
 * Texte visible d'un fragment HTML (FAQ JSON-LD / extraction).
 * Passe par le parseur `html-lite` (parse5) : décodage des entités en UNE passe
 * et suppression des balises par l'arbre, pas par regex — élimine le double
 * décodage (`&amp;lt;` → `<`) et la sanitisation incomplète (CodeQL #144/#145).
 */
function stripTags(html: string): string {
  return loadHtml(html)("body").text().replace(/\s+/g, " ").trim();
}

/**
 * Extrait les paires Question/Réponse d'une section FAQ HTML (`<h2>...Questions fréquentes...</h2>`
 * ou `<h2>...Frequently Asked Questions...</h2>` suivie de couples `<h3>...</h3><p>...</p>`).
 * Source unique entre le corps du guide et le JSON-LD `FAQPage`.
 */
export function extractFaqFromHtml(html: string): GuideFaqItem[] {
  const faqHeading = /<h2[^>]*>[^<]*(?:questions?\s+fr[eé]quentes?|frequently\s+asked\s+questions?)[^<]*<\/h2>/i;
  const match = faqHeading.exec(html);
  if (!match || match.index === undefined) return [];

  const afterHeading = html.slice(match.index + match[0].length);
  const nextH2 = afterHeading.search(/<h2[\s>]/i);
  const section = nextH2 === -1 ? afterHeading : afterHeading.slice(0, nextH2);

  const items: GuideFaqItem[] = [];
  const pairRe = /<h3[^>]*>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/gi;
  for (const pair of section.matchAll(pairRe)) {
    const question = stripTags(pair[1]);
    const answer = stripTags(pair[2]);
    if (question && answer) {
      items.push({ question, answer });
    }
  }
  return items;
}
