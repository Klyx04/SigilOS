"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
    Navigation, ChevronRight, ChevronLeft, Copy, Check, 
    X, MapPin, Sparkles, Volume2
} from "lucide-react";
import { toast } from "sonner";
import { OptiFarmCircuit } from "./harvest-opti-farm-panel";
import { cn } from "@/lib/utils";

interface HarvestGpsControllerProps {
    circuit: OptiFarmCircuit | null;
    onClose: () => void;
    onGoToCoord: (x: number, y: number) => void;
    completedStepIndices?: Set<number>;
    onToggleStepCompleted?: (stepIdx: number) => void;
}

export function HarvestGpsController({
    circuit,
    onClose,
    onGoToCoord,
    completedStepIndices = new Set(),
    onToggleStepCompleted
}: HarvestGpsControllerProps) {
    const [stepIndex, setStepIndex] = useState(0);
    const [copied, setCopied] = useState(false);

    // Reset step index when circuit changes
    useEffect(() => {
        setStepIndex(0);
    }, [circuit]);

    const currentStep = circuit?.path[stepIndex] || null;
    const totalSteps = circuit?.path.length || 0;
    const isStepHarvested = completedStepIndices.has(stepIndex);

    const copyTravelCommand = useCallback(() => {
        if (!currentStep) return;
        const cmd = `/travel ${currentStep.x} ${currentStep.y}`;
        navigator.clipboard.writeText(cmd);
        setCopied(true);
        toast.success(`Copié : ${cmd}`, { duration: 1500 });
        setTimeout(() => setCopied(false), 1200);
        onGoToCoord(currentStep.x, currentStep.y);
    }, [currentStep, onGoToCoord]);

    const nextStep = useCallback(() => {
        if (!circuit) return;
        const nextIdx = (stepIndex + 1) % circuit.path.length;
        setStepIndex(nextIdx);
        const next = circuit.path[nextIdx];
        const cmd = `/travel ${next.x} ${next.y}`;
        navigator.clipboard.writeText(cmd);
        toast.success(`Étape ${nextIdx + 1}/${circuit.path.length} : ${cmd}`, { duration: 1200 });
        onGoToCoord(next.x, next.y);
    }, [circuit, stepIndex, onGoToCoord]);

    const prevStep = useCallback(() => {
        if (!circuit) return;
        const prevIdx = stepIndex === 0 ? circuit.path.length - 1 : stepIndex - 1;
        setStepIndex(prevIdx);
        const prev = circuit.path[prevIdx];
        const cmd = `/travel ${prev.x} ${prev.y}`;
        navigator.clipboard.writeText(cmd);
        toast.success(`Étape ${prevIdx + 1}/${circuit.path.length} : ${cmd}`, { duration: 1200 });
        onGoToCoord(prev.x, prev.y);
    }, [circuit, stepIndex, onGoToCoord]);

    const toggleCurrentHarvested = useCallback(() => {
        if (onToggleStepCompleted) {
            onToggleStepCompleted(stepIndex);
            if (!isStepHarvested) {
                toast.success(`Étape ${stepIndex + 1} validée !`, { duration: 1000 });
                // Passer automatiquement à la suivante après validation
                nextStep();
            }
        }
    }, [onToggleStepCompleted, stepIndex, isStepHarvested, nextStep]);

    // Keyboard navigation (Space or ArrowRight for next step, ArrowLeft for prev step)
    useEffect(() => {
        if (!circuit) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in an input
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

            if (e.code === "Space") {
                e.preventDefault();
                toggleCurrentHarvested();
            } else if (e.code === "ArrowRight") {
                e.preventDefault();
                nextStep();
            } else if (e.code === "ArrowLeft") {
                e.preventDefault();
                prevStep();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [circuit, nextStep, prevStep, toggleCurrentHarvested]);

    if (!circuit || !currentStep) return null;

    const isZaapStep = stepIndex === 0 || stepIndex === totalSteps - 1;
    const completedCount = completedStepIndices.size;

    return (
        <AnimatePresence>
            <motion.div
                data-da="wakfu"
                data-block="emeraude"
                initial={{ opacity: 0, y: 40, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 40, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="da-portal da-map-panel fixed bottom-8 left-1/2 z-[1000] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 overflow-x-auto px-4 py-2.5 text-foreground"
            >
                {/* Zaap badge or Step Icon */}
                <div className="flex items-center gap-2 border-r border-border/50 pr-3">
                    <span className="da-map-head-emblem">
                        <Navigation className="h-5 w-5 animate-pulse" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-success">
                            <span>GPS OPTI-FARM</span>
                            <span className="da-map-badge" data-tone="ok">
                                {completedCount}/{totalSteps} récoltées
                            </span>
                        </div>
                        <h4 className="da-map-row-title max-w-[130px]">
                            {circuit.zaapName}
                        </h4>
                    </div>
                </div>

                {/* Coords and Auto-Travel Button */}
                <div className="flex items-center gap-1.5 px-1">
                    <button
                        type="button"
                        onClick={copyTravelCommand}
                        className="da-map-cta gap-2 font-mono"
                        data-variant={copied ? "main" : undefined}
                        title="Cliquer pour copier /travel"
                    >
                        <MapPin className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        <span>[{currentStep.x}, {currentStep.y}]</span>
                        {isZaapStep && <span className="da-map-badge">Zaap</span>}
                        {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                    </button>

                    {/* Bouton Récolté / Check */}
                    {onToggleStepCompleted && (
                        <button
                            type="button"
                            onClick={toggleCurrentHarvested}
                            className="da-map-cta"
                            data-variant={isStepHarvested ? undefined : "main"}
                            title="Valider la récolte sur cette case (Espace)"
                        >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isStepHarvested ? "Récolté" : "Valider"}</span>
                        </button>
                    )}
                </div>

                {/* Step Controllers */}
                <div className="flex items-center gap-1 border-l border-border/50 pl-2">
                    <button
                        type="button"
                        onClick={prevStep}
                        title="Étape précédente (Flèche Gauche)"
                        aria-label="Étape précédente (Flèche Gauche)"
                        className="da-map-icon-btn"
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        onClick={nextStep}
                        title="Étape suivante (Flèche Droite)"
                        aria-label="Étape suivante (Flèche Droite)"
                        className="da-map-icon-btn"
                    >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        onClick={onClose}
                        title="Arrêter le guidage GPS"
                        aria-label="Arrêter le guidage GPS"
                        className="da-map-icon-btn ml-1 text-danger hover:border-danger hover:text-danger"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </div>
            </motion.div>
        </AnimatePresence>
    );
}
