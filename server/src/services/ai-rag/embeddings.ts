import axios from 'axios';
import { env } from '../../config/env';

/*
 * Embeddings for the RAG pipeline (docs/OWN_LLM_PLAN.md Phase 4).
 * One interface — embed(texts) — backend chosen by env:
 *   EMBEDDING_PROVIDER=mock   deterministic hashed bag-of-words, 768 dims,
 *                             L2-normalized, stable across runs (keyless/CI)
 *   EMBEDDING_PROVIDER=ollama POST {AI_BASE_URL}/api/embeddings (own model server;
 *                             nomic-embed-text by default — 768 dims)
 * No third-party SDKs: plain HTTP via axios, same as ai.service.ts.
 */

export const EMBEDDING_DIM = 768;

export type SourceType = 'problem_statement' | 'solution' | 'hint_pair';

export interface EmbeddingClient {
  embed(texts: string[]): Promise<number[][]>;
}

/** FNV-1a 32-bit — tiny, dependency-free, deterministic across processes. */
export function hashToken(token: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
}

/**
 * Deterministic hashed bag-of-words. Same text → same vector on every run and
 * every machine (pure function of its input). Zero vectors are impossible:
 * an empty/no-token text falls back to a single length-derived bucket.
 */
export function mockEmbed(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  for (const tok of tokenize(text)) vec[hashToken(tok) % EMBEDDING_DIM] += 1;
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) {
    vec[hashToken(String(text.length)) % EMBEDDING_DIM] = 1;
    return vec;
  }
  return vec.map((v) => v / norm);
}

export class MockEmbeddings implements EmbeddingClient {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(mockEmbed);
  }
}

export class OllamaEmbeddings implements EmbeddingClient {
  async embed(texts: string[]): Promise<number[][]> {
    // AI_BASE_URL is OpenAI-compatible (/v1); the native embedding endpoint lives at /api.
    const base = env.AI_BASE_URL.replace(/\/+$/, '').replace(/\/v1$/, '');
    const out: number[][] = [];
    for (const prompt of texts) {
      const res = await axios.post(`${base}/api/embeddings`, {
        model: env.EMBEDDING_MODEL,
        prompt,
      }, { timeout: 60000 });
      out.push(res.data?.embedding ?? []);
    }
    return out;
  }
}

export function getEmbeddingClient(): EmbeddingClient {
  return env.EMBEDDING_PROVIDER === 'ollama' ? new OllamaEmbeddings() : new MockEmbeddings();
}

/** pgvector text literal: '[0.1,0.2,...]' — cast with ::vector in raw SQL. */
export function toVectorLiteral(vec: number[]): string {
  if (vec.length !== EMBEDDING_DIM) {
    throw new Error(`embedding dim mismatch: expected ${EMBEDDING_DIM}, got ${vec.length}`);
  }
  return `[${vec.join(',')}]`;
}
