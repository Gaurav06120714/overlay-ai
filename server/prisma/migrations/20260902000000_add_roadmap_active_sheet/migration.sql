-- Adds RoadmapProfile.activeSheet, which exists in schema.prisma but was never
-- captured in a migration (it had only been applied via `prisma db push`).
-- IF NOT EXISTS keeps this idempotent for databases where db push already added it.
ALTER TABLE "roadmap_profiles" ADD COLUMN IF NOT EXISTS "activeSheet" TEXT NOT NULL DEFAULT 'gfg_core';
