import { env } from '../../config/env';
import prisma from '../../lib/prisma';
import {
  EMBEDDING_DIM,
  SourceType,
  getEmbeddingClient,
  toVectorLiteral,
} from './embeddings';

/*
 * RAG retrieval over ai_knowledge_chunks (docs/OWN_LLM_PLAN.md Phase 4).
 * The `embedding` column is pgvector — invisible to the Prisma client, so every
 * read/write goes through raw SQL here. Cosine similarity via the `<=>`
 * operator, backed by the HNSW index (migration 20260826124458).
 */

export const CHUNK_SIZE = 800;
export const CHUNK_OVERLAP = 100;

export interface IngestSourceInput {
  sourceType: SourceType;
  sourceId: string;
  platform?: string | null;
  /** Pre-split chunk texts; use chunkText() unless you have your own splitter. */
  texts: string[];
}

export interface RetrievedChunk {
  id: string;
  sourceType: string;
  sourceId: string;
  platform: string | null;
  content: string;
  score: number; // cosine similarity in [-1, 1]
}

/**
 * Sliding-window chunker (~CHUNK_SIZE chars, CHUNK_OVERLAP overlap) that snaps
 * both window edges to word boundaries so tokens are never cut in half.
 */
export function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length && chunks.length < 1000) {
    let end = Math.min(start + size, clean.length);
    if (end < clean.length) {
      const sp = clean.lastIndexOf(' ', end);
      if (sp > start) end = sp;
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    // Back off by the overlap, then snap forward past the partial word so the
    // next window also starts on a word boundary (guarantees progress).
    const next = Math.max(end - overlap, start + 1);
    const nb = clean.indexOf(' ', next);
    start = nb === -1 ? clean.length : nb + 1;
  }
  return chunks;
}

export class AiRagService {
  /**
   * Chunk + embed + upsert one source. Idempotent: existing rows for
   * (sourceType, sourceId) are deleted first (so re-ingesting after a re-chunk
   * never leaves stale chunks behind), inserts use deterministic ids.
   */
  static async ingestSource(input: IngestSourceInput): Promise<number> {
    await prisma.$executeRaw`
      DELETE FROM ai_knowledge_chunks
      WHERE "sourceType" = ${input.sourceType}::"AiChunkSource" AND "sourceId" = ${input.sourceId}
    `;
    if (!input.texts.length) return 0;

    const vectors = await getEmbeddingClient().embed(input.texts);
    if (vectors.some((v) => v.length !== EMBEDDING_DIM)) {
      throw new Error(`embedding provider returned vectors != ${EMBEDDING_DIM} dims`);
    }
    await prisma.$transaction(
      input.texts.map((content, i) => {
        const id = `${input.sourceType}:${input.sourceId}:${i}`;
        return prisma.$executeRaw`
          INSERT INTO ai_knowledge_chunks (id, "sourceType", "sourceId", platform, content, embedding)
          VALUES (
            ${id},
            ${input.sourceType}::"AiChunkSource",
            ${input.sourceId},
            ${input.platform ?? null},
            ${content},
            ${toVectorLiteral(vectors[i])}::vector
          )
          ON CONFLICT (id) DO UPDATE
          SET content = EXCLUDED.content,
              platform = EXCLUDED.platform,
              embedding = EXCLUDED.embedding
        `;
      }),
    );
    return input.texts.length;
  }

  /** Delete every chunk of one source (used by tests and corpus rebuilds). */
  static async deleteSource(sourceType: SourceType, sourceId: string): Promise<void> {
    await prisma.$executeRaw`
      DELETE FROM ai_knowledge_chunks
      WHERE "sourceType" = ${sourceType}::"AiChunkSource" AND "sourceId" = ${sourceId}
    `;
  }

  /** Top-k chunks by cosine similarity to the query, highest score first. */
  static async retrieve(query: string, k: number = env.AI_RAG_TOP_K): Promise<RetrievedChunk[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const [vec] = await getEmbeddingClient().embed([trimmed]);
    const literal = toVectorLiteral(vec);
    return prisma.$queryRaw<RetrievedChunk[]>`
      SELECT id,
             "sourceType"  AS "sourceType",
             "sourceId"    AS "sourceId",
             platform,
             content,
             1 - (embedding <=> ${literal}::vector) AS score
      FROM ai_knowledge_chunks
      ORDER BY embedding <=> ${literal}::vector
      LIMIT ${k}
    `;
  }
}
