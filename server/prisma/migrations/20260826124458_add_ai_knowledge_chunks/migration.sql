-- AiKnowledgeChunk (docs/OWN_LLM_PLAN.md Phase 4 — RAG grounding).
-- Requires the pgvector extension; created here so fresh environments
-- (where pgvector binaries are installed) self-provision.
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "AiChunkSource" AS ENUM ('problem_statement', 'solution', 'hint_pair');

-- CreateTable
CREATE TABLE "ai_knowledge_chunks" (
    "id" TEXT NOT NULL,
    "sourceType" "AiChunkSource" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "platform" TEXT,
    "content" TEXT NOT NULL,
    "embedding" vector(768),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_knowledge_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_knowledge_chunks_sourceType_sourceId_idx" ON "ai_knowledge_chunks"("sourceType", "sourceId");

-- HNSW index over embeddings for cosine-distance retrieval (<=> operator).
CREATE INDEX "ai_knowledge_chunks_embedding_hnsw_idx" ON "ai_knowledge_chunks" USING hnsw ("embedding" vector_cosine_ops);
