"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Plus, X, MessageSquare, Gamepad2, ArrowLeft } from "lucide-react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { serviceCategoryIconPath, serviceOcrePackIconPaths } from "@/lib/services/service-icons";
import { createServiceListing, updateServiceListing, type ServiceListingWithProfile } from "@/server/actions/service-actions";
import { getDungeonForEdit, type DungeonWithAchievements } from "@/server/actions/picker-actions";
import { ServiceCategory } from "@prisma/client";
import { toast } from "sonner";
import { UnsavedChangesGuard, isDirty } from "@/components/ui/unsaved-changes-guard";
import { DungeonPicker, type DungeonSelection } from "./dungeon-picker";
import { QuestPicker, type QuestSelection } from "./quest-picker";
import { DofusItemSearch } from "./dofus-item-search";
import { DOFUS_JOBS, type DofusItem } from "@/lib/dofusdude-client";
import { DOFUS_JOBS as _ALL_JOBS_MAP, JOB_CATEGORIES, DOFUS_CLASSES } from "@/lib/dofus-assets";
import Image from "next/image";
import { AvailabilityPreview } from "./availability-preview";
import { GuildArtisansInline } from "@/components/shared/guild-artisans-inline";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

// Forgemagie-only jobs (flat list)
export const FM_JOBS = (_ALL_JOBS_MAP[JOB_CATEGORIES.FORGEMAGIE] as ReadonlyArray<{ id: string; name: string; icon: string }>)
    .map((j, i) => ({ id: i + 1, name: j.name, iconUrl: j.icon }));

// ---------------------------------------------------------------------------
// TYPES & CONSTANTS
// ---------------------------------------------------------------------------

interface ServiceFormProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    guildId: string;
    /** Annonce existante : le formulaire complet repart de ses valeurs et l'enregistre. */
    editing?: ServiceListingWithProfile | null;
}

type PriceTier = { label: string; price: string };
type OcrePack = "boss" | "boss_archi" | "archi";

const OCRE_PACKS: { value: OcrePack; label: string }[] = [
    { value: "boss", label: "Pack Boss" },
    { value: "boss_archi", label: "Pack Boss + Archi" },
    { value: "archi", label: "Pack Archi" },
];

// Catégories affichées (AUTRE supprimé per spec) — une seule teinte d'accent pour tout le formulaire.
const VISIBLE_CATEGORIES: { key: ServiceCategory; label: string }[] = [
    { key: "PASSAGE_DONJON", label: "Donjon" },
    { key: "FORGEMAGIE", label: "Forgemagie" },
    { key: "METIER", label: "Métier / Pack" },
    { key: "QUETE", label: "Combat de quête / Dofus" },
    { key: "OCRE", label: "Quête Ocre" },
    { key: "TUTORAT", label: "Tutorat" },
];



// ---------------------------------------------------------------------------
// MAIN COMPONENT
// ---------------------------------------------------------------------------

// #228 — Valeurs initiales d'un formulaire de service vierge → détection « sale ».
const SERVICE_DEFAULTS = {
    category: "PASSAGE_DONJON",
    title: "", description: "", price: "", availability: "",
    contactDiscord: true, contactIngame: false, publishToDiscord: true,
    dungeonSelection: null, priceTiers: [] as any[],
    questSelection: null,
    selectedJobs: [] as string[], fmItem: "", passTrans: "", commandeExo: false, fmLinkedItem: null,
    ocrePack: "boss", ocrePrice: "",
    metierMode: "craft", selectedMetierJob: "",
    eleveurOptions: {
        emeraude: { active: false, price: "" },
        dragodinde: { active: false, price: "", gen: "all" },
        muldo: { active: false, price: "", gen: "all" },
        volkorne: { active: false, price: "", gen: "all" },
        pack100: { active: false, price: "" },
        pack1000: { active: false, price: "" },
    },
    tutoratBases: false, tutoratBasesPrice: "", tutoratAvance: false, tutoratAvancePrice: "", tutoratStuff: false, tutoratStuffPrice: "", tutoratClasses: [] as string[],
};

export function ServiceForm({ open, onOpenChange, guildId, editing = null }: ServiceFormProps) {
    const router = useRouter();
    const isEdit = Boolean(editing);
    const [loading, setLoading] = useState(false);
    const [hydrating, setHydrating] = useState(false);
    const hydratedRef = useRef<string | null>(null);
    const [step, setStep] = useState<1 | 2>(1);

    // Common
    const [category, setCategory] = useState<ServiceCategory>("PASSAGE_DONJON");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [price, setPrice] = useState("");
    const [availability, setAvailability] = useState("");
    const [contactDiscord, setContactDiscord] = useState(true);
    const [contactIngame, setContactIngame] = useState(false);
    const [publishToDiscord, setPublishToDiscord] = useState(true);

    // PASSAGE_DONJON
    const [dungeonSelection, setDungeonSelection] = useState<DungeonSelection | null>(null);
    const [priceTiers, setPriceTiers] = useState<PriceTier[]>([]);

    // QUETE
    const [questSelection, setQuestSelection] = useState<QuestSelection | null>(null);

    // FORGEMAGIE
    const [selectedJobs, setSelectedJobs] = useState<string[]>([]);
    const [fmItem, setFmItem] = useState("");
    const [passTrans, setPassTrans] = useState("");
    const [commandeExo, setCommandeExo] = useState(false); // OUI/NON toggle
    const [fmLinkedItem, setFmLinkedItem] = useState<DofusItem | null>(null);

    // OCRE
    const [ocrePack, setOcrePack] = useState<OcrePack>("boss");
    const [ocrePrice, setOcrePrice] = useState("");

    // METIER
    const [metierMode, setMetierMode] = useState<"craft" | "pack">("craft");
    const [selectedMetierJob, setSelectedMetierJob] = useState<string>("");
    const [eleveurOptions, setEleveurOptions] = useState({
        emeraude: { active: false, price: "" },
        dragodinde: { active: false, price: "", gen: "all" as string | number },
        muldo: { active: false, price: "", gen: "all" as string | number },
        volkorne: { active: false, price: "", gen: "all" as string | number },
        pack100: { active: false, price: "" },
        pack1000: { active: false, price: "" },
    });

    // TUTORAT
    const [tutoratBases, setTutoratBases] = useState(false);
    const [tutoratBasesPrice, setTutoratBasesPrice] = useState("");
    const [tutoratAvance, setTutoratAvance] = useState(false);
    const [tutoratAvancePrice, setTutoratAvancePrice] = useState("");
    const [tutoratStuff, setTutoratStuff] = useState(false);
    const [tutoratStuffPrice, setTutoratStuffPrice] = useState("");
    const [tutoratClasses, setTutoratClasses] = useState<string[]>([]);

    // #228 — État « sale » = le formulaire diffère de son état vierge
    const currentState = () => ({
        category, title, description, price, availability,
        contactDiscord, contactIngame, publishToDiscord, dungeonSelection, priceTiers, questSelection,
        selectedJobs, fmItem, passTrans, commandeExo, fmLinkedItem,
        ocrePack, ocrePrice, metierMode, selectedMetierJob, eleveurOptions,
        tutoratBases, tutoratBasesPrice, tutoratAvance, tutoratAvancePrice,
        tutoratStuff, tutoratStuffPrice, tutoratClasses,
    });
    const dirty = isDirty(currentState(), SERVICE_DEFAULTS);

    useEffect(() => {
        if (category === "PASSAGE_DONJON") {
            if (!dungeonSelection) {
                setTitle("");
                return;
            }
            const dungeonName = dungeonSelection.dungeon.name;
            // Titre propre : les succès et combos vivent dans les champs de l'embed, jamais dans le titre.
            setTitle(`${dungeonName} — Passage donjon`);
        } else if (category === "FORGEMAGIE") {
            if (selectedJobs.length === 0) {
                setTitle("Forgemagie");
            } else {
                setTitle(`Forgemagie - ${selectedJobs.join(" & ")}`);
            }
        } else if (category === "METIER") {
            if (selectedMetierJob === "Éleveur") {
                const raceNames: string[] = [];
                if (eleveurOptions.emeraude.active) raceNames.push("Passage Émeraude");
                if (eleveurOptions.dragodinde.active) raceNames.push("Dragodinde");
                if (eleveurOptions.muldo.active) raceNames.push("Muldo");
                if (eleveurOptions.volkorne.active) raceNames.push("Volkorne");
                if (eleveurOptions.pack100.active) raceNames.push("Pack 100 naissances");
                if (eleveurOptions.pack1000.active) raceNames.push("Pack 1000 naissances");
                setTitle(raceNames.length > 0 ? "Éleveur — " + raceNames.join(" + ") : "Élevage de Montures");
            } else {
                const modeLabel = metierMode === "craft" ? "Craft sur commande" : "Pack 1→200";
                if (!selectedMetierJob) {
                    setTitle(`Artisanat - ${modeLabel}`);
                } else {
                    setTitle(`Artisanat - ${selectedMetierJob} (${modeLabel})`);
                }
            }
        } else if (category === "QUETE") {
            if (!questSelection) {
                setTitle("");
                return;
            }
            setTitle(`Quête - ${questSelection.questName}`);
        } else if (category === "OCRE") {
            const packLabel = OCRE_PACKS.find(p => p.value === ocrePack)?.label || "Pack Boss";
            setTitle(`Quête Ocre — ${packLabel}`);
        } else if (category === "TUTORAT") {
            const classNames = tutoratClasses.map(id => DOFUS_CLASSES.find(c => c.id === id)?.name).filter(Boolean).join(" / ");
            const activeOpts = [];
            if (tutoratBases) activeOpts.push("Les bases");
            if (tutoratAvance) activeOpts.push("Avancé");
            if (tutoratStuff) activeOpts.push("Les Stuff");
            const prefix = classNames ? `Tutorat ${classNames}` : "Tutorat Classe";
            if (activeOpts.length === 0) {
                setTitle(prefix);
            } else {
                setTitle(`${prefix} - ${activeOpts.join(" & ")}`);
            }
        }
    }, [category, dungeonSelection, selectedJobs, metierMode, selectedMetierJob, questSelection, ocrePack, tutoratBases, tutoratAvance, tutoratStuff, tutoratClasses]);

    const resetForm = () => {
        setStep(1);
        setCategory("PASSAGE_DONJON");
        setTitle(""); setDescription(""); setPrice(""); setAvailability("");
        setContactDiscord(true); setContactIngame(false); setPublishToDiscord(true);
        setDungeonSelection(null); setPriceTiers([]);
        setQuestSelection(null);
        setSelectedJobs([]); setFmItem(""); setPassTrans(""); setCommandeExo(false); setFmLinkedItem(null);
        setOcrePack("boss"); setOcrePrice("");
        setMetierMode("craft"); setSelectedMetierJob("");
        setEleveurOptions({
            emeraude: { active: false, price: "" },
            dragodinde: { active: false, price: "", gen: "all" },
            muldo: { active: false, price: "", gen: "all" },
            volkorne: { active: false, price: "", gen: "all" },
            pack100: { active: false, price: "" },
            pack1000: { active: false, price: "" },
        });
        setTutoratBases(false); setTutoratBasesPrice("");
        setTutoratAvance(false); setTutoratAvancePrice("");
        setTutoratStuff(false); setTutoratStuffPrice("");
        setTutoratClasses([]);
    };

    const hydrateFromListing = async (listing: ServiceListingWithProfile) => {
        resetForm();
        setStep(2);
        setHydrating(true);
        try {
            const listingCategory = listing.category;
            setCategory(listingCategory);
            setTitle(listing.title || "");
            setDescription(listing.description || "");
            setPrice(listing.price || "");
            setAvailability(listing.availability || "");
            const contact = listing.contactMethod || "";
            setContactDiscord(contact.includes("Discord") || (!contact.includes("En jeu") && contact !== ""));
            setContactIngame(contact.includes("En jeu"));
            setPublishToDiscord(true);

            const rawTiers = Array.isArray(listing.priceTiers)
                ? (listing.priceTiers as Array<{ label?: unknown; price?: unknown }>)
                    .map((tier) => ({
                        label: typeof tier?.label === "string" ? tier.label : "",
                        price: typeof tier?.price === "string" ? tier.price : "",
                    }))
                    .filter((tier) => tier.label || tier.price)
                : [];
            const professions = Array.isArray(listing.professions)
                ? (listing.professions as string[]).filter(Boolean)
                : [];

            if (listingCategory === "PASSAGE_DONJON") {
                const selectedIdsRaw = Array.isArray(listing.selectedAchievements)
                    ? (listing.selectedAchievements as string[])
                    : [];
                const selectedNames = Array.isArray(listing.selectedAchievementNames)
                    ? (listing.selectedAchievementNames as string[])
                    : [];
                let dungeon: DungeonWithAchievements | null = null;
                if (listing.dungeonId) {
                    const res = await getDungeonForEdit(guildId, listing.dungeonId);
                    if (res.success && res.data) dungeon = res.data;
                }
                if (dungeon) {
                    let selectedIds = dungeon.achievements
                        .filter((ach) => selectedIdsRaw.includes(ach.id))
                        .map((ach) => ach.id);
                    if (selectedIds.length === 0 && selectedNames.length > 0) {
                        const wanted = new Set(selectedNames.map((name) => name.toLowerCase()));
                        selectedIds = dungeon.achievements
                            .filter((ach) => wanted.has(ach.challenge.name.toLowerCase()))
                            .map((ach) => ach.id);
                    }
                    setDungeonSelection({ dungeon, selectedAchievementIds: selectedIds });
                    const nameToId = new Map(
                        dungeon.achievements.map((ach) => [ach.challenge.name.toLowerCase(), ach.id]),
                    );
                    const converted = rawTiers.map((tier) => {
                        if (!tier.label.includes(" + ")) return tier;
                        const parts = tier.label.split(/\s+\+\s+/).map((part) => part.trim());
                        const ids = parts
                            .map((part) => nameToId.get(part.toLowerCase()))
                            .filter((id): id is string => Boolean(id));
                        return ids.length === parts.length && ids.length > 0
                            ? { label: JSON.stringify(ids), price: tier.price }
                            : tier;
                    });
                    setPriceTiers(converted);
                } else {
                    setPriceTiers(rawTiers);
                }
            } else if (listingCategory === "FORGEMAGIE") {
                setSelectedJobs(professions);
                const meta = (listing.craftMeta || {}) as {
                    fmItems?: string;
                    passTrans?: string;
                    commandeExo?: string;
                };
                setFmItem(typeof meta.fmItems === "string" ? meta.fmItems : "");
                setPassTrans(typeof meta.passTrans === "string" ? meta.passTrans : "");
                setCommandeExo(meta.commandeExo === "oui" || meta.commandeExo === "true");
                if (listing.dofusItemName && listing.dofusItemAnkamaId) {
                    setFmLinkedItem({
                        ankamaId: listing.dofusItemAnkamaId,
                        name: listing.dofusItemName,
                        level: 0,
                        type: "",
                        iconUrl: listing.dofusItemIconUrl || "/api/assets-dofus/items/23002?icon=1",
                    });
                }
            } else if (listingCategory === "METIER") {
                const job = professions[0] || "";
                const titleLower = (listing.title || "").toLowerCase();
                setSelectedMetierJob(job);
                setMetierMode(titleLower.includes("craft") ? "craft" : titleLower.includes("pack") ? "pack" : "craft");
                if (job === "Éleveur") {
                    const findTier = (kw: string) => rawTiers.find((tier) => tier.label.toLowerCase().includes(kw));
                    const parseGen = (label: string): string | number => {
                        const match = label.match(/génération\s+(\d+)/i);
                        return match ? Number(match[1]) : "all";
                    };
                    const emeraude = findTier("émeraude") || findTier("emeraude");
                    const dragodinde = findTier("dragodinde");
                    const muldo = findTier("muldo");
                    const volkorne = findTier("volkorne");
                    const pack1000 = rawTiers.find((tier) => tier.label.toLowerCase().includes("1000"));
                    const pack100 = rawTiers.find((tier) => {
                        const label = tier.label.toLowerCase();
                        return label.includes("100 montures") || label.includes("naissance 100 ");
                    });
                    setEleveurOptions({
                        emeraude: { active: Boolean(emeraude), price: emeraude?.price || "" },
                        dragodinde: { active: Boolean(dragodinde), price: dragodinde?.price || "", gen: dragodinde ? parseGen(dragodinde.label) : "all" },
                        muldo: { active: Boolean(muldo), price: muldo?.price || "", gen: muldo ? parseGen(muldo.label) : "all" },
                        volkorne: { active: Boolean(volkorne), price: volkorne?.price || "", gen: volkorne ? parseGen(volkorne.label) : "all" },
                        pack100: { active: Boolean(pack100), price: pack100?.price || "" },
                        pack1000: { active: Boolean(pack1000), price: pack1000?.price || "" },
                    });
                }
            } else if (listingCategory === "QUETE") {
                if (listing.questName) {
                    const numericId = listing.questId && /^\d+$/.test(listing.questId)
                        ? Number(listing.questId)
                        : undefined;
                    setQuestSelection({ questId: numericId, questName: listing.questName });
                }
            } else if (listingCategory === "OCRE") {
                const pack = (listing.price || "").toLowerCase();
                setOcrePack(pack.includes("archi") && pack.includes("boss") ? "boss_archi" : pack.includes("archi") ? "archi" : "boss");
                setOcrePrice(rawTiers[0]?.price || "");
            } else if (listingCategory === "TUTORAT") {
                setTutoratClasses(professions);
                const findTier = (kw: string) => rawTiers.find((tier) => tier.label.toLowerCase().includes(kw));
                const bases = findTier("base");
                const avance = findTier("avanc");
                const stuff = findTier("stuff");
                setTutoratBases(Boolean(bases));
                setTutoratBasesPrice(bases?.price || "");
                setTutoratAvance(Boolean(avance));
                setTutoratAvancePrice(avance?.price || "");
                setTutoratStuff(Boolean(stuff));
                setTutoratStuffPrice(stuff?.price || "");
            }
        } finally {
            setHydrating(false);
        }
    };

    useEffect(() => {
        if (!open) {
            hydratedRef.current = null;
            return;
        }
        if (!editing) {
            setStep(1);
            setHydrating(false);
            return;
        }
        if (hydratedRef.current === editing.id) return;
        hydratedRef.current = editing.id;
        // Garde `hydratedRef` : une seule hydratation par annonce ouverte.
        void hydrateFromListing(editing);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, editing?.id]);

    function addPriceTier() {
        if (priceTiers.length >= 6) return;
        setPriceTiers([...priceTiers, { label: "", price: "" }]);
    }
    function updatePriceTier(i: number, f: keyof PriceTier, v: string) {
        const n = [...priceTiers]; n[i] = { ...n[i], [f]: v }; setPriceTiers(n);
    }
    function removePriceTier(i: number) { setPriceTiers(priceTiers.filter((_, idx) => idx !== i)); }

    function toggleJob(name: string) {
        setSelectedJobs((prev) => prev.includes(name) ? prev.filter((j) => j !== name) : [...prev, name]);
    }

    const handleSubmit = async () => {
        if (!title.trim()) { toast.error("Le titre est requis."); return; }
        if (category === "PASSAGE_DONJON" && !dungeonSelection) {
            toast.error("Sélectionnez un donjon.");
            return;
        }
        if (category === "FORGEMAGIE" && selectedJobs.length === 0) {
            toast.error("Sélectionnez au moins un métier FM.");
            return;
        }
        if (category === "METIER" && !selectedMetierJob) {
            toast.error("Sélectionnez un métier.");
            return;
        }
        if (category === "QUETE" && !questSelection) {
            toast.error("Sélectionnez une quête.");
            return;
        }
        if (priceTiers.some((tier) => (tier.label.trim() || tier.price.trim()) && (!tier.label.trim() || !tier.price.trim()))) {
            toast.error("Chaque palier doit avoir un libellé et un tarif (ou être retiré).");
            return;
        }
        
        // Validation for Éleveur (Breeder)
        if (category === "METIER" && selectedMetierJob === "Éleveur") {
            const hasActive = Object.values(eleveurOptions).some(o => o.active);
            if (!hasActive) {
                toast.error("Veuillez activer au moins une prestation d'élevage.");
                return;
            }
            const activeOptions = Object.entries(eleveurOptions).filter(([_, o]) => o.active);
            const missingPrices = activeOptions.some(([_, o]) => !o.price.trim());
            if (missingPrices) {
                toast.error("Tarif requis pour chaque prestation d'élevage sélectionnée (Gratuit ou somme en kamas).");
                return;
            }
        }

        // Validation for Tutorat
        if (category === "TUTORAT") {
            if (!tutoratBases && !tutoratAvance && !tutoratStuff) {
                toast.error("Veuillez sélectionner au moins une option de tutorat.");
                return;
            }
            if (tutoratBases && !tutoratBasesPrice.trim()) {
                toast.error("Veuillez renseigner un tarif pour l'option 'Les bases'.");
                return;
            }
            if (tutoratAvance && !tutoratAvancePrice.trim()) {
                toast.error("Veuillez renseigner un tarif pour l'option 'Avancé'.");
                return;
            }
            if (tutoratStuff && !tutoratStuffPrice.trim()) {
                toast.error("Veuillez renseigner un tarif pour l'option 'Les Stuff'.");
                return;
            }
        }

        setLoading(true);
        try {
            const toJson = (v: unknown) => v as import("@prisma/client").Prisma.InputJsonValue;

            // Résoudre les labels combo (JSON d'IDs → noms lisibles)
            const allAchievements = dungeonSelection?.dungeon.achievements ?? [];
            const resolvedTiers = priceTiers.map(t => {
                try {
                    const ids = JSON.parse(t.label);
                    if (Array.isArray(ids) && ids.every((id: unknown) => typeof id === "string")) {
                        const names = allAchievements
                            .filter(a => ids.includes(a.id))
                            .map(a => a.challenge.name);
                        return { label: names.length > 0 ? names.join(" + ") : "Combo", price: t.price };
                    }
                } catch { /* label texte normal */ }
                return t;
            });
            const validTiers = resolvedTiers.filter((t) => t.label && t.price);

            // Paliers finaux selon la catégorie (aucun champ d'une autre catégorie n'est envoyé).
            let finalPriceTiers: PriceTier[] | null = null;
            if (category === "PASSAGE_DONJON") {
                finalPriceTiers = validTiers.length ? validTiers : null;
            } else if (category === "OCRE") {
                finalPriceTiers = ocrePrice.trim()
                    ? [{ label: OCRE_PACKS.find(p => p.value === ocrePack)?.label ?? ocrePack, price: ocrePrice.trim() }]
                    : null;
            } else if (category === "METIER" && selectedMetierJob === "Éleveur") {
                const tiers: PriceTier[] = [];
                if (eleveurOptions.emeraude.active) {
                    tiers.push({ label: "Dofus Émeraude (accouplement/naissance)", price: eleveurOptions.emeraude.price.trim() });
                }
                if (eleveurOptions.dragodinde.active) {
                    const genLabel = eleveurOptions.dragodinde.gen === "all" ? "Pack full géné 1→10" : `Génération ${eleveurOptions.dragodinde.gen}`;
                    tiers.push({ label: `Pack Dragodinde (${genLabel})`, price: eleveurOptions.dragodinde.price.trim() });
                }
                if (eleveurOptions.muldo.active) {
                    const genLabel = eleveurOptions.muldo.gen === "all" ? "Pack full géné 1→10" : `Génération ${eleveurOptions.muldo.gen}`;
                    tiers.push({ label: `Pack Muldo (${genLabel})`, price: eleveurOptions.muldo.price.trim() });
                }
                if (eleveurOptions.volkorne.active) {
                    const genLabel = eleveurOptions.volkorne.gen === "all" ? "Pack full géné 1→10" : `Génération ${eleveurOptions.volkorne.gen}`;
                    tiers.push({ label: `Pack Volkorne (${genLabel})`, price: eleveurOptions.volkorne.price.trim() });
                }
                if (eleveurOptions.pack100.active) {
                    tiers.push({ label: "Pack naissance 100 montures", price: eleveurOptions.pack100.price.trim() });
                }
                if (eleveurOptions.pack1000.active) {
                    tiers.push({ label: "Pack naissance 1000 montures", price: eleveurOptions.pack1000.price.trim() });
                }
                finalPriceTiers = tiers.length ? tiers : null;
            } else if (category === "TUTORAT") {
                const tiers: PriceTier[] = [];
                if (tutoratBases) {
                    tiers.push({ label: "Les bases", price: tutoratBasesPrice.trim() });
                }
                if (tutoratAvance) {
                    tiers.push({ label: "Avancé", price: tutoratAvancePrice.trim() });
                }
                if (tutoratStuff) {
                    tiers.push({ label: "Les Stuff", price: tutoratStuffPrice.trim() });
                }
                finalPriceTiers = tiers.length ? tiers : null;
            }

            const selectedAchievementIds = category === "PASSAGE_DONJON" && dungeonSelection?.selectedAchievementIds?.length
                ? dungeonSelection.selectedAchievementIds
                : null;
            const selectedAchievementNames = selectedAchievementIds && dungeonSelection?.dungeon.achievements.length
                ? dungeonSelection.dungeon.achievements
                    .filter(a => selectedAchievementIds.includes(a.id))
                    .map(a => a.challenge.name)
                : null;

            const payload = {
                category,
                title: title.trim(),
                description: description.trim() || null,
                price: (category === "OCRE"
                    ? OCRE_PACKS.find(p => p.value === ocrePack)?.label
                    : (category === "METIER" && selectedMetierJob === "Éleveur")
                        ? "Prestations Élevage"
                        : category === "TUTORAT"
                            ? "Prestations Tutorat"
                            : price.trim()) || null,
                availability: availability.trim() || null,
                contactMethod: [contactDiscord && "Discord", contactIngame && "En jeu"].filter(Boolean).join(" + ") || null,
                publishToDiscord,
                dungeonId: category === "PASSAGE_DONJON" ? dungeonSelection?.dungeon.id || null : null,
                dungeonName: category === "PASSAGE_DONJON" ? dungeonSelection?.dungeon.name || null : null,
                dungeonImageUrl: category === "PASSAGE_DONJON" ? dungeonSelection?.dungeon.imageUrl || null : null,
                selectedAchievements: selectedAchievementIds,
                selectedAchievementNames,
                questId: category === "QUETE" && questSelection?.questId ? String(questSelection.questId) : null,
                questName: category === "QUETE" ? questSelection?.questName || null : null,
                dofusItemAnkamaId: category === "FORGEMAGIE" ? fmLinkedItem?.ankamaId || null : null,
                dofusItemName: category === "FORGEMAGIE" ? fmLinkedItem?.name || null : null,
                dofusItemIconUrl: category === "FORGEMAGIE" ? fmLinkedItem?.iconUrl || null : null,
                priceTiers: finalPriceTiers ? toJson(finalPriceTiers) as unknown as PriceTier[] : null,
                craftMeta: category === "FORGEMAGIE"
                    ? toJson({
                        ...(fmItem.trim() ? { fmItems: fmItem.trim() } : {}),
                        ...(passTrans.trim() ? { passTrans: passTrans.trim() } : {}),
                        ...(commandeExo ? { commandeExo: "oui" } : {}),
                    }) as unknown as { fmItems?: string; passTrans?: string; commandeExo?: string }
                    : null,
                professions: category === "FORGEMAGIE"
                    ? (selectedJobs.length ? selectedJobs : null)
                    : category === "METIER" && selectedMetierJob ? [selectedMetierJob]
                    : category === "TUTORAT" && tutoratClasses.length ? tutoratClasses
                    : null,
            };

            const result = editing
                ? await updateServiceListing(guildId, editing.id, payload)
                : await createServiceListing(guildId, payload);

            if (result.success) {
                // On ne dit plus « publiée » quand Discord n'a rien reçu : le statut est mesuré.
                const status = result.data?.discordStatus;
                if (status === "published") {
                    toast.success(isEdit ? "Annonce mise à jour et publiée sur Discord !" : "Annonce publiée dans le forum !");
                } else if (status === "updated") {
                    toast.success(isEdit ? "Annonce mise à jour — la carte Discord a suivi." : "Annonce mise à jour sur Discord.");
                } else if (status === "no_channel" || status === "not_forum") {
                    toast.warning(isEdit
                        ? "Annonce mise à jour, mais aucun salon forum n'est configuré pour la carte Discord."
                        : "Annonce enregistrée, mais aucun salon forum n'est configuré : demande à un administrateur de ta guilde de le choisir dans les réglages du module Services.");
                } else if (status === "refused") {
                    toast.warning(isEdit
                        ? "Annonce mise à jour, mais Discord a refusé la mise à jour de la carte."
                        : "Annonce enregistrée, mais Discord a refusé la publication. Préviens un administrateur (permissions du bot).");
                } else {
                    toast.success(isEdit ? "Annonce mise à jour." : "Annonce enregistrée.");
                }
                resetForm(); onOpenChange(false); router.refresh();
            } else {
                toast.error(result.error || (isEdit ? "Erreur lors de la mise à jour." : "Erreur lors de la publication."));
            }
        } catch {
            toast.error("Erreur inattendue.");
        } finally {
            setLoading(false);
        }
    };

    const cat = VISIBLE_CATEGORIES.find(c => c.key === category);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className={`da-modal da-modal-grid da-portal max-h-[calc(100dvh-2rem)] w-[min(95vw,40rem)] max-w-xl gap-0 overflow-hidden p-0 ${hydrating || step === 1 ? "grid-rows-[auto_minmax(0,1fr)]" : "grid-rows-[auto_minmax(0,1fr)_auto]"}`}
            >
                {hydrating ? (
                    <>
                        <div className="da-modal-head pr-10">
                            <DialogTitle className="da-modal-title">Chargement de l&apos;annonce</DialogTitle>
                            <DialogDescription className="da-modal-sub mt-1">
                                Préparation du formulaire complet…
                            </DialogDescription>
                        </div>
                        <div className="da-modal-body flex items-center justify-center py-12">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                    </>
                ) : step === 1 ? (
                    <>
                        <div className="da-modal-head pr-10">
                            <DialogTitle className="da-modal-title">
                                {isEdit ? "Changer de catégorie" : "Publier un service"}
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-1">
                                {isEdit
                                    ? "Choisis une catégorie pour repartir sur son configurateur complet."
                                    : "Sélectionnez la catégorie de service que vous souhaitez proposer à la guilde pour ouvrir son configurateur dédié."}
                            </DialogDescription>
                        </div>

                        <div className="da-modal-body py-0">
                            <div className="divide-y divide-border">
                                {VISIBLE_CATEGORIES.map((c) => {
                                    const descs: Record<ServiceCategory, string> = {
                                        PASSAGE_DONJON: "Proposez des passages de boss avec gestion automatique des succès et tarifs flexibles.",
                                        FORGEMAGIE: "Proposez vos améliorations d'équipements, commandes d'exo ou over-max.",
                                        METIER: "Offrez vos services de fabrication d'objets ou de livraison de packs niveau 1 à 200.",
                                        QUETE: "Aidez d'autres membres de la guilde à valider leurs quêtes Dofus principales.",
                                        OCRE: "Proposez des packs spécifiques d'archimonstres ou d'étapes de l'Éternelle Moisson.",
                                        AUTRE: "Proposez d'autres services libres.",
                                        TUTORAT: "Partagez votre maîtrise d'une classe en accompagnant d'autres joueurs.",
                                    };
                                    const descText = descs[c.key];

                                    return (
                                        <button
                                            key={c.key}
                                            type="button"
                                            onClick={() => {
                                                setCategory(c.key);
                                                setStep(2);
                                            }}
                                            className="group flex w-full items-center gap-4 py-3.5 text-left transition-colors hover:bg-surface/40"
                                        >
                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                                                <Image
                                                    src={serviceCategoryIconPath(c.key)}
                                                    alt=""
                                                    width={36}
                                                    height={36}
                                                    className="h-9 w-9 object-contain"
                                                    aria-hidden="true"
                                                />
                                            </span>
                                            <span className="flex-1 min-w-0 space-y-1">
                                                <span className="flex items-center justify-between gap-3">
                                                    <span className="truncate text-sm font-bold text-foreground">{c.label}</span>
                                                    <span className="hidden shrink-0 text-caption font-bold text-muted-foreground sm:inline">
                                                        Configurer →
                                                    </span>
                                                </span>
                                                <span className="block text-xs leading-normal text-muted-foreground">{descText}</span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </>
                ) : (
                    <>
                        <div className="da-modal-head pr-10">
                            {/* Return Button */}
                            <button
                                type="button"
                                onClick={() => setStep(1)}
                                className="mb-3 flex items-center gap-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-foreground"
                            >
                                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Changer de service
                            </button>

                            <DialogTitle className="da-modal-title flex items-center gap-2.5">
                                <Image
                                    src={serviceCategoryIconPath(category)}
                                    alt=""
                                    width={28}
                                    height={28}
                                    className="h-7 w-7 shrink-0 object-contain"
                                    aria-hidden="true"
                                />
                                {isEdit ? "Modifier l'annonce" : "Configurer votre annonce"}
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-1">
                                {cat?.label} — {isEdit
                                    ? "toutes les options sont modifiables ; la carte Discord suit à l'enregistrement."
                                    : "remplissez les informations de votre annonce puis publiez-la."}
                            </DialogDescription>
                        </div>

                        <div className="da-modal-body space-y-4">
                            {/* PASSAGE_DONJON */}
                            {category === "PASSAGE_DONJON" && (
                                <div className="space-y-3">
                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Sélectionner le Donjon *</Label>
                                        <DungeonPicker guildId={guildId} onSelect={setDungeonSelection} value={dungeonSelection} />
                                    </div>

                                    {/* Dungeon Thumbnail / Miniature */}
                                    {dungeonSelection?.dungeon.imageUrl && (
                                        <div className="flex items-center gap-3 py-1">
                                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg">
                                                <Image
                                                    src={dungeonSelection.dungeon.imageUrl}
                                                    alt={dungeonSelection.dungeon.name}
                                                    fill
                                                    className="object-contain"
                                                />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <span className="block text-caption text-info font-bold leading-none mb-1">Donjon sélectionné</span>
                                                <span className="block text-sm font-bold text-foreground leading-tight truncate">{dungeonSelection.dungeon.name}</span>
                                            </div>
                                        </div>
                                    )}

                                    {/* Tarifs par succès */}
                                    {(() => {
                                        const selAchs = dungeonSelection?.dungeon.achievements
                                            .filter(a => dungeonSelection.selectedAchievementIds.includes(a.id)) || [];
                                        const hasAchs = selAchs.length > 0;

                                        const soloLabels: string[] = hasAchs
                                            ? ["Simple (sans succès)", ...selAchs.map(a => a.challenge.name)]
                                            : [];
                                        const comboTiers = priceTiers.filter(t => {
                                            if (soloLabels.includes(t.label)) return false;
                                            try { const p = JSON.parse(t.label); return Array.isArray(p); }
                                            catch { return false; }
                                        });

                                        type ComboMeta = { ids: string[]; price: string };
                                        const comboMetas: ComboMeta[] = comboTiers.map((t) => {
                                            try { return { ids: JSON.parse(t.label), price: t.price }; }
                                            catch { return { ids: [], price: t.price }; }
                                        });

                                        const addComboTier = () => {
                                            if (priceTiers.length >= 8) return;
                                            const defaultIds = selAchs.slice(0, 2).map(a => a.id);
                                            setPriceTiers(prev => [...prev, { label: JSON.stringify(defaultIds), price: "" }]);
                                        };

                                        return (
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <Label className="text-muted-foreground text-xs font-bold">Tarifs par succès</Label>
                                                    <div className="flex items-center gap-2">
                                                        {hasAchs && selAchs.length >= 2 && (
                                                            <button
                                                                type="button"
                                                                onClick={addComboTier}
                                                                className="flex items-center gap-1 text-xs text-info transition-colors hover:text-info/80"
                                                            >
                                                                <Plus className="h-3 w-3" /> Combo
                                                            </button>
                                                        )}
                                                        {!hasAchs && priceTiers.length < 6 && (
                                                            <button type="button" onClick={addPriceTier} className="flex items-center gap-1 text-xs text-info hover:text-info transition-colors">
                                                                <Plus className="h-3 w-3" /> Ajouter
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                {hasAchs ? (
                                                    <div className="space-y-2">
                                                        <p className="text-caption text-info font-bold">Prix par configuration :</p>
                                                        {soloLabels.map((lbl, i) => {
                                                            const existing = priceTiers.find(t => t.label === lbl);
                                                            return (
                                                                <div key={lbl} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:items-center">
                                                                    <span className={`min-w-0 truncate text-xs font-bold ${i === 0 ? "text-muted-foreground" : "text-info"}`}>
                                                                        {lbl}
                                                                    </span>
                                                                    <Input
                                                                        value={existing?.price ?? ""}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            setPriceTiers(prev => {
                                                                                const filtered = prev.filter(t => t.label !== lbl);
                                                                                return val ? [...filtered, { label: lbl, price: val }] : filtered;
                                                                            });
                                                                        }}
                                                                        placeholder="Ex: 200k"
                                                                        className="bg-surface border-border h-8 text-sm flex-1"
                                                                        maxLength={50}
                                                                    />
                                                                </div>
                                                            );
                                                        })}

                                                        {comboTiers.length > 0 && (
                                                            <div className="mt-2 space-y-3 border-t border-border pt-2">
                                                                <p className="text-caption font-bold text-info">Combos multi-succès</p>
                                                                {comboMetas.map((meta, ci) => {
                                                                    const comboTier = comboTiers[ci];
                                                                    const tierIdx = priceTiers.indexOf(comboTier);
                                                                    const selectedAchNames = selAchs
                                                                        .filter(a => meta.ids.includes(a.id))
                                                                        .map(a => a.challenge.name);

                                                                    const toggleAchInCombo = (achId: string) => {
                                                                        const newIds = meta.ids.includes(achId)
                                                                            ? meta.ids.filter(id => id !== achId)
                                                                            : [...meta.ids, achId];
                                                                        updatePriceTier(tierIdx, "label", JSON.stringify(newIds));
                                                                    };

                                                                    return (
                                                                        <div key={tierIdx} className="space-y-2 py-1">
                                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                                <span className="mr-1 text-caption font-bold text-info">Succès :</span>
                                                                                {selAchs.map((ach) => {
                                                                                    const isOn = meta.ids.includes(ach.id);
                                                                                    const iconUrl = `/game-data/achievements/${ach.challenge.slug || ach.challenge.name.toLowerCase().replace(/\s+/g, "-")}.png`;
                                                                                    return (
                                                                                        <button
                                                                                            key={ach.id}
                                                                                            type="button"
                                                                                            title={ach.challenge.name}
                                                                                            onClick={() => toggleAchInCombo(ach.id)}
                                                                                            className={`relative h-9 w-9 overflow-hidden rounded-lg border-2 transition-colors ${isOn
                                                                                                ? "border-info"
                                                                                                : "border-border opacity-40 hover:border-border-strong hover:opacity-70"
                                                                                                }`}
                                                                                        >
                                                                                            <img
                                                                                                src={iconUrl}
                                                                                                alt={ach.challenge.name}
                                                                                                className="w-full h-full object-contain p-0.5"
                                                                                                onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                                                                                            />
                                                                                            {isOn && (
                                                                                                <span className="absolute bottom-0 right-0 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-info">
                                                                                                    <span className="text-caption text-foreground font-bold">OK</span>
                                                                                                </span>
                                                                                            )}
                                                                                        </button>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                                                                <span className="min-w-0 flex-1 truncate text-xs font-bold text-foreground">
                                                                                    {selectedAchNames.length > 0 ? selectedAchNames.join(" + ") : <span className="text-muted-foreground italic">Aucun succès sélectionné</span>}
                                                                                </span>
                                                                                <Input
                                                                                    value={comboTier.price}
                                                                                    onChange={(e) => updatePriceTier(tierIdx, "price", e.target.value)}
                                                                                    placeholder="Ex: 350k"
                                                                                    className="bg-surface border-border w-full sm:w-24 text-sm h-7"
                                                                                    maxLength={50}
                                                                                />
                                                                                <button type="button" onClick={() => removePriceTier(tierIdx)} className="text-muted-foreground hover:text-danger transition-colors shrink-0">
                                                                                    <X className="h-4 w-4" />
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <div className="space-y-1.5">
                                                        {priceTiers.length === 0 ? (
                                                            <div className="space-y-1.5">
                                                                <Input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Ex: 100k / passage" className="bg-surface border-border" maxLength={100} />
                                                                <p className="text-xs text-muted-foreground">Sélectionnez des succès pour générer les paliers automatiques, ou &quot;Ajouter&quot; pour des paliers libres.</p>
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-2">
                                                                {priceTiers.map((tier, i) => (
                                                                    <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                                                        <Input value={tier.label} onChange={(e) => updatePriceTier(i, "label", e.target.value)} placeholder="Ex: Full succès" className="bg-surface border-border flex-1 min-w-0 text-sm h-8" maxLength={100} />
                                                                        <Input value={tier.price} onChange={(e) => updatePriceTier(i, "price", e.target.value)} placeholder="Ex: 200k" className="bg-surface border-border w-full sm:w-28 text-sm h-8" maxLength={100} />
                                                                        <button type="button" onClick={() => removePriceTier(i)} className="text-muted-foreground hover:text-danger transition-colors"><X className="h-4 w-4" /></button>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}

                            {/* FORGEMAGIE */}
                            {category === "FORGEMAGIE" && (
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Métiers FM *</Label>
                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                            {FM_JOBS.map((job) => (
                                                <button
                                                    key={job.id}
                                                    type="button"
                                                    onClick={() => toggleJob(job.name)}
                                                    title={job.name}
                                                    className={`flex flex-col items-center gap-1.5 p-2.5 rounded-lg border transition-all text-caption font-bold ${selectedJobs.includes(job.name)
                                                        ? "border-info bg-info/15 text-info"
                                                        : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground"
                                                        }`}
                                                >
                                                    <div className="relative h-9 w-9">
                                                        <Image
                                                            src={job.iconUrl}
                                                            alt={job.name}
                                                            fill
                                                            className="object-contain"
                                                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                                        />
                                                    </div>
                                                    <span className="leading-tight text-center">{job.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {selectedJobs.length > 0 && (
                                        <div className="space-y-2">
                                            {selectedJobs.map((job) => (
                                                <GuildArtisansInline
                                                    key={job}
                                                    guildId={guildId}
                                                    metierName={job}
                                                    title={`Artisans ${job} en guilde`}
                                                />
                                            ))}
                                        </div>
                                    )}

                                    {/* Commande Exo — OUI/NON */}
                                    <div className="flex items-center justify-between gap-3 py-1">
                                        <div>
                                            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                                Prendre commandes Exo / Over
                                            </p>
                                            <p className="text-caption text-muted-foreground">Acceptez-vous les commandes exo ou over-stats ?</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setCommandeExo(v => !v)}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ${commandeExo ? "bg-info" : "bg-muted"}`}
                                        >
                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-background transition-transform duration-200 ${commandeExo ? "translate-x-6" : "translate-x-1"}`} />
                                        </button>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Tarif indicatif <span className="text-muted-foreground font-normal">(optionnel)</span></Label>
                                        <div className="relative">
                                            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center">
                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-4 h-4 object-contain" />
                                            </div>
                                            <Input
                                                value={price}
                                                onChange={(e) => setPrice(e.target.value)}
                                                placeholder="Ex: 500k / exo, gratuit pour xp, etc."
                                                className="bg-surface border-border pl-9 font-semibold text-sm h-10"
                                                maxLength={100}
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* METIER */}
                            {category === "METIER" && (
                                <div className="space-y-4">
                                    {selectedMetierJob !== "Éleveur" && (
                                        <div className="flex gap-2 p-1 rounded-lg bg-surface border border-border">
                                            {(["craft", "pack"] as const).map((mode) => (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    onClick={() => {
                                                        setMetierMode(mode);
                                                        setPrice("");
                                                    }}
                                                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all duration-200 ${metierMode === mode
                                                        ? "bg-info/25 border border-info/40 text-info"
                                                        : "text-muted-foreground hover:text-foreground"
                                                        }`}
                                                >
                                                    {mode === "craft" ? "Craft sur commande" : "Pack montée 1 → 200"}
                                                </button>
                                            ))}
                                        </div>
                                    )}

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Sélectionner le métier *</Label>
                                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                                            {DOFUS_JOBS.map((job) => (
                                                <button
                                                    key={job.id}
                                                    type="button"
                                                    onClick={() => setSelectedMetierJob(job.name === selectedMetierJob ? "" : job.name)}
                                                    title={job.name}
                                                    className={`flex flex-col items-center gap-1.5 p-2 rounded-lg border transition-all text-caption font-bold ${selectedMetierJob === job.name
                                                        ? "border-info bg-info/15 text-info"
                                                        : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground"
                                                        }`}
                                                >
                                                    <div className="relative h-8 w-8">
                                                        <Image
                                                            src={job.iconUrl}
                                                            alt={job.name}
                                                            fill
                                                            className="object-contain"
                                                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                                        />
                                                    </div>
                                                    <span className="leading-tight text-center">{job.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {selectedMetierJob && (
                                        <GuildArtisansInline
                                            guildId={guildId}
                                            metierName={selectedMetierJob}
                                        />
                                    )}

                                    {selectedMetierJob === "Éleveur" ? (
                                        <div className="space-y-3 border-t border-border pt-4">
                                            <Label className="text-muted-foreground text-xs font-bold block mb-1">Prestations de l'Éleveur</Label>

                                            {/* Passage Dofus Émeraude */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.emeraude.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-info/10 rounded-lg flex items-center justify-center border border-info/20">
                                                        <Image src="/api/assets-dofus/items/23002?icon=1" alt="Dofus Émeraude" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Passage Dofus Émeraude</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Accouplement / Naissance</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            emeraude: { ...prev.emeraude, active: !prev.emeraude.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.emeraude.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                    >
                                                        {eleveurOptions.emeraude.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.emeraude.active && (
                                                    <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                        <div className="relative flex-1">
                                                            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                            </div>
                                                            <Input
                                                                value={eleveurOptions.emeraude.price}
                                                                onChange={(e) => setEleveurOptions(prev => ({
                                                                    ...prev,
                                                                    emeraude: { ...prev.emeraude, price: e.target.value }
                                                                }))}
                                                                placeholder="Ex: 500k ou Gratuit"
                                                                className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Pack Dragodinde */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.dragodinde.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-elevated/40 rounded-lg flex items-center justify-center border border-border">
                                                        <Image src="/api/assets-dofus/items/97016?icon=1" alt="Dragodinde" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Pack Dragodinde</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Générations de 1 à 10</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            dragodinde: { ...prev.dragodinde, active: !prev.dragodinde.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.dragodinde.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                    >
                                                        {eleveurOptions.dragodinde.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.dragodinde.active && (
                                                    <div className="mt-3 pl-12 flex flex-col gap-2 duration-200">
                                                        <div className="flex flex-col gap-2 sm:flex-row">
                                                            <div className="flex min-w-0 items-center gap-2 sm:w-1/2">
                                                                <span className="text-caption text-muted-foreground font-bold shrink-0">Choix :</span>
                                                                <Select
                                                                    value={String(eleveurOptions.dragodinde.gen)}
                                                                    onValueChange={(value) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        dragodinde: { ...prev.dragodinde, gen: value === "all" ? "all" : parseInt(value) }
                                                                    }))}
                                                                >
                                                                    <SelectTrigger className="bg-muted/40 border-border text-xs h-8 px-2 flex-1 text-foreground font-bold">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                                                        <SelectItem value="all">Pack Complet 1→10</SelectItem>
                                                                        {Array.from({ length: 10 }).map((_, i) => (
                                                                            <SelectItem key={i + 1} value={String(i + 1)}>Génération {i + 1}</SelectItem>
                                                                        ))}
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                            <div className="relative flex-1">
                                                                <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                    <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                                </div>
                                                                <Input
                                                                    value={eleveurOptions.dragodinde.price}
                                                                    onChange={(e) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        dragodinde: { ...prev.dragodinde, price: e.target.value }
                                                                    }))}
                                                                    placeholder="Tarif (kamas)"
                                                                    className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Pack Muldo */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.muldo.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-elevated/40 rounded-lg flex items-center justify-center border border-border">
                                                        <Image src="/api/assets-dofus/items/97299?icon=1" alt="Muldo" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Pack Muldo</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Générations de 1 à 10</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            muldo: { ...prev.muldo, active: !prev.muldo.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.muldo.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                     >
                                                        {eleveurOptions.muldo.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.muldo.active && (
                                                    <div className="mt-3 pl-12 flex flex-col gap-2 duration-200">
                                                        <div className="flex flex-col gap-2 sm:flex-row">
                                                            <div className="flex min-w-0 items-center gap-2 sm:w-1/2">
                                                                <span className="text-caption text-muted-foreground font-bold shrink-0">Choix :</span>
                                                                <Select
                                                                    value={String(eleveurOptions.muldo.gen)}
                                                                    onValueChange={(value) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        muldo: { ...prev.muldo, gen: value === "all" ? "all" : parseInt(value) }
                                                                    }))}
                                                                >
                                                                    <SelectTrigger className="bg-muted/40 border-border text-xs h-8 px-2 flex-1 text-foreground font-bold">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                                                        <SelectItem value="all">Pack Complet 1→10</SelectItem>
                                                                        {Array.from({ length: 10 }).map((_, i) => (
                                                                            <SelectItem key={i + 1} value={String(i + 1)}>Génération {i + 1}</SelectItem>
                                                                        ))}
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                            <div className="relative flex-1">
                                                                <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                    <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                                </div>
                                                                <Input
                                                                    value={eleveurOptions.muldo.price}
                                                                    onChange={(e) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        muldo: { ...prev.muldo, price: e.target.value }
                                                                    }))}
                                                                    placeholder="Tarif (kamas)"
                                                                    className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Pack Volkorne */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.volkorne.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-elevated/40 rounded-lg flex items-center justify-center border border-border">
                                                        <Image src="/api/assets-dofus/items/97261?icon=1" alt="Volkorne" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Pack Volkorne</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Générations de 1 à 10</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            volkorne: { ...prev.volkorne, active: !prev.volkorne.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.volkorne.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                     >
                                                        {eleveurOptions.volkorne.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.volkorne.active && (
                                                    <div className="mt-3 pl-12 flex flex-col gap-2 duration-200">
                                                        <div className="flex flex-col gap-2 sm:flex-row">
                                                            <div className="flex min-w-0 items-center gap-2 sm:w-1/2">
                                                                <span className="text-caption text-muted-foreground font-bold shrink-0">Choix :</span>
                                                                <Select
                                                                    value={String(eleveurOptions.volkorne.gen)}
                                                                    onValueChange={(value) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        volkorne: { ...prev.volkorne, gen: value === "all" ? "all" : parseInt(value) }
                                                                    }))}
                                                                >
                                                                    <SelectTrigger className="bg-muted/40 border-border text-xs h-8 px-2 flex-1 text-foreground font-bold">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                                                        <SelectItem value="all">Pack Complet 1→10</SelectItem>
                                                                        {Array.from({ length: 10 }).map((_, i) => (
                                                                            <SelectItem key={i + 1} value={String(i + 1)}>Génération {i + 1}</SelectItem>
                                                                        ))}
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                            <div className="relative flex-1">
                                                                <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                    <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                                </div>
                                                                <Input
                                                                    value={eleveurOptions.volkorne.price}
                                                                    onChange={(e) => setEleveurOptions(prev => ({
                                                                        ...prev,
                                                                        volkorne: { ...prev.volkorne, price: e.target.value }
                                                                    }))}
                                                                    placeholder="Tarif (kamas)"
                                                                    className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Pack naissance 100 montures */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.pack100.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-elevated/40 rounded-lg flex items-center justify-center border border-border">
                                                        <Image src="/api/assets-dofus/items/93104?icon=1" alt="100 montures" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Pack naissance 100 montures</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Kit d'accouplements prêt à naître</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            pack100: { ...prev.pack100, active: !prev.pack100.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.pack100.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                    >
                                                        {eleveurOptions.pack100.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.pack100.active && (
                                                    <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                        <div className="relative flex-1">
                                                            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                            </div>
                                                            <Input
                                                                value={eleveurOptions.pack100.price}
                                                                onChange={(e) => setEleveurOptions(prev => ({
                                                                    ...prev,
                                                                    pack100: { ...prev.pack100, price: e.target.value }
                                                                }))}
                                                                placeholder="Ex: 2M ou 2 000 000"
                                                                className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Pack naissance 1000 montures */}
                                            <div className={`p-3 rounded-lg border transition-all duration-300 ${eleveurOptions.pack1000.active ? "border-info/30 bg-info/5 " : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                                <div className="flex items-center gap-3">
                                                    <div className="relative w-9 h-9 shrink-0 bg-elevated/40 rounded-lg flex items-center justify-center border border-border">
                                                        <Image src="/api/assets-dofus/items/93293?icon=1" alt="1000 montures" fill className="object-contain p-1" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-xs font-bold text-foreground leading-tight">Pack naissance 1000 montures</p>
                                                        <p className="text-caption text-muted-foreground font-medium">Élevage industriel prêt à naître</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEleveurOptions(prev => ({
                                                            ...prev,
                                                            pack1000: { ...prev.pack1000, active: !prev.pack1000.active }
                                                        }))}
                                                        className={`px-3 py-1.5 rounded-lg text-caption font-bold transition-all duration-200 ${eleveurOptions.pack1000.active ? "bg-info text-info-foreground font-bold hover:bg-info" : "bg-surface text-muted-foreground hover:text-info-foreground"}`}
                                                    >
                                                        {eleveurOptions.pack1000.active ? "Activé" : "Proposer"}
                                                    </button>
                                                </div>
                                                {eleveurOptions.pack1000.active && (
                                                    <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                        <div className="relative flex-1">
                                                            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                            </div>
                                                            <Input
                                                                value={eleveurOptions.pack1000.price}
                                                                onChange={(e) => setEleveurOptions(prev => ({
                                                                    ...prev,
                                                                    pack1000: { ...prev.pack1000, price: e.target.value }
                                                                }))}
                                                                placeholder="Ex: 15M ou 15 000 000"
                                                                className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            <Label className="text-muted-foreground text-xs font-bold">
                                                {metierMode === "craft" ? "Tarif du Craft / Recette" : "Tarif du Pack Complet 1 → 200"}
                                            </Label>
                                            <div className="relative">
                                                <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center">
                                                    <img src="/assets/icons/kama.png" alt="kamas" className="w-4 h-4 object-contain" />
                                                </div>
                                                <Input
                                                    value={price}
                                                    onChange={(e) => setPrice(e.target.value)}
                                                    placeholder={metierMode === "craft" ? "Ex: 10k par craft, ou gratuit" : "Ex: 10M ou 10 000 000"}
                                                    className="bg-surface border-border pl-9 font-semibold text-sm h-10"
                                                    maxLength={50}
                                                />
                                            </div>
                                            <p className="text-caption text-muted-foreground italic">
                                                {metierMode === "craft"
                                                    ? "Indiquez votre prix par craft ou coop."
                                                    : "Prix global pour fournir l'intégralité des ressources du niveau 1 à 200."}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* QUETE */}
                            {category === "QUETE" && (
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Sélectionner la quête *</Label>
                                        <QuestPicker onSelect={setQuestSelection} value={questSelection} showSubCategory />
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Tarif <span className="text-muted-foreground font-normal">(optionnel)</span></Label>
                                        <div className="relative">
                                            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center">
                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-4 h-4 object-contain" />
                                            </div>
                                            <Input
                                                value={price}
                                                onChange={(e) => setPrice(e.target.value)}
                                                placeholder="Ex: 500k ou Gratuit"
                                                className="bg-surface border-border pl-9 font-semibold text-sm h-10"
                                                maxLength={50}
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Remarque / Détails</Label>
                                        <Input
                                            value={description}
                                            onChange={(e) => setDescription(e.target.value)}
                                            placeholder="Ex: Dispo pour combats, étapes spécifiques, etc."
                                            className="bg-surface border-border text-sm h-10"
                                            maxLength={300}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* OCRE */}
                            {category === "OCRE" && (
                                <div className="space-y-4">
                                    {/* En-tête Dofus Ocre */}
                                    <div className="flex items-center gap-3 py-1">
                                        <Image
                                            src={serviceCategoryIconPath("OCRE")}
                                            alt="Dofus Ocre"
                                            width={56}
                                            height={56}
                                            className="shrink-0 object-contain"
                                        />
                                        <div className="min-w-0 space-y-0.5">
                                            <span className="block text-caption text-info font-bold leading-none">L'Éternelle Moisson</span>
                                            <h4 className="text-sm font-bold text-foreground leading-tight">Dofus Ocre</h4>
                                            <p className="text-caption text-muted-foreground leading-normal">Configurez vos packs ou services liés à la quête Ocre.</p>
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Pack proposé *</Label>
                                        <div className="flex flex-col gap-2 sm:flex-row">
                                            {OCRE_PACKS.map((p) => {
                                                const packIcons = serviceOcrePackIconPaths(p.label);
                                                return (
                                                    <button
                                                        key={p.value}
                                                        type="button"
                                                        onClick={() => setOcrePack(p.value)}
                                                        aria-pressed={ocrePack === p.value}
                                                        className={`flex flex-1 items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-bold border transition-all duration-200 ${ocrePack === p.value
                                                            ? "border-info bg-info/15 text-info"
                                                            : "border-border bg-surface text-muted-foreground hover:border-border-strong"
                                                            }`}
                                                    >
                                                        {packIcons.length > 0 && (
                                                            <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                                                                {packIcons.map((iconPath, index) => (
                                                                    <Image
                                                                        key={`${iconPath}-${index}`}
                                                                        src={iconPath}
                                                                        alt=""
                                                                        width={20}
                                                                        height={20}
                                                                        className="h-5 w-5 object-contain"
                                                                    />
                                                                ))}
                                                            </span>
                                                        )}
                                                        {p.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">Tarif <span className="text-muted-foreground font-normal">(kamas — optionnel)</span></Label>
                                        <div className="relative">
                                            <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center">
                                                <img src="/assets/icons/kama.png" alt="kamas" className="w-4 h-4 object-contain" />
                                            </div>
                                            <Input
                                                value={ocrePrice}
                                                onChange={(e) => setOcrePrice(e.target.value)}
                                                placeholder="Ex: 50M ou 50 000 000"
                                                className="bg-surface border-border pl-9 font-semibold text-sm h-10"
                                                maxLength={50}
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* TUTORAT */}
                            {category === "TUTORAT" && (
                                <div className="space-y-4">
                                    {/* En-tête Tutorat */}
                                    <div className="flex items-center gap-3 py-1">
                                        <Image
                                            src={serviceCategoryIconPath("TUTORAT")}
                                            alt=""
                                            width={36}
                                            height={36}
                                            className="h-9 w-9 shrink-0 object-contain"
                                            aria-hidden="true"
                                        />
                                        <div className="min-w-0 space-y-0.5">
                                            <span className="block text-caption font-bold leading-none text-info">Académie SigilOS</span>
                                            <h4 className="text-sm font-bold text-foreground leading-tight">Tutorat de Classe</h4>
                                            <p className="text-caption text-muted-foreground leading-normal">Partagez votre expertise ou proposez d'accompagner des membres sur leur classe.</p>
                                        </div>
                                    </div>

                                    {/* Class Picker */}
                                    <div className="space-y-2">
                                        <Label className="text-muted-foreground text-xs font-bold">
                                            Classes proposées <span className="text-muted-foreground font-normal">(optionnel)</span>
                                        </Label>
                                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                                            {[...DOFUS_CLASSES].sort((a, b) => a.name.localeCompare(b.name)).map((cls) => {
                                                const isSelected = tutoratClasses.includes(cls.id);
                                                return (
                                                    <button
                                                        key={cls.id}
                                                        type="button"
                                                        title={cls.name}
                                                        onClick={() => setTutoratClasses(prev =>
                                                            prev.includes(cls.id)
                                                                ? prev.filter(id => id !== cls.id)
                                                                : [...prev, cls.id]
                                                        )}
                                                        className={`flex flex-col items-center gap-1.5 rounded-lg border-2 p-2 transition-colors group ${
                                                            isSelected
                                                                ? "border-info/70 bg-info/15"
                                                                : "border-border bg-surface hover:border-border-strong"
                                                        }`}
                                                    >
                                                        <div className="relative w-9 h-9 transition-transform duration-200 ">
                                                            <img
                                                                src={cls.icon}
                                                                alt={cls.name}
                                                                className="w-full h-full object-contain"
                                                            />
                                                        </div>
                                                        <span className={`text-caption font-bold leading-none text-center truncate w-full ${
                                                            isSelected ? "text-info" : "text-muted-foreground group-hover:text-foreground"
                                                        }`}>{cls.name}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {tutoratClasses.length > 0 && (
                                            <p className="text-caption font-bold text-info">
                                                {tutoratClasses.length} classe{tutoratClasses.length > 1 ? "s" : ""} sélectionnée{tutoratClasses.length > 1 ? "s" : ""}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-3 border-t border-border pt-4">
                                        <Label className="text-muted-foreground text-xs font-bold block mb-1">Prestations de Tutorat</Label>

                                        {/* Les bases */}
                                        <div className={`rounded-lg border p-3 transition-colors ${tutoratBases ? "border-info/30 bg-info/5" : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                                                    <span className="text-xs font-bold">1</span>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-xs font-bold text-foreground leading-tight">Les bases</p>
                                                    <p className="text-caption text-muted-foreground font-medium">Sorts, caractéristiques, mécaniques élémentaires</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setTutoratBases(!tutoratBases)}
                                                    className={`rounded-lg px-3 py-1.5 text-caption font-bold transition-colors ${tutoratBases ? "bg-info text-info-foreground hover:bg-info/90" : "bg-surface text-muted-foreground hover:text-foreground"}`}
                                                >
                                                    {tutoratBases ? "Activé" : "Proposer"}
                                                </button>
                                            </div>
                                            {tutoratBases && (
                                                <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                    <div className="relative flex-1">
                                                        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                            <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                        </div>
                                                        <Input
                                                            value={tutoratBasesPrice}
                                                            onChange={(e) => setTutoratBasesPrice(e.target.value)}
                                                            placeholder="Ex: 100k ou Gratuit"
                                                            className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Avancé */}
                                        <div className={`rounded-lg border p-3 transition-colors ${tutoratAvance ? "border-info/30 bg-info/5" : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                                                    <span className="text-xs font-bold">2</span>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-xs font-bold text-foreground leading-tight">Avancé</p>
                                                    <p className="text-caption text-muted-foreground font-medium">Combos complexes, modes de jeu, optimisation combat</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setTutoratAvance(!tutoratAvance)}
                                                    className={`rounded-lg px-3 py-1.5 text-caption font-bold transition-colors ${tutoratAvance ? "bg-info text-info-foreground hover:bg-info/90" : "bg-surface text-muted-foreground hover:text-foreground"}`}
                                                >
                                                    {tutoratAvance ? "Activé" : "Proposer"}
                                                </button>
                                            </div>
                                            {tutoratAvance && (
                                                <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                    <div className="relative flex-1">
                                                        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                            <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                        </div>
                                                        <Input
                                                            value={tutoratAvancePrice}
                                                            onChange={(e) => setTutoratAvancePrice(e.target.value)}
                                                            placeholder="Ex: 200k ou Gratuit"
                                                            className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Les Stuff */}
                                        <div className={`rounded-lg border p-3 transition-colors ${tutoratStuff ? "border-info/30 bg-info/5" : "border-border bg-surface opacity-75 hover:opacity-100"}`}>
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-info/20 bg-info/10 text-info">
                                                    <span className="text-xs font-bold">3</span>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-xs font-bold text-foreground leading-tight">Les Stuff</p>
                                                    <p className="text-caption text-muted-foreground font-medium">Théorie et proposition de builds d'équipements adaptés</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setTutoratStuff(!tutoratStuff)}
                                                    className={`rounded-lg px-3 py-1.5 text-caption font-bold transition-colors ${tutoratStuff ? "bg-info text-info-foreground hover:bg-info/90" : "bg-surface text-muted-foreground hover:text-foreground"}`}
                                                >
                                                    {tutoratStuff ? "Activé" : "Proposer"}
                                                </button>
                                            </div>
                                            {tutoratStuff && (
                                                <div className="mt-3 pl-12 flex items-center gap-2 duration-200">
                                                    <div className="relative flex-1">
                                                        <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                                            <img src="/assets/icons/kama.png" alt="kamas" className="w-3.5 h-3.5 object-contain" />
                                                        </div>
                                                        <Input
                                                            value={tutoratStuffPrice}
                                                            onChange={(e) => setTutoratStuffPrice(e.target.value)}
                                                            placeholder="Ex: Gratuit ou 150k"
                                                            className="bg-muted/40 border-border pl-8 text-xs h-8 font-semibold rounded-lg text-foreground"
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Description for non-Quete categories */}
                            {category !== "QUETE" && (
                                <div className="space-y-2">
                                    <Label className="text-muted-foreground text-xs font-bold">Remarque / Détails</Label>
                                    <Input
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        placeholder="Ex: dispo en soirée, contactez-moi avant, etc."
                                        className="bg-surface border-border text-sm h-10"
                                        maxLength={300}
                                    />
                                </div>
                            )}

                            {/* Availability */}
                            <div className="space-y-2">
                                <Label className="text-muted-foreground text-xs font-bold">Disponibilité</Label>
                                <AvailabilityPreview guildId={guildId} />
                                <Input
                                    value={availability}
                                    onChange={(e) => setAvailability(e.target.value)}
                                    placeholder="Précision optionnelle (ex: sauf mercredi)"
                                    className="bg-surface border-border text-xs h-9"
                                    maxLength={200}
                                />
                            </div>

                            {/* Contact Method */}
                            <div className="space-y-2">
                                <Label className="text-muted-foreground text-xs font-bold">Contact préféré</Label>
                                <div className="flex flex-wrap gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setContactDiscord(v => !v)}
                                        className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-xs font-bold transition-all duration-200 ${contactDiscord
                                            ? "border-info bg-info/15 text-info"
                                            : "border-border bg-surface text-muted-foreground hover:border-border-strong"
                                            }`}
                                    >
                                        <MessageSquare className="h-3.5 w-3.5" />
                                        Ping Discord
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setContactIngame(v => !v)}
                                        className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-xs font-bold transition-all duration-200 ${contactIngame
                                            ? "border-info bg-info/15 text-info"
                                            : "border-border bg-surface text-muted-foreground hover:border-border-strong"
                                            }`}
                                    >
                                        <Gamepad2 className="h-3.5 w-3.5" />
                                        Ping en jeu
                                    </button>
                                </div>
                            </div>

                            {/* Publication Discord */}
                            <div className="flex items-center justify-between gap-3 py-1">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-foreground">Publier la carte Discord</p>
                                    <p className="text-caption text-muted-foreground">
                                        La carte du forum d&apos;annonces suit l&apos;annonce à chaque enregistrement.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={publishToDiscord}
                                    aria-label="Publier la carte Discord"
                                    onClick={() => setPublishToDiscord(v => !v)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${publishToDiscord ? "bg-info" : "bg-muted"}`}
                                >
                                    <span className={`inline-block h-4 w-4 transform rounded-full bg-background transition-transform ${publishToDiscord ? "translate-x-6" : "translate-x-1"}`} />
                                </button>
                            </div>
                        </div>

                        <div className="da-modal-foot">
                            <Button variant="ghost" onClick={() => setStep(1)} className="h-12 flex-1 border border-border bg-surface font-bold text-foreground transition-all hover:bg-surface hover:text-foreground">Retour</Button>
                            <Button
                                onClick={handleSubmit}
                                disabled={loading || !title.trim()}
                                className="h-12 flex-1 bg-accent font-bold text-accent-foreground hover:bg-accent/90"
                            >
                                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Enregistrer" : "Publier"}
                            </Button>
                        </div>
                    </>
                )}
            </DialogContent>

            {/* #228 — Garde anti-navigation : alerte en cas de service non sauvegardé. */}
            <UnsavedChangesGuard hasUnsavedChanges={dirty} />
        </Dialog>
    );
}
