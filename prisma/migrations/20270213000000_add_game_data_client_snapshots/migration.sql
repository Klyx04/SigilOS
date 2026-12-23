-- Snapshots des données du client Dofus (Lot 2 — outil privé client-siphon) — migration
-- additive écrite à la main (cf. docs/agents/prisma-schema-change.md §0).
--
-- Pourquoi : le PC extrait les 31 datasets du client (NDJSON gzippés) et les pousse vers la
-- bêta via une route machine dédiée. La base ne porte que les métadonnées + le manifeste
-- validé ; les fichiers vivent dans private_uploads/game-data/snapshots/.
-- Contenu : 2 nouvelles tables (GameDataSnapshot, GameDataSnapshotDataset) + index + FK.
-- Aucune donnée existante n'est lue, réécrite ou supprimée ; ré-exécutable sans effet de bord.

CREATE TABLE IF NOT EXISTS "GameDataSnapshot" (
  "id" TEXT NOT NULL,
  "clientVersion" TEXT NOT NULL,
  "environment" TEXT NOT NULL DEFAULT 'beta',
  "unityVersion" TEXT,
  "buildDate" TIMESTAMP(3),
  "snapshotSchema" INTEGER NOT NULL DEFAULT 1,
  "transportSchema" INTEGER NOT NULL DEFAULT 1,
  "snapshotSha256" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RECEIVING',
  "toolName" TEXT,
  "toolVersion" TEXT,
  "datasetCount" INTEGER NOT NULL DEFAULT 0,
  "totalRecords" INTEGER NOT NULL DEFAULT 0,
  "totalGzipBytes" INTEGER NOT NULL DEFAULT 0,
  "diffFromVersion" TEXT,
  "diffSummary" JSONB,
  "hasChanges" BOOLEAN NOT NULL DEFAULT false,
  "anomaly" BOOLEAN NOT NULL DEFAULT false,
  "anomalies" JSONB,
  "manifest" JSONB NOT NULL,
  "changesContentSha256" TEXT,
  "changesGzipSha256" TEXT,
  "changesGzipBytes" INTEGER,
  "changesCount" INTEGER,
  "changesReceivedAt" TIMESTAMP(3),
  "journaledAt" TIMESTAMP(3),
  "journaledCount" INTEGER NOT NULL DEFAULT 0,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GameDataSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GameDataSnapshot_snapshotSha256_key"
  ON "GameDataSnapshot"("snapshotSha256");
CREATE INDEX IF NOT EXISTS "GameDataSnapshot_clientVersion_status_idx"
  ON "GameDataSnapshot"("clientVersion", "status");
CREATE INDEX IF NOT EXISTS "GameDataSnapshot_status_createdAt_idx"
  ON "GameDataSnapshot"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "GameDataSnapshot_createdAt_idx"
  ON "GameDataSnapshot"("createdAt");

CREATE TABLE IF NOT EXISTS "GameDataSnapshotDataset" (
  "id" TEXT NOT NULL,
  "snapshotId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "recordKey" TEXT NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "count" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "sourceRoot" TEXT,
  "sourceSha256" TEXT,
  "contentSha256" TEXT NOT NULL,
  "gzipSha256" TEXT NOT NULL,
  "gzipBytes" INTEGER NOT NULL,
  "ndjsonBytes" INTEGER NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GameDataSnapshotDataset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GameDataSnapshotDataset_snapshotId_name_key"
  ON "GameDataSnapshotDataset"("snapshotId", "name");
CREATE INDEX IF NOT EXISTS "GameDataSnapshotDataset_snapshotId_idx"
  ON "GameDataSnapshotDataset"("snapshotId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'GameDataSnapshotDataset_snapshotId_fkey'
  ) THEN
    ALTER TABLE "GameDataSnapshotDataset"
      ADD CONSTRAINT "GameDataSnapshotDataset_snapshotId_fkey"
      FOREIGN KEY ("snapshotId") REFERENCES "GameDataSnapshot"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
