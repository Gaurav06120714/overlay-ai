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

export function webProxy(target: string) {
  const t = new URL(target);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (OWN.test(req.url)) return next();
    const headers = { ...req.headers, 'x-forwarded-host': req.headers.host ?? '', 'x-forwarded-proto': 'https' };
    const up = http.request(
      { hostname: t.hostname, port: t.port, method: req.method, path: webPath(String(req.headers.host ?? ''), req.url), headers },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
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
