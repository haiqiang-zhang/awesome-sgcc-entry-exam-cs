<p align="center">
  <img src="public/grid-logo.svg" width="84" height="84" alt="SGCC 刷题 WebApp 标志">
</p>

<h1 align="center">SGCC 刷题 WebApp</h1>

<p align="center">
  面向国家电网计算机类招聘考试的刷题工具，提供 Windows、macOS 和 Android 客户端，也可通过网页或 PWA 使用。<br>
  收录 <strong>373</strong> 道历年真题（考生回忆版）、<strong>16,567</strong> 道精选<a href="#题库范围">专业科目日常练习题</a>和 <strong>27</strong> 套模拟练习卷。
</p>

<p align="center">
  <a href="docs/screenshots/review.png"><img src="docs/screenshots/review.png" width="76%" alt="桌面端学习总览，查看进度和正确率，继续上次练习"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="21%" alt="手机端学习总览和快捷菜单"></a>
</p>
<p align="center">
  <a href="docs/screenshots/question-bank.png"><img src="docs/screenshots/question-bank.png" width="32%" alt="按科目、章节、题型和作答状态筛选题目"></a>
  <a href="docs/screenshots/practice.png"><img src="docs/screenshots/practice.png" width="32%" alt="练习时收藏题目、记录解题思路"></a>
  <a href="docs/screenshots/analytics.png"><img src="docs/screenshots/analytics.png" width="32%" alt="对比历次模考的总分和各科正确率"></a>
</p>

<p align="center"><sub>点击截图查看大图。图中题数和学习记录仅作示例。</sub></p>

## 如何安装

> [!TIP]
> **让 AI 帮你安装**<br>
> 把下面的指令复制给 Codex、Claude Code、DSH 等工具即可。
>
> ```text
> 请在本机安装并启动 SGCC 刷题 WebApp。
> 仓库地址 https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs
> 确保已安装 Node.js 24 或更高版本。
> 下载仓库，在 practice-webapp 目录运行 npm start。
> 等题库加载完成，验证网页可以打开，告诉我访问地址和下次启动的方法。
> ```

### 直接下载安装包

打开 [最新版本](https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs/releases/latest)，在 **Assets** 中选择适合自己设备的文件。安装包自带题库，首次打开时也能离线使用，无需安装 Node.js。

| 设备 | 文件名结尾 |
| --- | --- |
| Mac，Apple 芯片（M 系列） | `macOS-arm64.dmg` |
| Mac，Intel 处理器 | `macOS-x64.dmg` |
| Windows 64 位 | `Windows-x64.exe` |
| Android 8.0 及以上（ARM64 或 x86_64） | `.apk` |

Mac 用户可以在「关于本机」里查看芯片型号。macOS 版未经 Apple 公证，Windows 版没有发布者证书，系统可能会提示无法验证开发者身份。

Android 版使用固定的发布签名。更新时直接打开新版 APK，选择「更新」即可保留本机学习记录。

### 在自己的电脑上运行网页版

1. 安装 [Node.js 24 或更高版本](https://nodejs.org/)。
2. [下载项目 ZIP](https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs/archive/refs/heads/main.zip)，解压后打开 `practice-webapp` 文件夹。
3. Windows 双击 `启动.cmd`，macOS 双击 `启动.command`。Linux 用户或双击无法启动时，在该文件夹打开终端，运行以下命令。

```sh
npm start
```

首次启动需要联网。程序会自动安装依赖、构建应用并创建空的学习数据库。看到「题库已就绪」后，打开 **[http://127.0.0.1:4318](http://127.0.0.1:4318)**。

使用时保持终端打开。按 `Ctrl+C` 停止，下次重复第 3 步即可继续练习。

### 在 Linux 服务器上运行

**全平台可以同步学习进度。**

**用域名访问时，先设置站点密码。** 这是个人刷题站，所有登录设备共用一份学习记录和已连接的 AI 账号。请勿与他人共享密码。只在自己电脑上刷题或使用离线安装包时，无需设置站点密码。

在服务器上安装 Git 和 [Node.js 24 或更高版本](https://nodejs.org/)，然后运行以下命令。按提示输入两次密码，至少 12 个字符。

```sh
git clone --depth 1 https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs.git
cd awesome-sgcc-entry-exam-cs/practice-webapp
npm run set-password
nohup npm start > practice.log 2>&1 &
```

用 `tail -f practice.log` 查看启动进度。应用默认监听 `127.0.0.1:4318`，未设置密码时仅允许本机访问。

将域名指向服务器，用同一台机器上的 HTTPS 反向代理转发到应用。以 Caddy 为例，把下面的域名换成自己的，加入 Caddyfile 后重载 Caddy。无需将应用的 4318 端口开放到公网。

```caddyfile
study.example.com {
    reverse_proxy 127.0.0.1:4318
}
```

用手机或电脑打开 `https://study.example.com`，输入站点密码。登录后可直接使用服务器上已连接的 AI 助手。若使用其他反向代理，请保留原始 `Host`，并由代理设置 `X-Forwarded-Proto: https` 和 `X-Forwarded-For`。

没有域名时，也可以在电脑上运行 `ssh -N -L 4318:127.0.0.1:4318 用户名@服务器地址`，保持连接并打开 [http://127.0.0.1:4318](http://127.0.0.1:4318)。

## 题库范围

### 历年真题（考生回忆版）

收录 **373 道**答案已确认的真题，覆盖 2020—2027 年。在「全部题库」中选择带金色星标的「历年真题」，可按专业科目和考试年份、批次筛选。

### 专业科目（7 门）

| 科目 | 练习题数 | 答案已确认 | 答案尚未核实 |
| --- | ---: | ---: | ---: |
| 数据结构 | 2,266 | 2,171 | 95 |
| 操作系统 | 1,873 | 1,818 | 55 |
| 计算机组成原理 | 2,713 | 2,603 | 110 |
| 计算机网络 | 2,480 | 2,348 | 132 |
| 数据库 | 2,097 | 1,981 | 116 |
| 软件设计与开发 | 2,526 | 2,349 | 177 |
| 信息新技术 | 2,612 | 2,289 | 323 |
| **合计** | **16,567** | **15,559** | **1,008** |

如果你只想做能自动判分的题，可以在「随机练习」中开启「仅练习答案已验证」。

### 模拟练习卷

共 27 套模拟练习卷，其中 26 套面向 2027 届，1 套面向 2026 届。

共 3,975 道题，其中 **3,923 道答案已确认**，**52 道答案尚未核实**。

### “答案尚未核实”是什么意思？

这表示题库暂时无法确定这道题的正确答案。比如，题目没有附答案、参考答案与解析互相矛盾，或题干给出的条件不足。这类题会标注「答案待验证」或「答案有争议」。

- **日常练习**时，你可以照常提交答案。系统会保存你的选择，暂不判对错。这次作答不影响正确率，题目也不会因此进入错题本。
- **模拟考试**只按答案已确认的题目计算得分率。例如，一张满分 100 分的试卷里有 2 分的题尚未核实，得分率就按实际得分除以 98 分计算。

## 使用教程

### 首次打开

选好考试日期即可看到倒计时。日期还没确定，可以选「稍后设置」。之后在「设置 → 考试日期」里可以修改日期或清空倒计时。天数按北京时间计算。

### 更新客户端

Windows、macOS 和 Android 客户端启动时会检查 GitHub 上的最新正式版。打开应用期间每 6 小时检查一次。你也可以在「设置 → 应用更新」里手动检查或关闭自动检查。

有新版时，学习总览会显示提示。点「查看更新」就能下载适合当前设备的安装包。下载完成后，应用会验证发布签名和文件完整性，等你确认再安装。

- **Windows** 退出应用后，按安装向导完成更新。
- **macOS** 更新后自动重新打开。如果应用所在目录不可写，按提示将新版拖入「应用程序」并替换旧版。
- **Android** 按系统提示允许安装并选择「更新」。请保留原应用，卸载会删除本机学习记录。

如果设置里还没有「应用更新」，请先从 [GitHub Releases](https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs/releases/latest) 下载带此功能的版本，覆盖安装一次。网页版和 PWA 跟随部署的网站更新。

### 从 Obsidian 打开题目

在题目页点击「复制 Obsidian 格式链接」，粘贴到笔记中。以后点击题号，就能打开刷题客户端并回到这道题。Windows、macOS 和 Android 都支持，目标设备需要安装 v1.3.1 或更高版本。

| 客户端里的操作 | 复制结果示例 |
| --- | --- |
| 复制题目链接 | `sgcc-practice://question/q-000001` |
| 复制 Obsidian 格式链接 | `[q-000001](sgcc-practice://question/q-000001)` |

旧笔记可以批量更新。把桌面版链接中的 `http://127.0.0.1:4319/#/practice?id=` 或安卓版的 `http://127.0.0.1:4320/#/practice?id=` 替换为 `sgcc-practice://question/`，保留后面的题号。

网页版和 PWA 复制的链接仍会打开原网站。

### 网站登录

在「设置 → 网站登录」中选择「退出网站登录」，即可退出当前浏览器，服务器上保存的学习进度和 AI 连接都会保留。启用密码后，网页和 PWA 需要联网验证身份。内置登录最长保持 30 天，重启服务后需要重新登录。

忘记密码或需要更换密码时，在服务器的 `practice-webapp` 目录重新运行 `npm run set-password` 并重启服务。修改密码不会清空学习记录。

### AI 学习助手（可选）

不连接 AI 也能刷题、参加模考和查看错题。想要 AI 讲解时，可以在首次引导或「设置 → AI 学习助手」中连接账号。

- **ChatGPT Plan** 适用于安装包和网页版。点击 **Continue with ChatGPT**，在系统浏览器中登录并授权使用套餐，完成后返回应用。可用性和额度取决于账号及工作区权限。你可以在 [ChatGPT 设置](https://chatgpt.com/settings/usage) 中管理用量，或在刷题应用的设置中退出登录。
- **Codex CLI** 仅适用于自行部署的网页版。在运行应用的电脑或服务器上安装 Codex，执行 `codex login`，重启应用后选择「Codex CLI」。如果命令不在 PATH 中，可用 `STUDY_CODEX_EXECUTABLE` 指定可执行文件路径。

**在服务器上绑定 ChatGPT Plan** 时，浏览器会将授权结果返回到运行浏览器的电脑。请在这台电脑上运行以下命令，保持连接，再从网站点击 **Continue with ChatGPT**。

```sh
ssh -N -L 1455:127.0.0.1:1455 用户名@服务器地址
```

授权完成后即可关闭这个终端。之后从手机或电脑登录网站，讲题、切换模型和获取 AI 推荐都不需要转发端口。使用服务器上已登录的 Codex CLI 也可以跳过这一步。

登录 ChatGPT Plan 后，在「设置 → AI 学习助手」里选择模型和推理强度（Effort），也可以在讲题前展开「模型与推理强度」调整。应用会按账号自动保存选择，题目讲解和 AI 推荐共用这组设置。

模型列表来自当前账号。切换模型时，推理强度会恢复为该模型的默认值。如果 ChatGPT 没有返回可选强度，应用会沿用默认值。点击「刷新模型列表」可查看最新选项。

在题目页请求讲解时，应用会发送题目文字、参考答案、解析和你的问题。默认按学习记录直接推荐，手动开启 AI 推荐后才会发送候选题文字及章节统计。连接失败时，仍可用本地推荐。

使用服务器版时，请只在自己信任的单用户服务器上授权。ChatGPT 登录凭据保存在运行应用的设备上，独立于学习数据库。请勿共享 `data/private/` 目录。

## 数据管理

需要跨设备同步时，请在各设备上访问[同一台服务器部署的网页版](#在-linux-服务器上运行)。桌面版和 Android 安装包各自保存本机记录，不会自动与服务器同步。

桌面版可通过「文件 → 打开学习数据目录」查看本机数据。Android 版将学习记录保存在应用的私有目录中。

使用源码运行网页版时，文件保存在以下位置。

| 内容 | 存放位置 |
| --- | --- |
| 题目、选项、答案和解析 | [`content/questions/`](content/questions/) 下按科目存放的 Markdown 文件 |
| 题图和共用材料 | 各科目目录下的 `assets/` 文件夹，随题目一起移动 |
| 作答、收藏、笔记和考试记录 | 运行应用的电脑或服务器上的 `data/study.sqlite` |

**更新前请保留 `data/` 和自己修改过的题目。** 在网页里编辑题目会直接写回 Markdown 文件。应用不会自动备份，可在「设置」中手动下载或导出学习数据。

[维护者打包和发布指南](docs/release.md)
