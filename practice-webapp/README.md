# SGCC 刷题 WebApp

SGCC 刷题 WebApp 是一款面向国家电网计算机类招聘考试的刷题工具，在电脑和手机浏览器里都能用。你可以按章节练习、参加限时模考，也可以重做错题、记录解题思路，查看各科成绩的变化。

题库覆盖 **11 个科目**，共收录 **20,748 道题**。其中 **17,136 道**可按科目、章节和题型筛选练习。模拟考试提供 **27 套试卷**，与日常练习共用的题目只计一次。

- **专业科目**包括数据结构、操作系统、计算机组成原理、计算机网络、数据库、软件设计与开发、信息新技术。
- **公共科目**包括行测、资料分析、企业文化、时政。

[跳到安装说明](#如何安装) · 点击截图可查看大图，图中数据仅作示例。

<p align="center">
  <a href="docs/screenshots/overview.png"><img src="docs/screenshots/overview.png" width="77%" alt="桌面端学习总览，查看练习进度、正确率和待订正错题"></a>
  <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" width="20%" alt="手机端学习总览和快捷菜单"></a>
</p>
<p align="center">
  <a href="docs/screenshots/question-bank.png"><img src="docs/screenshots/question-bank.png" width="49%" alt="按科目、章节和题型筛选题目"></a>
  <a href="docs/screenshots/practice.png"><img src="docs/screenshots/practice.png" width="49%" alt="多选题作答和笔记区"></a>
</p>
<p align="center">
  <a href="docs/screenshots/review.png"><img src="docs/screenshots/review.png" width="49%" alt="继续上次练习和查看背诵推荐"></a>
  <a href="docs/screenshots/analytics.png"><img src="docs/screenshots/analytics.png" width="49%" alt="对比历次模考的总分和各科正确率"></a>
</p>

## 如何安装

> [!TIP]
> **让 Codex、Claude Code、DSH 等 AI 工具帮你安装。** 把下面这句话复制给它就行。
>
> 请帮我在本机安装并启动 https://github.com/haiqiang-zhang/sgcc-entry-exam-cs 里的 `practice-webapp`。请先检查 Node.js，确保版本为 24 或更高，然后在 `practice-webapp` 目录运行 `npm start`。等题库加载完成后，验证网页可以打开，把访问地址发给我，并告诉我下次怎么启动。

### 在本机启动

安装 [Node.js 24 或更高版本](https://nodejs.org/)，[下载项目 ZIP](https://github.com/haiqiang-zhang/sgcc-entry-exam-cs/archive/refs/heads/main.zip) 并解压，进入 `practice-webapp` 文件夹。

- Windows 双击 `启动.cmd`。
- macOS 双击 `启动.command`。如果系统限制直接打开，请在该文件夹打开终端，运行下面的命令。
- Linux 或任意系统的终端只需运行一条命令。

```sh
npm start
```

首次启动需要联网，程序会自动安装依赖、构建应用并创建空的学习数据库。看到“题库已就绪”后，打开 [http://127.0.0.1:4318](http://127.0.0.1:4318)。使用时保持终端打开，按 Ctrl+C 停止。下次仍用同一方式启动。

### 在 Linux 服务器上运行

先安装 Git 和 Node.js 24 或更高版本。在服务器上运行以下命令。已有项目时，直接在 `practice-webapp` 中执行最后一行即可。

```sh
git clone --depth 1 https://github.com/haiqiang-zhang/sgcc-entry-exam-cs.git
cd sgcc-entry-exam-cs/practice-webapp
nohup npm start > practice.log 2>&1 &
```

应用默认只监听本机，**没有登录验证，请勿把 4318 端口直接开放到公网**。在自己的电脑上运行下面的命令，将用户名和地址换成实际值，并保持连接。

```sh
ssh -N -L 4318:127.0.0.1:4318 用户名@服务器地址
```

仍然打开 [http://127.0.0.1:4318](http://127.0.0.1:4318)。首次启动可在服务器上用 `tail -f practice.log` 查看进度。

### 可选工具

基础刷题无需其他服务。如需使用 Codex 讲解、Obsidian 同步或 Yanki 制卡，请另行配置对应的工具。

## 数据放在哪里

- `content/questions/<科目>/` 存放题目 Markdown，题图、选项和共用材料用相对路径引用同目录的 `assets/`。移动题目时请一起保留图片。网页编辑题目会写回 Markdown。
- `data/study.sqlite` 保存当前实例的作答、收藏、笔记和考试记录。更新时保留 `data/` 和自己修改过的题目。应用不会自动备份，可在设置里手动下载或导出。
- 模拟考试和练习题库分别统计，混合卷保留原题序及其中的时政题。未核实的答案沿用原题的判分状态。
