-- Durée d'essai par défaut portée par chaque modèle de checklist (nullable = réglage global).
-- Migration additive.

ALTER TABLE "TrialChecklistTemplate"
ADD COLUMN "durationDays" INTEGER;
