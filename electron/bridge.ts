// Browser bridge: the Overlay browser extension sends the coding problem open in a tab (or text you selected)
// to the app over 127.0.0.1. Plain Node (no Electron imports) so tests can run it directly.
//
// Who can talk to it: only requests to 127.0.0.1/localhost on this port (blocks DNS-rebinding), only from no origin or
// a browser-extension origin (a web page always sends its own https origin), and only with the pairing key the
// user copied from Overlay. No CORS headers are sent, so a web page can never read a response either.
import http from "node:http";
import crypto from "node:crypto";

export const BRIDGE_PORT = 17321;
const MAX_BODY = 256 * 1024;

export interface Problem { source: string; url: string; title: string; statement: string; code: string; language: string; at: number }

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");

/** Validates what the extension sent. Returns null when there's nothing usable. */
export function cleanProblem(x: unknown): Problem | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const url = str(o.url, 500);
  const p: Problem = {
    source: str(o.source, 40) || "Browser",
    url: /^https?:\/\//.test(url) ? url : "",
    title: str(o.title, 300),
    statement: str(o.statement, 20_000),
    code: str(o.code, 20_000),
    language: str(o.language, 40),
    at: Date.now(),
  };
  return p.statement || p.title || p.code ? p : null;
}

/** The problem as text for the AI (put before the conversation). */
export function problemContext(p: Problem): string {
  const parts = [`The coding problem open in the user's browser${p.source ? ` (${p.source})` : ""}:`];
  if (p.title) parts.push(`# ${p.title}`);
  if (p.statement) parts.push(p.statement);
  if (p.code) parts.push(`The user's code so far${p.language ? ` (${p.language})` : ""}:\n\`\`\`\n${p.code}\n\`\`\``);
  return parts.join("\n\n");
}

function keyMatches(given: unknown, key: string): boolean {
  if (typeof given !== "string" || !key) return false;
  const a = Buffer.from(given), b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:16px/1.5 -apple-system,system-ui,sans-serif;background:#F5F6F8;color:#12151C;display:grid;place-items:center;min-height:90vh;margin:0">
<div style="background:#fff;border:1px solid #E0E3E9;border-radius:14px;padding:28px 32px;max-width:420px;text-align:center"><h1 style="font-size:21px;margin:0 0 8px">${title}</h1><p style="color:#5B6170;margin:0">${text}</p></div>`;

export function startBridge(opts: {
  key: () => string;
  onProblem: (p: Problem) => void;
  /** Sign-in handoff from overlayai.dev/app-login: resolves with an error message, or "" when signed in. */
  onAuth?: (state: string, code: string) => Promise<string>;
  info: () => Record<string, unknown>;
  port?: number;
  onError?: (e: Error) => void;
}): http.Server {
  const port = opts.port ?? BRIDGE_PORT;
  const send = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host ?? "");
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: "bad host" });
    const origin = req.headers.origin;
    if (origin && !/^(chrome|moz|safari-web)-extension:\/\//.test(origin)) return send(res, 403, { error: "web pages can't use this" });

    // The browser lands here after the user confirms the sign-in on overlayai.dev. No pairing key: the random state
    // the app made for this sign-in is the check, and the code is single-use and only works with the server.
    if (req.method === "GET" && req.url?.startsWith("/auth?") && opts.onAuth) {
      const q = new URL(req.url, "http://127.0.0.1").searchParams;
      const html = (code: number, title: string, text: string) => {
        res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" });
        res.end(page(title, text));
      };
      opts.onAuth(q.get("state") ?? "", q.get("code") ?? "").then(
        err => err ? html(400, "Sign-in didn't finish", err) : html(200, "You're signed in", "Overlay is connected to your account. You can close this tab."),
        () => html(500, "Sign-in didn't finish", "Something went wrong. Try again from Overlay → General."),
      );
      return;
    }

    if (!keyMatches(req.headers["x-overlay-key"], opts.key())) return send(res, 401, { error: "wrong key" });

    if (req.method === "GET" && req.url === "/ping") return send(res, 200, { app: "Overlay", ...opts.info() });
    if (req.method === "POST" && req.url === "/problem") {
      let size = 0; const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => {
        if (res.headersSent) return; // already refused: drop the rest
        size += c.length;
        if (size > MAX_BODY) { chunks.length = 0; return send(res, 413, { error: "too large" }); }
        chunks.push(c);
      });
      req.on("end", () => {
        if (res.headersSent) return;
        let body: unknown;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { error: "not JSON" }); }
        const p = cleanProblem(body);
        if (!p) return send(res, 400, { error: "nothing to send" });
        opts.onProblem(p);
        send(res, 200, { ok: true });
      });
      return;
    }
    send(res, 404, { error: "not found" });
  });
  server.on("error", e => opts.onError?.(e));
  server.listen(port, "127.0.0.1");
  return server;
}
