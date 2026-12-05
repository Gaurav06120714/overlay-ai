import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { outcome } from '../ai.routes';

const { recordAiUsage } = vi.hoisted(() => ({ recordAiUsage: vi.fn() }));
vi.mock('../../console/aiUsage', () => ({ recordAiUsage }));

// What the person saw: 2xx answered, 429 limited (our cap), 503 busy (every provider failed); anything else isn't logged.
const app = express();
const who = outcome((req) => (req.get('x-overlay-client') === 'web' ? 'web_practice' : 'mac_app'));
app.get('/s/:code', who, (req, res) => { res.status(Number(req.params.code)).json({}); });

describe('AI outcome rows', () => {
  beforeEach(() => recordAiUsage.mockClear());
  const seen = () => recordAiUsage.mock.calls.map(([u]) => [u.model, u.feature, u.ok, u.source]);

  it.each([[200, 'answered', true], [429, 'limited', false], [503, 'busy', false]] as const)('%i → %s', async (code, what, ok) => {
    await request(app).get(`/s/${code}`).set('x-overlay-client', 'web');
    await new Promise((r) => setImmediate(r));
    expect(seen()).toEqual([[what, 'web_practice', ok, 'user']]);
  });

  it('labels the Mac app and skips other statuses', async () => {
    await request(app).get('/s/200');
    await request(app).get('/s/400');
    await new Promise((r) => setImmediate(r));
    expect(seen()).toEqual([['answered', 'mac_app', true, 'user']]);
  });
});
