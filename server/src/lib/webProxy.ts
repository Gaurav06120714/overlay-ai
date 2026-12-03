// One-service deploy: this server answers /api, /gitapi and /socket.io itself and streams every other request
// to the Next.js website running beside it in the same container (WEB_INTERNAL_URL). One always-on free
// instance instead of two, and the session cookie is set by the same origin that serves the pages.
// admin.<domain> serves the /admin pages at its root.
import http from 'node:http';
import type { Request, Response, NextFunction } from 'express';

const OWN = /^\/(api|gitapi|socket\.io)(\/|$)/;

/** The path to ask the website for: admin.<host>/x → /admin/x (assets and /api stay as they are). */
export function webPath(host: string, url: string): string {
  if (!/^admin\./i.test(host)) return url;
  if (/^\/(admin|_next|api|gitapi|favicon|icon|overlay-icon|apple-touch-icon|\.well-known)(\/|\.|$)/.test(url)) return url;
  return url === '/' ? '/admin' : `/admin${url}`;
}

/** Security headers for every page (the API gets helmet's). No full CSP: the pages load Google sign-in and fonts;
 *  frame-ancestors still stops other sites from embedding /admin or /settings to trick clicks. */
export const PAGE_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "frame-ancestors 'self'",
  'x-frame-options': 'SAMEORIGIN',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=(), payment=()',
};

export function webProxy(target: string) {
  const t = new URL(target);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (OWN.test(req.url)) return next();
    const host = String(req.headers.host ?? '');
    // The admin console must never be indexed.
    if (/^admin\./i.test(host) && req.url === '/robots.txt') {
      res.set(PAGE_HEADERS).type('text/plain').send('User-agent: *\nDisallow: /\n');
      return;
    }
    const headers = { ...req.headers, 'x-forwarded-host': host, 'x-forwarded-proto': 'https' };
    const up = http.request(
      { hostname: t.hostname, port: t.port, method: req.method, path: webPath(host, req.url), headers },
      (r) => {
        const out = { ...r.headers, ...PAGE_HEADERS };
        delete out['x-powered-by'];
        res.writeHead(r.statusCode ?? 502, out);
        r.pipe(res);
      },
    );
    up.on('error', () => {
      if (!res.headersSent) res.status(502).type('text/plain').send('The website is starting. Refresh in a few seconds.');
      else res.end();
    });
    req.pipe(up);
  };
}
