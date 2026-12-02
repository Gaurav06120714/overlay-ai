-- DropIndex

-- AlterTable
ALTER TABLE "tournament_members" ADD COLUMN     "seed" INTEGER;

-- AlterTable
ALTER TABLE "tournaments" ADD COLUMN     "championId" TEXT,
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "format" TEXT NOT NULL DEFAULT 'single_elimination',
ADD COLUMN     "size" INTEGER,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'draft';

-- CreateTable
CREATE TABLE "tournament_matches" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "roundIndex" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "player1Id" TEXT,
    "player2Id" TEXT,
    "winnerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "arenaId" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournament_matches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tournament_matches_tournamentId_roundIndex_idx" ON "tournament_matches"("tournamentId", "roundIndex");

-- CreateIndex
CREATE UNIQUE INDEX "tournament_matches_tournamentId_roundIndex_position_key" ON "tournament_matches"("tournamentId", "roundIndex", "position");

-- CreateIndex
CREATE INDEX "tournaments_status_idx" ON "tournaments"("status");

-- AddForeignKey
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

