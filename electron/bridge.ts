// Sign-in hand-off: after "Sign in with Google" on overlayai.dev, the browser lands on 127.0.0.1 with a single-use
// code (see account.ts). Plain Node (no Electron imports) so tests can run it directly.
//
// Only requests to 127.0.0.1/localhost on this port (blocks DNS-rebinding), never from a web page's origin.
import http from "node:http";

export const BRIDGE_PORT = 17321;

const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:16px/1.5 -apple-system,system-ui,sans-serif;background:#F5F6F8;color:#12151C;display:grid;place-items:center;min-height:90vh;margin:0">
<div style="background:#fff;border:1px solid #E0E3E9;border-radius:14px;padding:28px 32px;max-width:420px;text-align:center"><h1 style="font-size:21px;margin:0 0 8px">${title}</h1><p style="color:#5B6170;margin:0">${text}</p></div>`;

export function startBridge(opts: {
  /** Resolves with an error message, or "" when signed in. */
  onAuth: (state: string, code: string) => Promise<string>;
  port?: number;
  onError?: (e: Error) => void;
}): http.Server {
  const port = opts.port ?? BRIDGE_PORT;
  const html = (res: http.ServerResponse, code: number, title: string, text: string) => {
    res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" });
    res.end(page(title, text));
  };
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host ?? "");
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return html(res, 403, "Not allowed", "Bad host.");
    if (req.headers.origin) return html(res, 403, "Not allowed", "Web pages can't use this.");
    // No key: the random state the app made for this sign-in is the check, and the code is single-use and only
    // works with the server.
    if (req.method === "GET" && req.url?.startsWith("/auth?")) {
      const q = new URL(req.url, "http://127.0.0.1").searchParams;
      opts.onAuth(q.get("state") ?? "", q.get("code") ?? "").then(
        err => err ? html(res, 400, "Sign-in didn't finish", err) : html(res, 200, "You're signed in", "Overlay is connected to your account. You can close this tab."),
        () => html(res, 500, "Sign-in didn't finish", "Something went wrong. Try again from Overlay → General."),
      );
      return;
    }
    html(res, 404, "Not found", "");
  });
  server.on("error", e => opts.onError?.(e));
  server.listen(port, "127.0.0.1");
  return server;
}
