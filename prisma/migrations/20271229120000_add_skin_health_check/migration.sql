-- Contrôle de santé des skins de la galerie (source supprimée → 404/410 → retrait).
ALTER TABLE "UserSkin" ADD COLUMN IF NOT EXISTS "skinHealthCheckedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "UserSkin_skinHealthCheckedAt_idx" ON "UserSkin"("skinHealthCheckedAt");
