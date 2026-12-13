import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

export const sessionHeader = "x-sgcc-desktop-session";

export async function startLocalServer(handler, port = 0, { cookie = false } = {}) {
  const value = randomBytes(32).toString("hex");
  const secret = Buffer.from(value);
  const server = createServer((req, res) => {
    // WebView cannot inject headers into subresource requests.
    const supplied = cookie
      ? req.headers.cookie?.match(/(?:^|; *)sgcc_session=([^;]+)/)?.[1]
      : req.headers[sessionHeader];
    const candidate = Buffer.from(supplied ?? "");
    if (
      candidate.length !== secret.length ||
      !timingSafeEqual(candidate, secret) ||
      req.headers.host !== `127.0.0.1:${server.address().port}`
    ) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("仅限本机应用访问。");
      return;
    }
    delete req.headers[sessionHeader];
    if (cookie) delete req.headers.cookie;
    handler(req, res);
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", fail);
      ok();
    });
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requestHeaders: { [sessionHeader]: value },
    async close() {
      const closed = new Promise((ok, fail) =>
        server.close((err) => (err ? fail(err) : ok())),
      );
      server.closeAllConnections();
      await closed;
    },
  };
}
