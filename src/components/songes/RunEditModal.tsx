"use client";
// Songes — surfaces et actions sur les TOKENS du thème (accent unique : info) ; contrat : src/lib/songes/ui.ts

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { SongesPicto } from "./SongesPicto";
import { SONGES_BUTTON } from "@/lib/songes/ui";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { toLocalDateTimeInput } from "@/lib/date-utils";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DIFFICULTIES, OBJECTIVES, EPREUVES_SONGE } from "@/lib/songes/types";
import { updateDreamRun } from "@/server/actions/songes/dream-run-actions";
import type { DreamRun } from "@prisma/client";
import { toast } from "sonner";
import { CreatorClassSelector } from "@/components/shared/creator-class-selector";

interface RunEditModalProps {
    isOpen: boolean;
    onClose: () => void;
    guildId: string;
    run: DreamRun;
    /** Classe actuelle du meneur (demande ACCEPTED) — évite de la réinitialiser sur le main. */
    initialLeaderClass?: string | null;

    onUpdated?: () => void;
}

/**
 * Chantier Songes — Modale « Modifier la Run » (leader ou admin).
 * Branchée dans RunCard (RunDetailHeader était orphelin / jamais rendu).
 */
export function RunEditModal({ isOpen, onClose, guildId, run, initialLeaderClass, onUpdated }: RunEditModalProps) {
    const router = useRouter();
    const [pending, setPending] = useState(false);
    const [difficulty, setDifficulty] = useState<string>(run.difficulty);
    const [objectives, setObjectives] = useState<string[]>(
        Array.isArray(run.objectives) ? (run.objectives as string[]) : (run.objective ? [run.objective] : [])
    );
    const [epreuveCode, setEpreuveCode] = useState<string>(run.epreuveCode || "");
    // Date & heure UNIFIÉES avec le reste de l'app (sélecteur partagé), et
    // réellement OPTIONNELLES : aucune date ⇒ `null` (jamais un 21:00 inventé qui
    // laissait croire à un départ programmé). Heure locale, sans décalage UTC.
    const [scheduledAt, setScheduledAt] = useState<string>(() => toLocalDateTimeInput(run.scheduledAt));
    const [currentFloor, setCurrentFloor] = useState<string>(String(run.currentFloor));
    // Classe du meneur : part de la classe ACTUELLE de la run (jamais d'un défaut inventé).
    const [leaderClass, setLeaderClass] = useState<string | null>(initialLeaderClass ?? null);

    const toggleObjective = (key: string) => {
        setObjectives(prev => (prev.includes(key) ? prev.filter(o => o !== key) : [...prev, key]));
    };

    const handleSubmit = async () => {
        setPending(true);
        try {
            const res = await updateDreamRun(guildId, run.id, {
                difficulty: difficulty as any,
                objectives: objectives as any,
                epreuveCode: epreuveCode || null,
                // Champ vide ⇒ aucune date (null), pas une date invalide.
                scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
                mentionRoleIds: [],
                currentFloor: currentFloor ? Math.max(0, Math.min(26, parseInt(currentFloor, 10) || 0)) : undefined,
                // Classe du meneur : envoyée seulement si elle CHANGE (sinon le serveur ne
                // touche à rien, et une mule retirée du profil ne bloque pas l'édition).
                ...(leaderClass && leaderClass !== initialLeaderClass ? { leaderClass } : {}),
            });
            if (res.success) {
                toast.success("Run mise à jour !");
                onClose();
                router.refresh();
                onUpdated?.();
            } else {
                toast.error(res.error || "Erreur lors de la mise à jour");
            }
        } catch (e) {
            toast.error("Erreur lors de la mise à jour");
        } finally {
            setPending(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal da-songes-modal w-[min(95vw,34rem)] max-w-xl gap-0 overflow-hidden p-0"
            >
                <div className="da-modal-head pr-10">
                    <DialogHeader>
                        <DialogTitle className="da-modal-title flex items-center gap-2">
                            <Pencil className="h-4 w-4 text-info" aria-hidden="true" />
                            Modifier la Run
                        </DialogTitle>
                    </DialogHeader>
                </div>

                <div className="da-modal-body space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">Difficulté</label>
                            <Select value={difficulty} onValueChange={setDifficulty}>
                                <SelectTrigger className="w-full border-border bg-surface text-sm font-medium">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="z-[200] border-border bg-background">
                                    {Object.entries(DIFFICULTIES).map(([key, d]) => (
                                        <SelectItem key={key} value={key}>
                                            <span className="flex items-center gap-2">
                                                <SongesPicto asset={d.asset} size={16} title={d.label} />
                                                {d.label}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">Épreuve (optionnel)</label>
                            <Select value={epreuveCode} onValueChange={setEpreuveCode}>
                                <SelectTrigger className="w-full border-border bg-surface text-sm font-medium">
                                    <SelectValue placeholder="Run standard" />
                                </SelectTrigger>
                                <SelectContent className="z-[200] border-border bg-background">
                                    <SelectItem value="">Run standard</SelectItem>
                                    {EPREUVES_SONGE.map((e) => (
                                        <SelectItem key={e.code} value={e.code}>
                                            <span className="flex items-center gap-2">
                                                <SongesPicto asset={e.asset} size={16} title={e.label} />
                                                {e.label}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {!epreuveCode && (
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">Objectifs</label>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {Object.entries(OBJECTIVES).map(([key, obj]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => toggleObjective(key)}
                                        aria-pressed={objectives.includes(key)}
                                        className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                                            objectives.includes(key)
                                                ? "border-info/40 bg-info/10 text-foreground"
                                                : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground"
                                        }`}
                                    >
                                        <SongesPicto asset={obj.asset} size={18} title={obj.label} />
                                        <span className="text-xs font-semibold">{obj.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">
                                Date de départ <span className="font-normal">(optionnel)</span>
                            </label>
                            {/* Même sélecteur que le reste de l'app : « Sans heure » possible,
                                et aucune date = « Sans date pour l'instant » (jamais un 21:00
                                inventé qui faisait croire à un départ programmé). */}
                            <DateTimePicker
                                value={scheduledAt}
                                onChange={setScheduledAt}
                                timeOptional
                                placeholder="Sans date pour l'instant"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">Étage actuel (0-26)</label>
                            <Input
                                type="number"
                                min={0}
                                max={26}
                                value={currentFloor}
                                onChange={(e) => setCurrentFloor(e.target.value)}
                                className="border-border bg-surface text-sm"
                            />
                        </div>
                    </div>

                    <CreatorClassSelector
                        guildId={guildId}
                        value={leaderClass}
                        onChange={setLeaderClass}
                        label="Ta classe pour cette run"
                        description="Seuls ton personnage principal et tes mules du profil SigilOS sont proposés."
                    />
                </div>

                <div className="da-modal-foot gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={pending} className={`${SONGES_BUTTON.ghost} h-10`}>
                        Annuler
                    </Button>
                    <Button onClick={handleSubmit} disabled={pending} className={`${SONGES_BUTTON.primary} h-10`}>
                        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />}
                        Enregistrer
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
