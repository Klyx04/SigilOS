import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { getPublicGuildShowcase } from "@/server/actions/presentation-actions";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { LandingHero } from "@/components/landing/wakfu/hero";
import { LandingModules } from "@/components/landing/wakfu/modules";
import { LandingOverlays } from "@/components/landing/wakfu/overlays";
import { LandingRush } from "@/components/landing/wakfu/rush";
import { LandingDofusdex } from "@/components/landing/wakfu/dofusdex";
import { LandingWorkflow } from "@/components/landing/wakfu/workflow";
import { LandingTools } from "@/components/landing/wakfu/tools";
import { LandingProof } from "@/components/landing/wakfu/proof";
import { LandingSetup } from "@/components/landing/wakfu/setup";
import { getServerI18n } from "@/lib/i18n/server";
import { redirectGuildlessUserToVisitorSpace } from "@/server/visitor-entry";

export const revalidate = 3600; // ISR 1h — page d'accueil publique (contenu stable), accéléra le chargement & le SEO

const baseUrl = getAppBaseUrl();

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [session, params] = await Promise.all([auth(), searchParams]);
  const { t, locale } = await getServerI18n();

  const { getUserContext } = await import("@/server/actions/user-actions");
  const userContext = await getUserContext();

  const authError = typeof params?.error === "string" ? params.error : undefined;
  if (authError) {
    redirect(`/auth/error?error=${authError}`);
  }

  // Un membre connecté disposant d'au moins une guilde accessible ou éligible au déploiement
  // est aiguillé directement vers son QG / dashboard.
  if (session?.user) {
    const { getGuildsSeparated } = await import("@/server/actions/user-actions");
    const separated = await getGuildsSeparated();
    if (separated.active.length > 0 || separated.pending.length > 0) {
      redirect("/dashboard");
    }

    // 🔓 Porte visiteur (D-V13) — même règle que `/dashboard`, une seule source
    // (`src/server/visitor-entry.ts`). Un compte sans aucune guilde (active, en attente ou à
    // déployer) part dans son espace perso ; Discord en échec ⇒ aucune redirection.
    await redirectGuildlessUserToVisitorSpace({
      hasGuild: separated.active.length + separated.pending.length + separated.awaiting.length > 0,
      guildLookupFailed: separated.lookupFailed,
    });
  }

  const showcaseGuilds = await getPublicGuildShowcase(6);

  const clientId = process.env.DISCORD_CLIENT_ID || process.env.AUTH_DISCORD_ID || "";
  const { getPlatformConfig } = await import("@/server/actions/platform-config-actions");
  const platformRes = await getPlatformConfig().catch(() => null);
  const autoOnboardingOn =
    (platformRes?.success ? (platformRes.data as { autoOnboardingEnabled?: boolean } | undefined)?.autoOnboardingEnabled : undefined) !==
    false;

  // [AUDIT 2026] Retrieve nonce for inline scripts
  const headersList = await headers();
  const nonce = headersList.get("x-nonce") ?? "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "name": "SigilOS",
        "applicationCategory": "GameApplication",
        "operatingSystem": "Web",
        "url": baseUrl,
        "description":
          locale === "en"
            ? "SigilOS is the complete guild toolkit for Dofus Unity: dungeon runs, quests, raids, Dream Runs, members and progression, connected to Discord. Game tools stay open, even without an account."
            : "SigilOS est l'outil complet de gestion de guilde Dofus Unity : sorties, quêtes, raids, Songes, membres et progression, relié à Discord. Les outils de jeu restent ouverts, même sans compte.",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "EUR",
        },
        "creator": {
          "@type": "Organization",
          "name": "SigilOS",
          "url": baseUrl,
        },
      },
      {
        "@type": "FAQPage",
        "mainEntity": t.landing.faqItems.map((item) => ({
          "@type": "Question",
          "name": item.q,
          "acceptedAnswer": { "@type": "Answer", "text": item.a },
        })),
      },
    ],
  };

  return (
    <>
      <JsonLd id="json-ld" nonce={nonce} data={jsonLd} />

      <div
        data-da="wakfu"
        data-block="emeraude"
        className="da-public da-grain relative flex min-h-screen flex-col bg-background text-foreground"
      >
        <DaWakfuFilters />
        <a className="reg-skip" href="#contenu">
          {t.nav.skipToContent}
        </a>

        <PublicHeader user={session?.user} variant="hero" isMember={userContext.isMember} surface="wakfu" />

        <main id="contenu" className="flex-1 w-full">
          <LandingHero autoOnboardingOn={autoOnboardingOn} />

          <LandingModules />

          <LandingOverlays />

          <LandingRush />

          <LandingDofusdex autoOnboardingOn={autoOnboardingOn} />

          <LandingWorkflow />

          <LandingTools />

          <LandingProof guilds={showcaseGuilds} />

          <LandingSetup clientId={clientId} autoOnboardingOn={autoOnboardingOn} />
        </main>

        <GalacticFooter isMember={userContext.isMember} />
      </div>
    </>
  );
}
