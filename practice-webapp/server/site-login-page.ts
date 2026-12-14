import { loadLoginArt } from "./site-login-art.ts";

declare const __LOGIN_ART__: ReturnType<typeof loadLoginArt>;

// Keep sign-in independent of the protected app bundle and the PWA cache.
export function siteLoginPage(nonce: string): string {
  const art =
    typeof __LOGIN_ART__ === "undefined" ? loadLoginArt() : __LOGIN_ART__;
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#eff8f4">
  <meta name="color-scheme" content="light">
  <title>登录 SGCC 刷题</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box }
    [hidden] { display: none !important }
    body {
      margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center;
      padding: max(24px, env(safe-area-inset-top)) max(24px, env(safe-area-inset-right))
        max(24px, env(safe-area-inset-bottom)) max(24px, env(safe-area-inset-left));
      background: #f4f7f6; color: #162b25;
      font: 14px/1.5 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    main {
      display: grid; grid-template-columns: 40% minmax(0, 1fr);
      width: min(100%, 870px); min-width: 0; min-height: 450px;
      overflow: hidden; background: white; border-radius: 24px;
      box-shadow: 0 0 0 1px #244b3a0a, 0 24px 64px -22px #123d2d29;
    }
    header {
      position: relative; isolation: isolate; overflow: hidden; padding: 36px;
      background: linear-gradient(#eff8f4, #daeee5); color: #124f3f;
    }
    .brand { display: flex; align-items: center; gap: 9px; font-size: 18px; font-weight: 650; letter-spacing: -.03em }
    .brand svg { display: block; width: 34px; height: 34px; margin-left: -3px }
    .exam { margin: 39px 0 0; font-size: 34px; font-weight: 650; line-height: 1.3 }
    .exam span { display: block; margin-top: 5px; font-size: 20px; font-weight: 500 }
    .landscape { position: absolute; z-index: -1; right: 0; bottom: 0; width: 200%; pointer-events: none }
    .landscape svg { display: block; width: 100%; height: auto }
    form { min-width: 0; align-self: center; padding: 44px clamp(32px, 5vw, 60px) }
    h1 { margin: 0 0 32px; font-size: 28px; font-weight: 650; letter-spacing: -.035em; line-height: 1.35 }
    label { display: block; margin-bottom: 8px; font-weight: 550 }
    .password { display: flex; align-items: center; position: relative; color: #577068 }
    .lock { position: absolute; left: 15px; pointer-events: none }
    input, button { height: 48px; border-radius: 10px; font: inherit; font-size: 16px; color: inherit }
    input {
      width: 100%; min-width: 0; padding: 0 48px 0 43px; color: #162b25;
      background: white; border: 1px solid #c5d3ce;
    }
    input::placeholder { color: #63766e; font-size: 15px; opacity: 1 }
    input:focus { outline: 3px solid #1564501a; border-color: #19826a }
    input[aria-invalid="true"] { border-color: #b4232c; outline-color: #b4232c17 }
    button {
      display: flex; justify-content: center; align-items: center; padding: 0; border: 0;
      background: transparent; cursor: pointer; -webkit-tap-highlight-color: transparent;
    }
    button:focus-visible { outline: 2px solid #156450; outline-offset: 2px }
    #visibility { position: absolute; right: 2px; width: 44px; height: 44px }
    #visibility:hover { color: #124f3f; background: #eff8f4 }
    #login-status { margin: 0; padding: 6px 0; min-height: 32px; font-size: 13px; color: #b4232c; overflow-wrap: anywhere }
    #submit { width: 100%; gap: 9px; background: #156450; color: white; font-weight: 600 }
    #submit:hover { background: #0c4d3c }
    #submit:disabled { opacity: .7; cursor: wait }
    #submit:disabled svg { display: none }
    .remember { margin: 18px 0 0; text-align: center; color: #5d716a; font-size: 13px }
    @media (max-width: 700px) {
      body, main { display: block; padding: 0; background: white; border-radius: 0; box-shadow: none }
      header {
        padding: calc(env(safe-area-inset-top) + 32px) max(22px, env(safe-area-inset-right))
          48px max(22px, env(safe-area-inset-left));
      }
      .exam { margin-top: 42px; font-size: 29px }
      .exam span { font-size: 16px }
      .landscape { width: min(96%, 500px) }
      form {
        max-width: 480px; margin: auto;
        padding: 48px max(22px, env(safe-area-inset-right))
          max(24px, env(safe-area-inset-bottom)) max(22px, env(safe-area-inset-left));
      }
      h1 { margin-bottom: 28px; font-size: 27px }
    }
    @media (max-width: 700px) and (max-height: 690px) {
      header { padding-block: calc(env(safe-area-inset-top) + 20px) 26px }
      .exam { margin-top: 22px; font-size: 25px }
      .landscape { width: min(90%, 400px) }
      form { padding-top: 28px }
      h1 { margin-bottom: 20px; font-size: 24px }
    }
    @media (min-width: 580px) and (max-height: 500px) {
      body {
        display: grid; background: #f4f7f6;
        padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right))
          max(12px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
      }
      main { display: grid; min-height: 0; border-radius: 18px }
      header { padding: 22px }
      .exam { margin-top: 18px; font-size: 25px }
      .exam span { font-size: 16px }
      .landscape { width: min(200%, 520px) }
      form { width: 100%; padding: 24px clamp(24px, 4vw, 44px) }
      h1 { font-size: 24px; margin-bottom: 18px }
      .remember { margin-top: 12px }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <div class="brand"><span aria-hidden="true">${art.logo}</span>SGCC 刷题</div>
      <p class="exam">国家电网<span>计算机类招聘考试</span></p>
      <div class="landscape" aria-hidden="true">${art.landscape}</div>
    </header>
    <form id="login-form" method="post" action="/api/auth/login" aria-labelledby="login-title">
      <h1 id="login-title">欢迎回来</h1>
      <label for="password">访问密码</label>
      <div class="password">
        <svg class="lock" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <rect x="4" y="10" width="16" height="12" rx="2.5"/>
          <path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v2" stroke-linecap="round"/>
        </svg>
        <input type="password" id="password" name="password" autocomplete="current-password"
          placeholder="请输入密码" autocapitalize="none" spellcheck="false" maxlength="1024"
          required aria-describedby="login-status">
        <button id="visibility" type="button" aria-label="显示密码" aria-controls="password" aria-pressed="false">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/>
            <circle cx="12" cy="12" r="3"/>
            <path id="visibility-slash" d="m4 4 16 16" hidden/>
          </svg>
        </button>
      </div>
      <p id="login-status" role="alert"></p>
      <button type="submit" id="submit" disabled>
        <span>登录</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 12h14m-7-7 7 7-7 7"/>
        </svg>
      </button>
      <p class="remember">此设备将保持登录状态</p>
      <noscript>请启用 JavaScript 后重新打开登录页。</noscript>
    </form>
  </main>
  <script nonce="${nonce}">
    const form = document.getElementById('login-form');
    const password = document.getElementById('password');
    const error = document.getElementById('login-status');
    const button = document.getElementById('submit');
    const label = button.querySelector('span');
    const visibility = document.getElementById('visibility');
    const slash = document.getElementById('visibility-slash');
    button.disabled = false;
    visibility.addEventListener('click', () => {
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      visibility.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
      visibility.setAttribute('aria-pressed', String(visible));
      slash.toggleAttribute('hidden', !visible);
    });
    password.addEventListener('input', () => {
      password.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      form.setAttribute('aria-busy', 'true');
      label.textContent = '正在登录…';
      error.textContent = '';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: password.value }),
          signal: controller.signal,
        });
        const result = await response.json();
        if (response.ok && result.ok === true) {
          location.replace('/' + (location.hash.startsWith('#/') ? location.hash : ''));
          return;
        }
        error.textContent = result.error || '登录失败，请重试。';
        if (response.status === 401) {
          password.setAttribute('aria-invalid', 'true');
          password.focus();
          password.select();
        }
      } catch {
        error.textContent = '暂时无法连接服务器，请稍后重试。';
      } finally {
        clearTimeout(timer);
        button.disabled = false;
        form.removeAttribute('aria-busy');
        label.textContent = '登录';
      }
    });
  </script>
</body>
</html>`;
}
