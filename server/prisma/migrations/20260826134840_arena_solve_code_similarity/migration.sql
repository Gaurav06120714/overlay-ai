-- AlterTable
ALTER TABLE "arena_solves" ADD COLUMN     "code" TEXT,
ADD COLUMN     "codeHash" TEXT,
ADD COLUMN     "codeLen" INTEGER,
ADD COLUMN     "matchedSimilarity" DOUBLE PRECISION,
ADD COLUMN     "matchedWithSolveId" TEXT;

-- CreateIndex
CREATE INDEX "arena_solves_arenaId_slug_codeHash_idx" ON "arena_solves"("arenaId", "slug", "codeHash");
