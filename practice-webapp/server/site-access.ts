import { randomBytes, timingSafeEqual } from "node:crypto";
import express, { type Express, type Request } from "express";
import { HttpError } from "./errors.ts";
import { siteLoginPage } from "./site-login-page.ts";
import { passwordVerifier } from "./site-password.ts";

const loopbackAddress = (ip: string | undefined) =>
  ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";

export function isLoopback(req: Request): boolean {
  if (
    !loopbackAddress(req.socket.remoteAddress) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(req.hostname)
  )
    return false;
  const forwarded = req.get("x-forwarded-for");
  return (
    !req.get("forwarded") &&
    (!req.get("x-forwarded-host") ||
      req.get("x-forwarded-host") === req.get("host")) &&
    (!req.get("x-forwarded-proto") || !!forwarded) &&
    (!forwarded ||
      forwarded.split(",").every((ip) => loopbackAddress(ip.trim())))
  );
}

// Only the local TLS terminator can assert HTTPS. It must preserve the public Host.
function https(req: Request) {
  return (
    req.secure ||
    (loopbackAddress(req.socket.remoteAddress) &&
      req.get("x-forwarded-proto") === "https")
  );
}

const cookieName = (req: Request) =>
  https(req) ? "__Host-sgcc-session" : "sgcc-local-session";

function cookieToken(req: Request) {
  const prefix = cookieName(req) + "=";
  const values = req
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .filter((v) => v.startsWith(prefix));
  return values?.length === 1 ? values[0].slice(prefix.length) : "";
}

const cookieOptions = (req: Request) => ({
  httpOnly: true,
  secure: https(req),
  sameSite: "lax" as const,
  path: "/",
});

const lifetime = 30 * 24 * 60 * 60 * 1000;
const signIn = "/api/auth/sign-in";

// Mount before any app routes, body parsers, content or static files.
// All requests that get past this boundary can use the configured AI.
export function mountSiteAccess(
  app: Express,
  dataDir: string,
  native: boolean,
  proxyKey?: string,
) {
  const verify = native ? null : passwordVerifier(dataDir);
  if (
    proxyKey !== undefined &&
    (native || verify || !/^[0-9a-f]{64}$/.test(proxyKey))
  )
    throw new Error("反向代理验证密钥无效，或与本地密码配置冲突。");
  const mode = proxyKey ? "proxy" : verify ? "password" : null;

  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("X-Frame-Options", "DENY");
    res.set("Referrer-Policy", "same-origin");
    if (mode || req.path.startsWith("/api/"))
      res.set("Cache-Control", "no-store");

    if (!mode) {
      if (!isLoopback(req))
        throw new HttpError(403, "远程访问需先在服务器设置访问密码。");
      res.set("X-SGCC-Offline", "1");
    } else if (!https(req) && !isLoopback(req)) {
      throw new HttpError(403, "请通过 HTTPS 访问此站点。");
    }

    // Even a GET can request an AI recommendation or refresh a model list.
    const ai = /^\/api\/(?:codex|practice\/recommendation)(?:\/|$)/i.test(
      req.path,
    );
    if (ai || !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.get("origin");
      const expected = (https(req) ? "https://" : "http://") + req.get("host");
      if (
        (origin && origin !== expected) ||
        ["cross-site", "same-site"].includes(req.get("sec-fetch-site") ?? "")
      )
        throw new HttpError(403, "请从刷题网站内发起请求。");
    }
    next();
  });

  if (!mode) return null;
  const sessions = new Map<string, number>();
  if (proxyKey) {
    // A separate sign-in gateway owns sessions in this mode. Never trust a
    // forwarded IP, a boolean "authenticated" header or a remote peer as proof.
    const expected = Buffer.from(proxyKey);
    app.use((req, _res, next) => {
      const proof = Buffer.from(req.get("x-sgcc-proxy-key") ?? "");
      if (
        !loopbackAddress(req.socket.remoteAddress) ||
        !https(req) ||
        proof.length !== expected.length ||
        !timingSafeEqual(expected, proof)
      )
        throw new HttpError(403, "需要通过站点登录验证。");
      next();
    });
  } else if (verify) {
    // This is a single-user site. Bound concurrent scrypt memory and limit
    // guesses across all clients without trusting a client-provided IP.
    let checking = false;
    let failures: number[] = [];
    app.get([signIn, "/auth/login"], (_req, res) => {
      const nonce = randomBytes(18).toString("base64");
      res.set(
        "Content-Security-Policy",
        [
          "default-src 'none'",
          "connect-src 'self'",
          "form-action 'self'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "script-src 'nonce-" + nonce + "'",
          "style-src 'nonce-" + nonce + "'",
        ].join("; "),
      );
      res.type("html").send(siteLoginPage(nonce));
    });
    app.post(
      "/api/auth/login",
      express.json({ limit: "8kb" }),
      async (req, res) => {
        const password = req.body?.password;
        if (typeof password !== "string" || password.length > 1024)
          throw new HttpError(400, "请输入访问密码。");
        failures = failures.filter((time) => time > Date.now() - 60_000);
        if (checking || failures.length >= 5) {
          res.set("Retry-After", checking ? "1" : "60");
          throw new HttpError(429, "登录尝试过于频繁，请稍后再试。");
        }
        checking = true;
        try {
          if (!(await verify(password))) {
            failures.push(Date.now());
            throw new HttpError(401, "访问密码不正确。");
          }
        } finally {
          checking = false;
        }
        failures = [];
        const token = randomBytes(32).toString("base64url");
        sessions.delete(cookieToken(req));
        for (const [id, expires] of sessions)
          if (expires <= Date.now() || sessions.size >= 64) sessions.delete(id);
        sessions.set(token, Date.now() + lifetime);
        res.cookie(cookieName(req), token, {
          ...cookieOptions(req),
          maxAge: lifetime,
        });
        res.json({ ok: true });
      },
    );

    app.use((req, res, next) => {
      const id = cookieToken(req);
      if ((sessions.get(id) ?? 0) > Date.now()) return next();
      sessions.delete(id);
      if (
        ["GET", "HEAD"].includes(req.method) &&
        !req.path.startsWith("/api/") &&
        req.get("accept")?.includes("text/html")
      ) {
        res.redirect(303, signIn);
        return;
      }
      res.set("X-SGCC-Login-Required", "1");
      res.status(401).json({ error: "请先登录刷题站点。" });
    });
  }

  app.get("/api/auth/session", (_req, res) => res.status(204).end());
  app.post("/api/auth/logout", (req, res) => {
    sessions.delete(cookieToken(req));
    res.clearCookie(cookieName(req), cookieOptions(req));
    res.json({ ok: true });
  });
  return mode;
}
