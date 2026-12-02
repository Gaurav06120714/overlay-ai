-- CreateEnum
CREATE TYPE "ContestKind" AS ENUM ('informal', 'official');

-- CreateEnum
CREATE TYPE "ContestScoring" AS ENUM ('acm', 'points', 'partial');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('submitted', 'queued', 'running', 'accepted', 'wrong_answer', 'time_limit_exceeded', 'memory_limit_exceeded', 'runtime_error', 'compilation_error', 'system_error', 'cancelled');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('registered', 'cancelled', 'disqualified');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ContestStatus" ADD VALUE 'upcoming';
ALTER TYPE "ContestStatus" ADD VALUE 'registration_open';
ALTER TYPE "ContestStatus" ADD VALUE 'paused';
ALTER TYPE "ContestStatus" ADD VALUE 'judging';
ALTER TYPE "ContestStatus" ADD VALUE 'finalized';
ALTER TYPE "ContestStatus" ADD VALUE 'cancelled';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UserRole" ADD VALUE 'moderator';
ALTER TYPE "UserRole" ADD VALUE 'contest_creator';
ALTER TYPE "UserRole" ADD VALUE 'super_admin';

-- DropIndex

-- AlterTable
ALTER TABLE "contest_problems" ADD COLUMN     "constraints" TEXT,
ADD COLUMN     "editorial" TEXT,
ADD COLUMN     "hiddenTests" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "inputFormat" TEXT,
ADD COLUMN     "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "memoryLimitMb" INTEGER NOT NULL DEFAULT 256,
ADD COLUMN     "outputFormat" TEXT,
ADD COLUMN     "penalty" INTEGER,
ADD COLUMN     "points" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "sampleTests" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "scoringType" TEXT NOT NULL DEFAULT 'binary',
ADD COLUMN     "slug" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "timeLimitMs" INTEGER NOT NULL DEFAULT 2000,
ADD COLUMN     "unlockAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "contests" ADD COLUMN     "aiConfig" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "antiCheatConfig" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "bannerUrl" TEXT,
ADD COLUMN     "coinReward" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "finalizedAt" TIMESTAMP(3),
ADD COLUMN     "kind" "ContestKind" NOT NULL DEFAULT 'informal',
ADD COLUMN     "maxParticipants" INTEGER,
ADD COLUMN     "penaltyMinutes" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "ratingEligible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "registrationEndsAt" TIMESTAMP(3),
ADD COLUMN     "registrationStartsAt" TIMESTAMP(3),
ADD COLUMN     "rulesMd" TEXT,
ADD COLUMN     "scheduledEndAt" TIMESTAMP(3),
ADD COLUMN     "scheduledStartAt" TIMESTAMP(3),
ADD COLUMN     "scoring" "ContestScoring" NOT NULL DEFAULT 'acm',
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'private';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "contestsPlayed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "maxRating" INTEGER NOT NULL DEFAULT 1500,
ADD COLUMN     "rating" INTEGER NOT NULL DEFAULT 1500;

-- CreateTable
CREATE TABLE "submissions" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "contestProblemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "sourceCode" TEXT NOT NULL,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'submitted',
    "verdict" TEXT,
    "execTimeMs" INTEGER,
    "memoryKb" INTEGER,
    "score" INTEGER NOT NULL DEFAULT 0,
    "testsPassed" INTEGER,
    "testsTotal" INTEGER,
    "compilerOutput" TEXT,
    "submissionNumber" INTEGER NOT NULL,
    "jobId" TEXT,
    "duringContest" BOOLEAN NOT NULL DEFAULT true,
    "isPractice" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "judgedAt" TIMESTAMP(3),

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_test_results" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "timeMs" INTEGER,
    "memoryKb" INTEGER,

    CONSTRAINT "submission_test_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contest_registrations" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'registered',
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contest_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contest_standings" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rank" INTEGER,
    "score" INTEGER NOT NULL DEFAULT 0,
    "penalty" INTEGER NOT NULL DEFAULT 0,
    "solvedCount" INTEGER NOT NULL DEFAULT 0,
    "lastAcceptedAt" TIMESTAMP(3),
    "perProblem" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contest_standings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contest_results" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "penalty" INTEGER NOT NULL,
    "solvedCount" INTEGER NOT NULL,
    "oldRating" INTEGER,
    "newRating" INTEGER,
    "ratingChange" INTEGER,
    "performanceRating" INTEGER,
    "coinsEarned" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contest_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rating_history" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contestId" TEXT,
    "oldRating" INTEGER NOT NULL,
    "newRating" INTEGER NOT NULL,
    "change" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rating_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "submissions_contestId_userId_idx" ON "submissions"("contestId", "userId");

-- CreateIndex
CREATE INDEX "submissions_contestProblemId_idx" ON "submissions"("contestProblemId");

-- CreateIndex
CREATE INDEX "submissions_userId_createdAt_idx" ON "submissions"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "submissions_status_idx" ON "submissions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_contestId_userId_submissionNumber_key" ON "submissions"("contestId", "userId", "submissionNumber");

-- CreateIndex
CREATE INDEX "submission_test_results_submissionId_idx" ON "submission_test_results"("submissionId");

-- CreateIndex
CREATE UNIQUE INDEX "submission_test_results_submissionId_index_key" ON "submission_test_results"("submissionId", "index");

-- CreateIndex
CREATE INDEX "contest_registrations_contestId_idx" ON "contest_registrations"("contestId");

-- CreateIndex
CREATE UNIQUE INDEX "contest_registrations_contestId_userId_key" ON "contest_registrations"("contestId", "userId");

-- CreateIndex
CREATE INDEX "contest_standings_contestId_rank_idx" ON "contest_standings"("contestId", "rank");

-- CreateIndex
CREATE INDEX "contest_standings_contestId_score_idx" ON "contest_standings"("contestId", "score");

-- CreateIndex
CREATE UNIQUE INDEX "contest_standings_contestId_userId_key" ON "contest_standings"("contestId", "userId");

-- CreateIndex
CREATE INDEX "contest_results_userId_createdAt_idx" ON "contest_results"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "contest_results_contestId_userId_key" ON "contest_results"("contestId", "userId");

-- CreateIndex
CREATE INDEX "rating_history_userId_createdAt_idx" ON "rating_history"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "contests_slug_key" ON "contests"("slug");

-- CreateIndex
CREATE INDEX "contests_kind_scheduledStartAt_idx" ON "contests"("kind", "scheduledStartAt");

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_contestProblemId_fkey" FOREIGN KEY ("contestProblemId") REFERENCES "contest_problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submission_test_results" ADD CONSTRAINT "submission_test_results_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_registrations" ADD CONSTRAINT "contest_registrations_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_registrations" ADD CONSTRAINT "contest_registrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_standings" ADD CONSTRAINT "contest_standings_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_standings" ADD CONSTRAINT "contest_standings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_results" ADD CONSTRAINT "contest_results_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_results" ADD CONSTRAINT "contest_results_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rating_history" ADD CONSTRAINT "rating_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rating_history" ADD CONSTRAINT "rating_history_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "contests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

