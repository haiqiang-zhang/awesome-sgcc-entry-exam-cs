# SGCC 刷题 WebApp

> [!TIP]
> **让 Codex、Claude Code、DSH 等 AI 工具帮你安装。** 把下面这句话复制给它就行。
>
> 请帮我在本机安装并启动 https://github.com/haiqiang-zhang/sgcc-entry-exam-cs 里的 `practice-webapp`。请先检查 Node.js，确保版本为 24 或更高，然后在 `practice-webapp` 目录运行 `npm start`。等题库加载完成后，验证网页可以打开，把访问地址发给我，并告诉我下次怎么启动。

个人学习用，支持分科练习、套卷、错题复习、收藏、笔记和模拟考试。题目来自 Markdown，程序首次运行时会自动创建空的学习数据库。

## 手动在本机启动

安装 [Node.js 24 或更高版本](https://nodejs.org/)，[下载项目 ZIP](https://github.com/haiqiang-zhang/sgcc-entry-exam-cs/archive/refs/heads/main.zip) 并解压，进入 `practice-webapp` 文件夹。

- Windows 双击 `启动.cmd`。
- macOS 双击 `启动.command`。如果系统限制直接打开，请在该文件夹打开终端，运行下面的命令。
- Linux 或任意系统的终端只需运行一条命令。

```sh
npm start
```

第一次需要联网安装依赖并构建。看到“题库已就绪”后，打开 [http://127.0.0.1:4318](http://127.0.0.1:4318)。使用时保持终端打开，按 Ctrl+C 停止。下次仍用同一方式启动。

## 在 Linux 服务器上运行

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

## 数据放在哪里

- `content/questions/<科目>/` 存放题目 Markdown，题图、选项和共用材料用相对路径引用同目录的 `assets/`。移动题目时请一起保留图片。网页编辑题目会写回 Markdown。
- `data/study.sqlite` 保存当前实例的作答、收藏、笔记和考试记录。更新时保留 `data/` 和自己修改过的题目。应用不会自动备份，可在设置里手动下载或导出。
- 模拟考试和练习题库分别统计，混合卷保留原题序及其中的时政题。未核实的答案沿用原题的判分状态。
- 基础刷题无需其他服务。Codex 讲解、Obsidian 同步和 Yanki 制卡是可选集成，需另行配置对应的工具。
