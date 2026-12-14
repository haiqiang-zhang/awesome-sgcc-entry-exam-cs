// Keep sign-in independent of the protected app bundle and the PWA cache.
export function siteLoginPage(nonce: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#f4f7f6">
  <title>登录 SGCC 刷题</title>
  <style nonce="${nonce}">
    * { box-sizing: border-box }
    body {
      margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center;
      padding: max(20px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right))
        max(20px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
      background: #f4f7f6; color: #162b25;
      font: 14px/1.5 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    main {
      width: min(100%, 390px); min-width: 0; padding: clamp(24px, 6vw, 40px);
      background: white; border-radius: 24px;
      box-shadow: 0 0 0 1px #244b3a0a, 0 24px 64px -22px #123d2d29;
    }
    svg { display: block; margin: 0 auto }
    h1 { text-align: center; margin: 10px 0 28px; font-size: 24px; font-weight: 650 }
    label { font-weight: 550 }
    input, button {
      width: 100%; height: 46px; border-radius: 10px;
      font: inherit; font-size: 16px; color: inherit;
    }
    input { margin-top: 7px; padding: 0 12px; border: 1px solid #c5d3ce }
    input[aria-invalid="true"] { border-color: #b4232c }
    :focus-visible { outline: 2px solid #156450; outline-offset: 2px }
    p { margin: 6px 0; min-height: 1.5em; color: #b4232c; overflow-wrap: anywhere }
    button { background: #156450; border: 0; color: white; font-weight: 600; cursor: pointer }
    button:hover { background: #124f3f }
    button:disabled { opacity: .7; cursor: wait }
  </style>
</head>
<body>
  <main>
    <svg aria-hidden="true" width="56" height="56" viewBox="0 0 96 96" fill="#19644f">
      <rect x="8" y="8" width="24" height="24" rx="6"/>
      <rect x="36" y="8" width="52" height="24" rx="6"/>
      <rect x="8" y="36" width="24" height="52" rx="6"/>
      <rect x="64" y="36" width="24" height="24" rx="6"/>
      <rect x="36" y="64" width="52" height="24" rx="6"/>
      <rect x="36" y="36" width="24" height="24" rx="6" fill="#83bba5"/>
    </svg>
    <h1>登录 SGCC 刷题</h1>
    <form method="post" action="/api/auth/login">
      <label for="password">访问密码</label>
      <input type="password" id="password" name="password" autocomplete="current-password"
        required aria-describedby="error">
      <p id="error" role="alert"></p>
      <button type="submit" disabled>登录</button>
      <noscript>请启用 JavaScript 后重新打开登录页。</noscript>
    </form>
  </main>
  <script nonce="${nonce}">
    const form = document.querySelector('form');
    const password = document.getElementById('password');
    const error = document.getElementById('error');
    const button = document.querySelector('button');
    button.disabled = false;
    password.addEventListener('input', () => {
      password.removeAttribute('aria-invalid');
      error.textContent = '';
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = '正在登录…';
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
        button.textContent = '登录';
      }
    });
  </script>
</body>
</html>`;
}
