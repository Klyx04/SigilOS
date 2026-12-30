-- Migration additive : configuration optionnelle des décors saisonniers (God).
ALTER TABLE "PlatformConfig" ADD COLUMN IF NOT EXISTS "seasonalTheme" JSONB;
