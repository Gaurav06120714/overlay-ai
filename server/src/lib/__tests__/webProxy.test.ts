import { describe, it, expect } from 'vitest';
import http from 'node:http';
import express from 'express';
import { webProxy, webPath } from '../webProxy';

const listen = (app: http.RequestListener) => new Promise<{ url: string; close: () => void }>((resolve) => {
  const s = http.createServer(app).listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    resolve({ url: `http://127.0.0.1:${port}`, close: () => s.close() });
  });
});

describe('webProxy', () => {
  it('serves the admin console at admin.<host> and keeps assets and the API as they are', () => {
    expect(webPath('admin.overlayai.dev', '/')).toBe('/admin');
    expect(webPath('admin.overlayai.dev', '/users')).toBe('/admin/users');
    expect(webPath('admin.overlayai.dev', '/_next/x.js')).toBe('/_next/x.js');
    expect(webPath('overlayai.dev', '/features')).toBe('/features');
  });

  it('adds security headers to pages, hides x-powered-by, and answers robots.txt on the admin host', async () => {
    const site = await listen((_req, res) => { res.setHeader('x-powered-by', 'Next.js'); res.end('<html>page</html>'); });
    const app = express(); app.disable('x-powered-by'); app.use(webProxy(site.url));
    const front = await listen(app);
    try {
      const page = await fetch(`${front.url}/dashboard`);
      expect(await page.text()).toBe('<html>page</html>');
      expect(page.headers.get('x-frame-options')).toBe('SAMEORIGIN');
      expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
      expect(page.headers.get('strict-transport-security')).toContain('max-age=');
      expect(page.headers.get('x-powered-by')).toBeNull();
      // fetch can't set Host; http.get can.
      const robots = await new Promise<string>((resolve) => http.get(`${front.url}/robots.txt`, { headers: { host: 'admin.overlayai.dev' } },
        (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve(b)); }));
      expect(robots).toContain('Disallow: /');
    } finally { site.close(); front.close(); }
  });
});
