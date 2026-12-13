<h1 align="center">SGCC 刷题 WebApp</h1>

<p align="center">面向国家电网计算机类招聘考试的个人刷题工具，支持分章练习、错题复习和限时模考。</p>

<p align="center">
  <strong>11</strong> 个科目 · <strong>20,748</strong> 道题 · <strong>27</strong> 套模拟卷
</p>

<p align="center">
  <a href="#如何安装">如何安装</a> · <a href="#题库范围">题库范围</a> · <a href="#数据管理">数据管理</a>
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

| 类别 | 科目 |
| --- | --- |
| 专业科目（7 门） | 数据结构、操作系统、计算机组成原理、计算机网络、数据库、软件设计与开发、信息新技术 |
| 公共科目（4 门） | 行测、资料分析、企业文化、时政 |

- **日常练习**可从 **17,136 道题**中按科目、章节、题型筛选，顺序或随机作答。做错的题会进入错题本，方便集中复习。
- **模拟考试**提供 **27 套试卷**。交卷后可以查看各科得分，对比历次考试的成绩变化。

练习和模考分别统计成绩。两者共用的题目在总题数中只计一次。时政题保留在混合卷中。答案尚未核实的题目沿用原有判分状态。

## 数据管理

| 内容 | 存放位置 |
| --- | --- |
| 题目、选项、答案和解析 | [`content/questions/`](content/questions/) 下按科目存放的 Markdown 文件 |
| 题图和共用材料 | 各科目目录下的 `assets/` 文件夹，随题目一起移动 |
| 作答、收藏、笔记和考试记录 | 运行应用的电脑或服务器上的 `data/study.sqlite` |

**更新前请保留 `data/` 和自己修改过的题目。** 在网页里编辑题目会直接写回 Markdown 文件。应用不会自动备份，可在「设置」中手动下载或导出学习数据。
