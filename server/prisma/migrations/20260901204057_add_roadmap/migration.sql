-- DropIndex

-- CreateTable
CREATE TABLE "roadmap_profiles" (
    "userId" TEXT NOT NULL,
    "prefLang" TEXT NOT NULL DEFAULT 'python',
    "level" TEXT NOT NULL DEFAULT 'beginner',
    "unlockedLevels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roadmap_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "roadmap_progress" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roadmap_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "roadmap_progress_userId_idx" ON "roadmap_progress"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "roadmap_progress_userId_itemKey_key" ON "roadmap_progress"("userId", "itemKey");

