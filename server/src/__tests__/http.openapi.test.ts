import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';

const app = createApp();

describe('GET /api/openapi.json', () => {
  it('returns 200 with a valid OpenAPI document', async () => {
    const res = await request(app).get('/api/openapi.json');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);

    const spec = JSON.parse(res.text) as { openapi: string; paths: Record<string, unknown>; tags: unknown[] };
    expect(spec.openapi).toBe('3.0.3');

    const pathCount = Object.keys(spec.paths).length;
    expect(pathCount).toBeGreaterThanOrEqual(20);

    // Every operation must carry its domain tag and a documented success response.
    for (const [path, item] of Object.entries(spec.paths)) {
      for (const [method, opObj] of Object.entries(item as Record<string, any>)) {
        expect(Array.isArray(opObj.tags), `${method} ${path} missing tags`).toBe(true);
        expect(opObj.responses['200'], `${method} ${path} missing 200`).toBeTruthy();
      }
    }
  });

  it('documents the core user-facing domains and keeps internals out', async () => {
    const spec = JSON.parse((await request(app).get('/api/openapi.json')).text) as {
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown> };
    };

    for (const required of ['/api/auth/me', '/api/stats', '/api/platforms/connect', '/api/public/{handle}', '/api/settings', '/api/messages', '/api/contests', '/api/ai/hint']) {
      expect(spec.paths, `missing ${required}`).toHaveProperty(required);
    }

    expect(Object.keys(spec.components.securitySchemes)).toEqual(expect.arrayContaining(['cookieAuth', 'bearerAuth']));
    // Prometheus scrape endpoint is intentionally undocumented.
    expect(Object.keys(spec.paths)).not.toContain('/api/metrics');
  });
});
