import assert from "node:assert/strict";
import { request } from "node:http";
import { test } from "node:test";
import { sessionHeader, startLocalServer } from "./local-server.mjs";

test("only allow the desktop session on the loopback listener", async () => {
  const local = await startLocalServer((req, res) => {
    assert.equal(req.headers[sessionHeader], undefined);
    res.end("ok");
  });
  try {
    const address = new URL(local.origin);
    const call = (headers = {}) =>
      new Promise((resolve, reject) => {
        const req = request(address, { headers }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.once("error", reject);
        req.end();
      });
    assert.equal(address.hostname, "127.0.0.1");
    assert.equal(await call(), 403);
    assert.equal(await call({ [sessionHeader]: "bad" }), 403);
    assert.equal(
      await call({ ...local.requestHeaders, Host: "outside.example" }),
      403,
    );
    assert.equal(await call(local.requestHeaders), 200);
  } finally {
    await local.close();
  }
});
