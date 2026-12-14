import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { setPassword } from "../server/site-password.ts";

async function readPassword() {
  const input = process.stdin;
  if (!input.isTTY) {
    let value = "";
    input.setEncoding("utf8");
    for await (const chunk of input) {
      value += chunk;
      if (value.length > 1026) throw new Error("密码过长。");
    }
    return value.replace(/\r?\n$/, "");
  }
  const rl = createInterface({
    input,
    terminal: true,
    historySize: 0,
    output: new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  });
  rl.on("SIGINT", () => {
    rl.close();
    process.exit(130);
  });
  try {
    process.stderr.write("设置访问密码（至少 12 个字符，输入时不显示） ");
    const password = await rl.question("");
    process.stderr.write("\n再次输入密码 ");
    if (password !== (await rl.question("")))
      throw new Error("两次密码不一致。");
    return password;
  } finally {
    rl.close();
    process.stderr.write("\n");
  }
}

try {
  await setPassword(
    resolve(process.env.STUDY_DATA_DIR || "data"),
    await readPassword(),
  );
  console.log("访问密码已保存。请启动或重启应用，所有设备需要重新登录。");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
