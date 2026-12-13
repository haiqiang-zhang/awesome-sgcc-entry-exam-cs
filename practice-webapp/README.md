<p align="center">
  <img src="public/grid-logo.svg" width="84" height="84" alt="SGCC 刷题 WebApp 标志">
</p>

<h1 align="center">SGCC 刷题 WebApp</h1>

<p align="center">
  面向国家电网计算机类招聘考试的网页刷题工具，支持 PWA。<br>
  收录 <strong>16,567</strong> 道精选<a href="#题库范围">专业科目日常练习题</a>和 <strong>27</strong> 套按 2027 年考纲编排的模拟练习卷。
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

### 在自己的电脑上运行

1. 安装 [Node.js 24 或更高版本](https://nodejs.org/)。
2. [下载项目 ZIP](https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs/archive/refs/heads/main.zip)，解压后打开 `practice-webapp` 文件夹。
3. Windows 双击 `启动.cmd`，macOS 双击 `启动.command`。Linux 用户或双击无法启动时，在该文件夹打开终端，运行以下命令。

```sh
npm start
```

首次启动需要联网。程序会自动安装依赖、构建应用并创建空的学习数据库。看到「题库已就绪」后，打开 **[http://127.0.0.1:4318](http://127.0.0.1:4318)**。

使用时保持终端打开。按 `Ctrl+C` 停止，下次重复第 3 步即可继续练习。

### 在 Linux 服务器上运行

应用默认只监听本机，**没有登录验证，请勿将 4318 端口直接开放到公网**。可以通过 SSH 隧道从自己的电脑访问。

**在服务器上**安装 Git 和 [Node.js 24 或更高版本](https://nodejs.org/)，然后运行以下命令。

```sh
git clone --depth 1 https://github.com/haiqiang-zhang/awesome-sgcc-entry-exam-cs.git
cd awesome-sgcc-entry-exam-cs/practice-webapp
nohup npm start > practice.log 2>&1 &
```

用 `tail -f practice.log` 查看启动进度。下次启动时，进入 `practice-webapp` 目录，执行最后一行即可。

**在自己的电脑上**打开终端，把用户名和服务器地址换成实际值，运行以下命令并保持连接。

```sh
ssh -N -L 4318:127.0.0.1:4318 用户名@服务器地址
```

在电脑浏览器中打开 [http://127.0.0.1:4318](http://127.0.0.1:4318)。

### 可选工具

日常刷题无需其他服务。按需配置 Codex、Obsidian 或 Yanki 后，可以在题目页提问、同步笔记或制作复习卡片。

## 题库范围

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

### 2027 年考纲模拟练习卷

27 套试卷共 3,975 道题，其中 **3,923 道答案已确认**，**52 道答案尚未核实**。同一道题出现在不同试卷中时，每卷各计一次。公共科目题仅随套卷收录。

### “答案尚未核实”是什么意思？

这表示题库暂时无法确定这道题的正确答案。比如，题目没有附答案、参考答案与解析互相矛盾，或题干给出的条件不足。这类题会标注「答案待验证」或「答案有争议」。

- **日常练习**时，你可以照常提交答案。系统会保存你的选择，暂不判对错。这次作答不影响正确率，题目也不会因此进入错题本。
- **模拟考试**只按答案已确认的题目计算得分率。例如，一张满分 100 分的试卷里有 2 分的题尚未核实，得分率就按实际得分除以 98 分计算。

## 数据管理

| 内容 | 存放位置 |
| --- | --- |
| 题目、选项、答案和解析 | [`content/questions/`](content/questions/) 下按科目存放的 Markdown 文件 |
| 题图和共用材料 | 各科目目录下的 `assets/` 文件夹，随题目一起移动 |
| 作答、收藏、笔记和考试记录 | 运行应用的电脑或服务器上的 `data/study.sqlite` |

**更新前请保留 `data/` 和自己修改过的题目。** 在网页里编辑题目会直接写回 Markdown 文件。应用不会自动备份，可在「设置」中手动下载或导出学习数据。

### Windows 桌面版（维护者测试）

桌面版复用本项目的网页、后端和题库。安装后双击快捷方式即可使用，
不需要另装 Node.js 或启动终端；正常刷题可离线。桌面端默认使用本机
`127.0.0.1:4319`，不同于网页版的 4318。学习记录和自改题目保存在
应用的用户数据目录中，可从“文件 → 打开学习数据目录”查看；
不会覆盖网页版的数据。切换版本前请先通过原版“设置”备份学习数据。

使用 Node.js 24 或更高版本，在 `practice-webapp` 执行：

```sh
npm ci
npm --prefix desktop ci
npm --prefix desktop start
npm --prefix desktop test
```

运行 `npm --prefix desktop run smoke` 会用临时数据目录做两次启动验证，不使用已有记录。
在 Windows x64 上运行 `npm --prefix desktop run dist:win` 生成 NSIS 安装包，
输出位于 `desktop/release/`。没有签名证书时仅作为开发测试包。
不要提交生成的安装包或学习数据；在公开发布前，请维护者确认代码、
题库和图片的分发权限。
