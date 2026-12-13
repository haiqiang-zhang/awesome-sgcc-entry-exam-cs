# 发布刷题应用

## 发布新版本

在 `practice-webapp` 目录更新版本号并将改动合并到 `main`。例如，运行以下命令会把 `1.0.0` 升为 `1.0.1`，同时更新锁文件。

```sh
npm version patch --no-git-tag-version
git add package.json package-lock.json
git commit -m "更新刷题应用版本"
git push origin main
```

[发布工作流](../../.github/workflows/release.yml) 会检查 `package.json` 中的版本号。已有对应 Release 时跳过打包。新版本通过所有测试后，工作流会在对应提交上创建版本标签，上传四个安装包和 `SHA256SUMS.txt`。

也可以直接推送 `v1.2.3` 这样的标签，此时使用标签中的版本号。版本号的三段各取 0 到 999 的整数。已发布的版本不会被覆盖。遇到网络故障时，在 Actions 的对应运行页面重试失败的任务即可。

## Android 签名

要让用户直接覆盖升级，**首次正式发布前**请在仓库的 Settings → Secrets and variables → Actions 中设置两个仓库密钥，并在安全的位置保留签名文件和密码。

| 名称 | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 单个签名密钥的 PKCS12 文件，编码为单行 Base64 |
| `ANDROID_KEYSTORE_PASSWORD` | 密钥和密钥库共用的密码 |

如果使用 JDK 和已登录的 GitHub CLI，可在项目目录执行以下命令。签名文件保存在用户主目录，第二个 `gh secret set` 命令会提示输入刚设置的密码。

```sh
umask 077
keytool -genkeypair -alias sgcc -keyalg RSA -keysize 3072 -validity 10000 \
  -storetype PKCS12 -keystore "$HOME/sgcc-release.p12"
base64 < "$HOME/sgcc-release.p12" | tr -d '\r\n' | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
```

两个密钥都留空时，工作流会临时签名并把文件标记为 `-test.apk`。临时密钥随构建结束而删除，后续版本无法覆盖安装。只配置一项或密码错误会中止发布。

## 本地构建

使用 Node.js 24，在 `practice-webapp` 目录运行 `npm ci` 和 `npm test`。

### macOS 和 Windows

```sh
npm --prefix desktop ci
npm --prefix desktop test
npm --prefix desktop run smoke
```

在目标 Mac 上运行 `npm --prefix desktop run dist:mac`，在 Windows x64 上运行 `npm --prefix desktop run dist:win`。输出目录为 `desktop/release/`。macOS 使用本地签名，未经过 Apple 公证。Windows 安装包没有发布者证书。

### Android

Android 使用系统 WebView 和内嵌的 [Node.js Mobile](https://github.com/fogtape/nodejs-mobile) 运行网页与 SQLite 后端。Linux x86_64 构建机需安装 JDK 17 或更高版本、Android SDK Platform 35、Build Tools 35.0.0、NDK r27 或更高版本，以及 `zip`、`unzip` 和 `curl`。设置 `ANDROID_HOME` 和 `ANDROID_NDK_HOME` 后运行以下命令。

```sh
npm run build:native
bash android/build.sh
bash android/sign.sh
```

安装包位于 `android/build/`。发布工作流在独立的 Android 15 模拟器上安装 APK，断开网络并连续启动两次，检查题库首页是否正常显示。
