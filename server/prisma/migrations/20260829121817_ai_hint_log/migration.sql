-- DropIndex

-- CreateTable
CREATE TABLE "ai_hint_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "contestProblemId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_hint_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_hint_logs_contestId_idx" ON "ai_hint_logs"("contestId");

-- CreateIndex
CREATE INDEX "ai_hint_logs_userId_createdAt_idx" ON "ai_hint_logs"("userId", "createdAt");

