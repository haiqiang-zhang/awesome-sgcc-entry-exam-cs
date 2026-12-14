import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type {
  AssistantMode,
  ChatGPTCatalog,
  ChatGPTSelection,
} from "../shared/types.ts";
import { listChatGPTModels, resolvePlanModel } from "./chatgpt-inference.ts";
import { HttpError } from "./errors.ts";

// Sign in with ChatGPT for open-source clients. Only the browser authorization
// URL leaves this process. Neither backups nor the web API contain credentials.
const issuer = "https://auth.openai.com";
const auth = issuer + "/api/accounts";
const resource = "https://api.openai.com/v1";
const planScope = "chatgpt.tokens.use.direct";
const registration = "dynamic_agent_client";
const random = () => randomBytes(32).toString("base64url");
const publicKeys = createRemoteJWKSet(
  new URL(issuer + "/.well-known/jwks.json"),
);
const expired = () =>
  new HttpError(401, "ChatGPT 登录已失效，请在设置中重新登录。");

interface Tokens {
  access: string;
  refresh: string;
  expires: number;
  scopes: string[];
}
interface Account {
  id: string;
  selection?: ChatGPTSelection;
  clientId: string;
  subject: string;
  email?: string;
  tokens?: Tokens;
  needsConsent?: boolean;
}
interface Store {
  host: string;
  mode: AssistantMode;
  accounts: Account[];
  active?: string;
  welcomed?: boolean;
}
interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
  account?: Account;
  listener: Server;
  timeout: NodeJS.Timeout;
  exchanging: boolean;
}
type ResponseData = Record<string, unknown>;

function unpackTokens(data: ResponseData, previous?: Tokens): Tokens {
  const refresh = data.refresh_token ?? previous?.refresh;
  if (
    typeof data.access_token !== "string" ||
    !data.access_token ||
    typeof refresh !== "string" ||
    !refresh ||
    typeof data.expires_in !== "number" ||
    !(data.expires_in > 0) ||
    String(data.token_type).toLowerCase() !== "bearer"
  )
    throw expired();
  return {
    access: data.access_token,
    refresh,
    expires: Date.now() + data.expires_in * 1000,
    scopes:
      typeof data.scope === "string"
        ? data.scope.split(/\s+/)
        : (previous?.scopes ?? []),
  };
}

function finishPage(res: ServerResponse, success: boolean) {
  // No external content or reflection of OAuth parameters, even on errors.
  res.writeHead(success ? 200 : 400, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>SGCC 刷题</title><body style="max-width:28rem;margin:18vh auto;padding:1.5rem;font:16px/1.65 system-ui">
    <b style="color:#156450">SGCC 刷题</b>
    <h2>${success ? "已连接 ChatGPT" : "未完成授权"}</h2>
    <p>${success ? "可以关闭此页面，返回刷题应用继续。" : "请返回刷题应用查看详情，或重新登录。"}</p></body></html>`);
}

export class ChatGPTSession {
  private readonly dir: string;
  private readonly path: string;
  private store: Store;
  private pending?: Attempt;
  private readonly refreshing = new Map<string, Promise<string>>();
  private catalogLifetime = new AbortController();
  private closed = false;
  private busy = false;
  private error?: string;

  constructor(
    dataDir: string,
    private native: boolean,
    defaultMode: AssistantMode,
    private reset: () => void,
    private keys: JWTVerifyGetKey = publicKeys,
    private http = fetch,
  ) {
    this.dir = join(dataDir, "private");
    this.path = join(this.dir, "chatgpt.json");
    this.store = {
      host: "urn:uuid:" + randomUUID(),
      mode: defaultMode,
      accounts: [],
    };
    if (existsSync(this.path)) {
      try {
        const saved = JSON.parse(readFileSync(this.path, "utf8"));
        if (!Array.isArray(saved.accounts) || typeof saved.host !== "string")
          throw new Error();
        this.store = saved;
      } catch {
        this.error = "无法读取 ChatGPT 登录信息，请重新登录。";
      }
    }
  }

  private save() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temp = this.path + "." + randomUUID();
    try {
      writeFileSync(temp, JSON.stringify(this.store), {
        mode: 0o600,
        flag: "wx",
      });
      renameSync(temp, this.path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  get mode(): AssistantMode {
    return !this.native && this.store.mode === "cli" ? "cli" : "chatgpt";
  }
  private get current() {
    return this.store.accounts.find((a) => a.id === this.store.active);
  }
  get connected() {
    return Boolean(this.current?.tokens?.scopes.includes(planScope));
  }
  get selection(): ChatGPTSelection {
    const saved = this.current?.selection;
    return { model: saved?.model ?? null, effort: saved?.effort ?? null };
  }
  private resetConnection() {
    this.catalogLifetime.abort();
    this.catalogLifetime = new AbortController();
    this.reset();
  }
  async modelCatalog(
    update?: ChatGPTSelection & { account: string },
  ): Promise<ChatGPTCatalog> {
    const current = this.current;
    if (this.mode !== "chatgpt" || !current || !this.connected || this.closed)
      throw new HttpError(403, "请先在设置中连接 ChatGPT Plan。");
    if (this.busy || (update && update.account !== current.id))
      throw new HttpError(409, "账号已切换，请重新加载模型列表。");
    const previous = current.selection;
    const signal = AbortSignal.any([
      this.catalogLifetime.signal,
      AbortSignal.timeout(25_000),
    ]);
    const models = await listChatGPTModels(this, signal);
    if (signal.aborted || current !== this.current || !this.connected)
      throw new HttpError(409, "连接已更改，请重新加载模型列表。");
    if (update) {
      if (previous !== current.selection)
        throw new HttpError(409, "模型设置已更改，请刷新后重试。");
      resolvePlanModel(models, update);
      current.selection = { model: update.model, effort: update.effort };
      try {
        this.save();
      } catch {
        current.selection = previous;
        throw new HttpError(500, "无法保存模型设置，请检查应用数据目录。");
      }
    }
    return { account: current.id, models, selection: this.selection };
  }
  status() {
    return {
      mode: this.mode,
      native: this.native,
      active: this.store.active,
      connected: this.connected,
      accounts: this.store.accounts.map(({ id, email }, index) => ({
        id,
        label: (email || "ChatGPT") + " (" + (index + 1) + ")",
      })),
      authorizing: Boolean(this.pending),
      welcome:
        this.mode === "chatgpt" && this.connected && !this.store.welcomed,
      error: this.error,
    };
  }
  acknowledge() {
    if (this.connected) {
      this.store.welcomed = true;
      this.save();
    }
  }
  select(mode: AssistantMode) {
    if (this.native && mode === "cli")
      throw new HttpError(400, "安装包使用 ChatGPT 登录");
    if (this.busy) throw new HttpError(409, "正在切换账号，请稍候。");
    this.cancel();
    this.resetConnection();
    this.store.mode = mode;
    this.save();
  }

  async start(id?: string) {
    if (this.busy || this.pending)
      throw new HttpError(409, "请先取消正在进行的登录。");
    const account = id
      ? this.store.accounts.find((a) => a.id === id)
      : undefined;
    if (id && !account) throw new HttpError(404, "未找到已保存的账号");
    this.busy = true;
    this.error = undefined;
    const listener = createServer();
    try {
      // Persist the host identifier before the first authorization request.
      this.save();
      await new Promise<void>((resolve, reject) => {
        listener.once("error", reject);
        listener.listen(this.native ? 0 : 1455, "127.0.0.1", () => resolve());
      });
      const address = listener.address();
      if (!address || typeof address === "string" || this.closed)
        throw new Error();
      const redirect = "http://127.0.0.1:" + address.port + "/auth/callback";
      const attempt: Attempt = {
        state: random(),
        nonce: random(),
        verifier: random(),
        account,
        listener,
        redirect,
        exchanging: false,
        timeout: setTimeout(
          () => this.cancel("登录已超时，请重新登录。"),
          10 * 60_000,
        ),
      };
      attempt.timeout.unref();
      this.pending = attempt;
      listener.on("request", (req, res) => {
        const url = new URL(redirect);
        if (
          req.method !== "GET" ||
          req.headers.host !== url.host ||
          !req.url?.startsWith("/auth/callback?") ||
          this.pending !== attempt ||
          attempt.exchanging
        ) {
          return finishPage(res, false);
        }
        const params = new URLSearchParams(
          req.url.slice(req.url.indexOf("?") + 1),
        );
        if (params.get("state") !== attempt.state)
          return finishPage(res, false);
        attempt.exchanging = true;
        void this.complete(attempt, params).then((success) =>
          finishPage(res, success),
        );
      });
      const params = new URLSearchParams({
        client_id: account?.clientId ?? registration,
        ext_agent_host_id: this.store.host,
        response_type: "code",
        redirect_uri: redirect,
        scope:
          "openid profile email offline_access resource.invoke " + planScope,
        resource,
        state: attempt.state,
        nonce: attempt.nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(attempt.verifier)
          .digest("base64url"),
      });
      if (!account) params.set("agent_name_hint", "SGCC 刷题");
      else if (
        account.needsConsent ||
        (account.tokens && !account.tokens.scopes.includes(planScope))
      )
        params.set("prompt", "consent");
      return auth + "/authorize?" + params;
    } catch (err) {
      listener.close();
      if ((err as NodeJS.ErrnoException).code === "EADDRINUSE")
        throw new HttpError(
          409,
          "登录回调端口 1455 已被占用，请关闭其他登录窗口后重试。",
        );
      throw new HttpError(500, "无法准备登录，请检查应用数据目录和本机网络。");
    } finally {
      this.busy = false;
    }
  }

  private async exchange(fields: Record<string, string>) {
    const response = await this.http(auth + "/oauth/token", {
      method: "POST",
      body: new URLSearchParams({ ...fields, resource }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json()) as ResponseData;
    if (!response.ok) {
      const code =
        typeof data.error === "string"
          ? data.error
          : (data.error as ResponseData | undefined)?.code;
      if (
        response.status < 500 &&
        typeof code === "string" &&
        [
          "invalid_grant",
          "invalid_refresh_token",
          "token_expired",
          "refresh_token_expired",
          "refresh_token_invalidated",
          "refresh_token_reused",
        ].includes(code)
      )
        throw expired();
      throw new HttpError(502, "ChatGPT 授权失败，请重新登录。");
    }
    return data;
  }

  private async complete(attempt: Attempt, params: URLSearchParams) {
    try {
      const code = params.get("code");
      if (params.has("error") || !code)
        throw new HttpError(
          400,
          "未获得 ChatGPT 授权。可以重新登录或稍后再设置。",
        );
      const account = attempt.account;
      const clientId = params.get("client_id") ?? account?.clientId;
      if (
        !clientId ||
        clientId === registration ||
        (account && account.clientId !== clientId)
      )
        throw expired();
      const result = await this.exchange({
        grant_type: "authorization_code",
        client_id: clientId,
        redirect_uri: attempt.redirect,
        code,
        code_verifier: attempt.verifier,
      });
      if (typeof result.id_token !== "string") throw expired();
      const { payload } = await jwtVerify(result.id_token, this.keys, {
        algorithms: ["RS256"],
        issuer,
        audience: clientId,
        requiredClaims: ["exp", "sub", "nonce"],
      });
      if (
        !payload.sub ||
        payload.nonce !== attempt.nonce ||
        (account && account.subject !== payload.sub)
      )
        throw expired();
      // No ID token is needed after verification. Returning accounts use the
      // registered client and the provider's account picker.
      const needsConsent =
        typeof result.scope !== "string" ||
        !result.scope.split(/\s+/).includes(planScope);
      const tokens =
        needsConsent && !result.refresh_token
          ? undefined
          : unpackTokens(result);
      if (this.pending !== attempt) return false;
      const saved = this.store.accounts.find((a) => a.clientId === clientId);
      if (saved && saved.subject !== payload.sub) throw expired();
      const next = {
        id: saved?.id ?? randomUUID(),
        subject: payload.sub,
        clientId,
        tokens,
        needsConsent,
        email: typeof payload.email === "string" ? payload.email : undefined,
      };
      this.resetConnection();
      if (saved) Object.assign(saved, next);
      else this.store.accounts.push(next);
      this.store.active = next.id;
      this.store.mode = "chatgpt";
      this.save();
      this.cancel(
        this.connected
          ? undefined
          : "已登录，但尚未授权使用 ChatGPT 套餐，请重新授权。",
      );
      return this.connected;
    } catch (err) {
      if (this.pending === attempt)
        this.cancel(
          err instanceof HttpError
            ? err.message
            : "未能验证 ChatGPT 登录，请检查网络和系统时间后重试。",
        );
      return false;
    }
  }

  cancel(message?: string) {
    if (this.pending) {
      clearTimeout(this.pending.timeout);
      this.pending.listener.close();
      this.pending = undefined;
    }
    this.error = message;
  }

  async accessToken(forceRefresh = false): Promise<string> {
    const current = this.current;
    const tokens = current?.tokens;
    if (
      this.mode !== "chatgpt" ||
      !this.connected ||
      !current ||
      !tokens ||
      this.closed ||
      this.busy
    )
      throw expired();
    if (!forceRefresh && tokens.expires > Date.now() + 60_000)
      return tokens.access;
    const pending = this.refreshing.get(current.id);
    if (pending) return pending;
    const request = this.exchange({
      grant_type: "refresh_token",
      client_id: current.clientId,
      refresh_token: tokens.refresh,
    })
      .then((response) => {
        if (current.tokens !== tokens || this.closed) throw expired();
        current.tokens = unpackTokens(response, tokens);
        this.save();
        if (this.current !== current || !this.connected) throw expired();
        return current.tokens.access;
      })
      .catch((err) => {
        if (
          err instanceof HttpError &&
          err.status === 401 &&
          current.tokens === tokens &&
          !this.closed
        ) {
          delete current.tokens;
          this.save();
        }
        if (err instanceof HttpError) throw err;
        throw new HttpError(503, "无法续期 ChatGPT 登录，请检查网络后重试。");
      })
      .finally(() => {
        this.refreshing.delete(current.id);
      });
    this.refreshing.set(current.id, request);
    return request;
  }

  async logout() {
    if (this.busy) throw new HttpError(409, "正在切换账号，请稍候。");
    this.busy = true;
    this.cancel();
    this.resetConnection();
    try {
      const current = this.current;
      if (!current) return;
      // Keep the registration, never the renewable session.
      await this.refreshing.get(current.id)?.catch(() => {});
      const refresh = current.tokens?.refresh;
      delete current.tokens;
      delete this.store.active;
      this.save();
      if (!refresh) return;
      for (let count = 0; count < 2; count++) {
        try {
          const result = await this.http(auth + "/oauth/revoke", {
            method: "POST",
            signal: AbortSignal.timeout(4000),
            redirect: "error",
            body: new URLSearchParams({
              token: refresh,
              token_type_hint: "refresh_token",
              client_id: current.clientId,
            }),
          });
          if (result.status === 200) return;
          if (result.status < 500) break;
        } catch {
          /* An offline user must still be able to sign out locally. */
        }
        if (!count) await new Promise((resolve) => setTimeout(resolve, 400));
      }
      this.error =
        "已在本机退出，未能确认远端撤销。可在 ChatGPT 设置中断开连接。";
    } finally {
      this.busy = false;
    }
  }
  close() {
    this.closed = true;
    this.catalogLifetime.abort();
    this.cancel();
  }
}
