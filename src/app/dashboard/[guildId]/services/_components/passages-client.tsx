"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Button } from "@/components/ui/button";
import { Plus, Search, Key, Handshake, Lock, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ServiceCard } from "./service-card";
import { ServiceForm } from "./service-form";
import { LoanCard } from "./loan-card";
import { LoanForm } from "./loan-form";
import { type ServiceListingWithProfile, type ServiceRequestWithDetails } from "@/server/actions/service-actions";
import { CATEGORY_LABELS } from "@/server/actions/services-constants";
import { type LoanWithProfiles } from "@/server/actions/loan-actions";
import { type ServiceFeedbackWithProvider, type ProviderRanking, getServiceRequestForFeedback } from "@/server/actions/service-feedback-actions";
import { FeedbacksView } from "./feedbacks-view";
import { FeedbackModal } from "./feedback-modal";
import { ServiceRequestsView } from "./service-requests-view";
import { ServiceCategory } from "@prisma/client";
import { Star, Clock } from "lucide-react";

type Tab = "services" | "demandes" | "feedbacks" | "prets";

interface PassagesClientProps {
    guildId: string;
    userId?: string;
    profileId?: string;
    isAdmin: boolean;
    canCreate: boolean;
    listings: ServiceListingWithProfile[];
    requests?: ServiceRequestWithDetails[];
    feedbacks?: ServiceFeedbackWithProvider[];
    rankings?: ProviderRanking[];
    loans: LoanWithProfiles[];
    maintenance?: {
        serviceMarketplaceEnabled: boolean;
        serviceMarketplaceMessage: string | null;
        serviceLoansEnabled: boolean;
        serviceLoansMessage: string | null;
    };
    servicesDiscordConfigured?: boolean;
    /** Salon **forum** des annonces configuré (bandeau admin si absent). */
    listingsDiscordConfigured?: boolean;
    loansDiscordConfigured?: boolean;
    // #71 — prévisu du salon dans la modale de prêt
    loansChannelName?: string | null;
}

export function PassagesClient({
    guildId,
    userId,
    profileId,
    isAdmin,
    canCreate,
    listings,
    requests = [],
    feedbacks = [],
    rankings = [],
    loans,
    maintenance,
    servicesDiscordConfigured = false,
    listingsDiscordConfigured = false,
    loansDiscordConfigured = false,
    loansChannelName = null,
}: PassagesClientProps) {
    const [tab, setTab] = useState<Tab>("services");
    const searchParams = useSearchParams();
    const router = useRouter();
    const contactListingId = searchParams.get("contact");

    const [showServiceForm, setShowServiceForm] = useState(false);
    const [showLoanForm, setShowLoanForm] = useState(false);
    const [feedbackTarget, setFeedbackTarget] = useState<{
        providerName: string;
        serviceTitle: string;
        serviceRequestId: string;
        feedbackToken: string;
    } | null>(null);
    const tabsRef = useRef<HTMLDivElement>(null);

    const clearFeedbackParam = () => {
        if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            if (url.searchParams.has("feedback")) {
                url.searchParams.delete("feedback");
                window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
            }
        }
    };

    // Auto-select tab and open feedback modal if URL parameters are present (?feedback=token or ?tab=demandes)
    useEffect(() => {
        const tabParam = searchParams.get("tab");
        if (tabParam && ["services", "demandes", "feedbacks", "prets"].includes(tabParam)) {
            setTab(tabParam as Tab);
        }

        const feedbackParam = searchParams.get("feedback");
        if (feedbackParam) {
            const found = requests.find((r) => r.feedbackToken === feedbackParam);
            if (found && !found.hasFeedback && found.feedbackToken) {
                setFeedbackTarget({
                    providerName: found.providerProfile?.pseudoDofus || found.providerProfile?.discordNickname || "Prestataire",
                    serviceTitle: found.listing.title,
                    serviceRequestId: found.id,
                    feedbackToken: found.feedbackToken,
                });
            } else {
                // Au-delà des 100 dernières demandes chargées, lookup serveur par jeton.
                getServiceRequestForFeedback(guildId, feedbackParam).then((res) => {
                    if (!res.success || !res.data) return;
                    setFeedbackTarget({
                        providerName: res.data.providerName,
                        serviceTitle: res.data.listing.title,
                        serviceRequestId: res.data.id,
                        feedbackToken: res.data.feedbackToken,
                    });
                }).catch(() => undefined);
            }
            // Nettoie l'URL pour ne pas rouvrir la modale à chaque rafraîchissement
            clearFeedbackParam();
        }
    }, [searchParams, requests, guildId]);

    const isMarketplaceDisabled = maintenance && !maintenance.serviceMarketplaceEnabled && !isAdmin;
    const isLoansDisabled = maintenance && !maintenance.serviceLoansEnabled && !isAdmin;

    // Configuration Discord par onglet : annonces = forum dédié, demandes/avis = salon
    // des demandes, prêts = salon des prêts. Seul l'admin voit le bandeau de configuration ;
    // le module reste utilisable sans Discord côté membre (publication locale / statut).
    const isCurrentDiscordConfigured =
        tab === "services" ? listingsDiscordConfigured
        : tab === "demandes" || tab === "feedbacks" ? servicesDiscordConfigured
        : loansDiscordConfigured;
    const showDiscordWarning = isAdmin && !isCurrentDiscordConfigured;

    const MaintenanceView = ({ message, label }: { message?: string | null, label: string }) => (
        <div className="flex min-h-[400px] flex-col items-center justify-center rounded-lg border border-border bg-surface/40 p-8 text-center">
            <div className="max-w-md space-y-4">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-lg border border-warning/20 bg-warning/10">
                    <Lock className="w-10 h-10 text-warning" />
                </div>
                <div>
                    <h3 className="text-xl font-bold text-foreground">Espace en maintenance</h3>
                    <p className="mt-1 text-caption font-bold text-warning">{label}</p>
                </div>
                <div className="rounded-lg border border-border bg-surface p-4">
                    <p className="text-sm leading-relaxed text-foreground italic">
                        "{message || "Cet onglet est temporairement désactivé par un administrateur. Revenez plus tard !"}"
                    </p>
                </div>
                <p className="text-caption text-muted-foreground font-bold">SigilOS Safety Protocol</p>
            </div>
        </div>
    );

    const handleTabChange = (t: Tab) => {
        setTab(t);
    };

    // Recherche unique — s'applique à l'onglet courant (marketplace, demandes, livre d'or, prêts).
    // Un seul état évite les doubles barres de recherche et les largeurs instables au switch d'onglet.
    const [globalSearch, setGlobalSearch] = useState("");

    // Service-specific filter
    const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

    // Loan filter — par défaut on cache les archives (RETURNED/CANCELLED)
    const [loanFilter, setLoanFilter] = useState<string>("ACTIVE");

    // Filtered data
    const filteredListings = listings.filter((l) => {
        const matchCat = categoryFilter === "ALL" || l.category === categoryFilter;
        const q = globalSearch.toLowerCase();
        const matchSearch = !q ||
            l.title.toLowerCase().includes(q) ||
            (l.description?.toLowerCase().includes(q) ?? false);
        return matchCat && matchSearch;
    });

    const filteredLoans = loans.filter((l) => {
        const q = globalSearch.toLowerCase();
        const matchType =
            loanFilter === "ACTIVE" ? (l.status === "ACTIVE" || l.status === "PARTIAL") :
                loanFilter === "ARCHIVED" ? (l.status === "RETURNED" || l.status === "CANCELLED") :
                    loanFilter === "MINE" ? (l.lender.id === profileId || l.borrower.id === profileId) :
                        true;
        const matchSearch = !q || l.description?.toLowerCase().includes(q);
        return matchType && matchSearch;
    });

    const activeLoanCount = loans.filter(l => l.status === "ACTIVE" || l.status === "PARTIAL").length;
    const archivedLoanCount = loans.filter(l => l.status === "RETURNED" || l.status === "CANCELLED").length;
    const pendingRequestCount = requests.filter(r => r.status === "PENDING").length;
    const showMarketplaceCta = tab === "services" && canCreate && !isMarketplaceDisabled;
    const showLoansCta = tab === "prets" && canCreate && !isLoansDisabled;

    /** Retour « Avis » d'une carte : stable pour la mémoïsation de `ServiceCard`. */
    const handleFeedbackClick = useCallback((providerName: string) => {
        setGlobalSearch(providerName);
        setTab("feedbacks");
    }, []);

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-5">
            {/* Navigation unifiée & Actions — barre à dimensions fixes (anti-CLS au switch d'onglet) */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-1">
                {/* Deux espaces distincts : Services (marketplace, demandes, avis) puis Prêts */}
                <div ref={tabsRef} data-tour="services-tabs" className="flex flex-wrap items-center gap-2 min-w-0">
                    <div
                        aria-label="Services"
                        className="flex items-center gap-1 p-1 bg-surface/80 rounded-lg border border-border overflow-x-auto no-scrollbar min-h-[40px]"
                    >
                        <button
                            onClick={() => handleTabChange("services")}
                            className={cn(
                                "flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-lg transition-colors shrink-0",
                                tab === "services"
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground hover:bg-surface"
                            )}
                        >
                            <Key className="w-3.5 h-3.5" aria-hidden="true" />
                            Marketplace
                            <span className={cn(
                                "text-[11px] px-1.5 rounded-full font-bold min-w-[26px] h-4 inline-flex items-center justify-center tabular-nums",
                                tab === "services" ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                            )}>
                                {listings.length}
                            </span>
                        </button>

                        <button
                            onClick={() => handleTabChange("demandes")}
                            className={cn(
                                "flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-lg transition-colors shrink-0",
                                tab === "demandes"
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground hover:bg-surface"
                            )}
                        >
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Demandes
                            <span
                                aria-hidden={pendingRequestCount === 0}
                                className={cn(
                                    "h-4 min-w-[20px] px-1 rounded-full text-[10px] font-bold inline-flex items-center justify-center tabular-nums",
                                    pendingRequestCount > 0
                                        ? "bg-warning text-warning-foreground"
                                        : "invisible"
                                )}
                            >
                                {pendingRequestCount}
                            </span>
                        </button>

                        <button
                            onClick={() => handleTabChange("feedbacks")}
                            className={cn(
                                "flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-lg transition-colors shrink-0",
                                tab === "feedbacks"
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground hover:bg-surface"
                            )}
                        >
                            <Star className="w-3.5 h-3.5" aria-hidden="true" />
                            Livre d'or
                            <span className={cn(
                                "text-[11px] px-1.5 rounded-full font-bold min-w-[26px] h-4 inline-flex items-center justify-center tabular-nums",
                                feedbacks.length > 0
                                    ? (tab === "feedbacks" ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground")
                                    : "invisible"
                            )}>
                                {feedbacks.length}
                            </span>
                        </button>
                    </div>

                    <span className="hidden sm:block h-6 w-px bg-border" aria-hidden="true" />

                    <div
                        aria-label="Prêts"
                        className="flex items-center gap-1 p-1 bg-surface/80 rounded-lg border border-border min-h-[40px]"
                    >
                        <button
                            onClick={() => handleTabChange("prets")}
                            className={cn(
                                "flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-lg transition-colors shrink-0",
                                tab === "prets"
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground hover:bg-surface"
                            )}
                        >
                            <Handshake className="w-3.5 h-3.5" aria-hidden="true" />
                            Prêts
                            <span
                                aria-hidden={activeLoanCount === 0}
                                className={cn(
                                    "h-4 min-w-[20px] px-1 rounded-full text-[10px] font-bold inline-flex items-center justify-center tabular-nums",
                                    activeLoanCount > 0
                                        ? "bg-warning text-warning-foreground"
                                        : "invisible"
                                )}
                            >
                                {activeLoanCount}
                            </span>
                        </button>
                    </div>
                </div>

                {/* Right controls: Search & Primary Action — largeurs fixes, hauteur stable */}
                <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto min-h-[36px]">
                    <div className="relative flex-1 sm:flex-none sm:w-60 shrink-0">
                        <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                        <Input
                            value={globalSearch}
                            onChange={(e) => setGlobalSearch(e.target.value)}
                            placeholder={
                                tab === "demandes" ? "Rechercher une demande..." :
                                tab === "feedbacks" ? "Rechercher un avis..." :
                                tab === "prets" ? "Rechercher un prêt..." :
                                "Rechercher..."
                            }
                            className="pl-9 h-9 w-full bg-surface/80 border-border text-xs rounded-lg focus:border-primary"
                        />
                    </div>

                    <div className="shrink-0 sm:min-w-[160px] flex items-center justify-end">
                        {showMarketplaceCta ? (
                            <Button
                                data-tour="services-create"
                                onClick={() => setShowServiceForm(true)}
                                size="sm"
                                className="h-9 px-3.5 text-xs font-bold rounded-lg whitespace-nowrap"
                            >
                                <Plus className="h-3.5 w-3.5 mr-1.5" /> Publier une offre
                            </Button>
                        ) : showLoansCta ? (
                            <Button
                                onClick={() => setShowLoanForm(true)}
                                size="sm"
                                className="h-9 px-3.5 text-xs font-bold rounded-lg whitespace-nowrap"
                            >
                                <Plus className="h-3.5 w-3.5 mr-1.5" /> Nouveau prêt
                            </Button>
                        ) : (
                            <div className="h-9 hidden sm:block sm:w-[160px]" aria-hidden="true" />
                        )}
                    </div>
                </div>
            </div>

            {showDiscordWarning && (
                <div className="flex items-center gap-3 p-3.5 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <div>
                        <p className="font-bold">Salon Discord non configuré</p>
                        <p className="text-muted-foreground text-[11px] mt-0.5">Le salon Discord de cet onglet n'est pas renseigné dans l'administration (Paramètres {'>'} Services). Les publications Discord sont désactivées ; la configuration se fait côté admin.</p>
                    </div>
                </div>
            )}

            {/* TAB: Services */}
            <div className={tab === "services" ? "block" : "hidden"} data-tour="services-board">
                {isMarketplaceDisabled ? (
                    <MaintenanceView label="Services" message={maintenance?.serviceMarketplaceMessage} />
                ) : (
                    <div className="space-y-4 min-h-[420px]">
                        {isAdmin && !listingsDiscordConfigured && (
                            <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-bold">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                    Aucun salon <strong>forum</strong> n&apos;est configuré pour les annonces : les services publiés n&apos;apparaissent pas sur Discord.
                                </span>
                                <a
                                    href={`/dashboard/${guildId}/admin/settings?tab=services`}
                                    className="underline underline-offset-2 hover:opacity-80"
                                >
                                    Configurer
                                </a>
                            </div>
                        )}
                        {maintenance && !maintenance.serviceMarketplaceEnabled && isAdmin && (
                            <div className="flex items-center gap-2 p-2 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-bold mb-3">
                                <AlertTriangle className="w-3.5 h-3.5" /> Mode maintenance actif (Visible uniquement par l'admin)
                            </div>
                        )}

                        {/* Filtre de catégorie — hauteur fixe min-h-[36px], même gabarit que les autres onglets */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 min-h-[36px]">
                            <div className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto">
                                <span className="text-xs font-bold text-muted-foreground shrink-0">Catégorie :</span>
                                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                                    <SelectTrigger className="min-w-0 flex-1 sm:w-[190px] sm:flex-none bg-surface/80 border-border h-9 text-xs rounded-lg">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                        <SelectItem value="ALL">Toutes les offres</SelectItem>
                                        {(Object.entries(CATEGORY_LABELS) as [ServiceCategory, string][]).map(([key, label]) => (
                                            <SelectItem key={key} value={key}>{label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <span className="text-xs text-muted-foreground">
                                {filteredListings.length} {filteredListings.length > 1 ? "offres disponibles" : "offre disponible"}
                            </span>
                        </div>

                        {filteredListings.length === 0 ? (
                            <div className="flex flex-col items-center justify-center min-h-[300px] border border-dashed border-border rounded-lg bg-surface">
                                <Key className="h-8 w-8 text-muted-foreground mb-3" />
                                <p className="text-muted-foreground text-sm font-bold">Aucun service publié</p>
                                <p className="text-muted-foreground text-xs mt-1">
                                    {globalSearch ? `Aucun résultat pour "${globalSearch}"` : "Sois le premier à proposer un service !"}
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                {filteredListings.map((listing) => (
                                    <ServiceCard
                                        key={listing.id}
                                        listing={listing}
                                        guildId={guildId}
                                        currentProfileId={profileId}
                                        isAdmin={isAdmin}
                                        autoOpenContact={contactListingId === listing.id}
                                        onFeedbackClick={handleFeedbackClick}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* TAB: Demandes en cours */}
            <div className={tab === "demandes" ? "block min-h-[420px]" : "hidden"}>
                <ServiceRequestsView
                    guildId={guildId}
                    requests={requests}
                    currentUserId={userId}
                    currentProfileId={profileId}
                    isAdmin={isAdmin}
                    searchQuery={globalSearch}
                    onSearchQueryChange={setGlobalSearch}
                    onLeaveFeedback={(req) => {
                        if (!req.feedbackToken) {
                            // Jeton absent (déjà consommé ou demande ancienne) : pas de faux bouton.
                            return;
                        }
                        setFeedbackTarget({
                            providerName: req.providerProfile?.pseudoDofus || req.providerProfile?.discordNickname || "Prestataire",
                            serviceTitle: req.listing.title,
                            serviceRequestId: req.id,
                            feedbackToken: req.feedbackToken,
                        });
                    }}
                />
            </div>

            {/* TAB: Livre d'or & Feedbacks */}
            <div className={tab === "feedbacks" ? "block min-h-[420px]" : "hidden"}>
                <FeedbacksView
                    guildId={guildId}
                    feedbacks={feedbacks}
                    rankings={rankings}
                    isAdmin={isAdmin}
                    searchQuery={globalSearch}
                    onSearchQueryChange={setGlobalSearch}
                />
            </div>

            {/* TAB: Prêts */}
            <div className={tab === "prets" ? "block" : "hidden"}>
                {isLoansDisabled ? (
                    <MaintenanceView label="Prêts" message={maintenance?.serviceLoansMessage} />
                ) : (
                    <div className="space-y-4 min-h-[420px]">
                        <div className="flex items-start gap-2.5 border-b border-border pb-3">
                            <Handshake className="h-5 w-5 shrink-0 text-info mt-0.5" aria-hidden="true" />
                            <div>
                                <h2 className="text-base font-bold text-foreground leading-tight">Prêts entre membres</h2>
                                <p className="text-xs text-muted-foreground mt-0.5">Kamas, stuff et ressources prêtés entre membres de la guilde.</p>
                            </div>
                        </div>
                        {maintenance && !maintenance.serviceLoansEnabled && isAdmin && (
                            <div className="flex items-center gap-2 p-2 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-bold mb-3">
                                <AlertTriangle className="w-3.5 h-3.5" /> Mode maintenance actif (Visible uniquement par l'admin)
                            </div>
                        )}

                        {/* Filtre de statut — hauteur fixe min-h-[36px], même gabarit que les autres onglets */}
                        <div className="flex items-center gap-2 flex-wrap pt-1 min-h-[36px]">
                            <span className="text-xs font-bold text-muted-foreground mr-1">Statut :</span>
                            {([
                                { key: "ACTIVE", label: "En cours", badge: activeLoanCount },
                                { key: "MINE", label: "Mes prêts", badge: null },
                                { key: "ARCHIVED", label: "Historique", badge: archivedLoanCount },
                            ] as const).map(({ key, label, badge }) => (
                                <button
                                    key={key}
                                    onClick={() => setLoanFilter(key)}
                                    className={cn(
                                        "flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border transition-colors",
                                        loanFilter === key
                                            ? "bg-primary text-primary-foreground border-primary"
                                            : "border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-surface/80"
                                    )}
                                >
                                    {label}
                                    {badge !== null && badge > 0 && (
                                        <span className={cn(
                                            "text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums",
                                            loanFilter === key ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                                        )}>
                                            {badge}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                        {filteredLoans.length === 0 ? (
                            <div className="flex flex-col items-center justify-center min-h-[300px] border border-dashed border-border rounded-lg bg-surface">
                                <Handshake className="h-8 w-8 text-muted-foreground mb-3" />
                                <p className="text-muted-foreground text-sm font-bold">Aucun prêt enregistré</p>
                                <p className="text-muted-foreground text-xs mt-1">
                                    {globalSearch ? `Aucun résultat pour "${globalSearch}"` : "Les prêts entre membres apparaîtront ici."}
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {filteredLoans.map((loan) => (
                                    <LoanCard key={loan.id} loan={loan} guildId={guildId} currentProfileId={profileId} isAdmin={isAdmin} />
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Dialogs */}
            <ServiceForm open={showServiceForm} onOpenChange={setShowServiceForm} guildId={guildId} />
            <LoanForm
                open={showLoanForm}
                onOpenChange={setShowLoanForm}
                guildId={guildId}
                currentProfileId={profileId}
                isDiscordConfigured={loansDiscordConfigured}
                channelName={loansChannelName}
            />
            {feedbackTarget && (
                <FeedbackModal
                    isOpen={!!feedbackTarget}
                    onClose={() => {
                        setFeedbackTarget(null);
                        clearFeedbackParam();
                    }}
                    onSuccess={() => {
                        setFeedbackTarget(null);
                        clearFeedbackParam();
                        router.refresh();
                    }}
                    guildId={guildId}
                    providerName={feedbackTarget.providerName}
                    serviceTitle={feedbackTarget.serviceTitle}
                    serviceRequestId={feedbackTarget.serviceRequestId}
                    feedbackToken={feedbackTarget.feedbackToken}
                />
            )}
        </div>
    );
}