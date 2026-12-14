// Node's built-ins also let the setup command run before installing packages.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 ** 2 },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
  });
}

const fileName = "site-password.json";

export async function setPassword(dataDir: string, password: string) {
  if (password.trim().length < 12 || password.length > 1024)
    throw new Error("请设置 12 到 1024 个字符的访问密码。");
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  const folder = join(dataDir, "private");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, fileName);
  const temp = file + ".tmp-" + randomBytes(8).toString("hex");
  writeFileSync(
    temp,
    JSON.stringify({
      version: 1,
      salt: salt.toString("hex"),
      hash: hash.toString("hex"),
    }) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  renameSync(temp, file);
}

export function passwordVerifier(dataDir: string) {
  let raw: string;
  try {
    raw = readFileSync(join(dataDir, "private", fileName), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  // Never silently disable sign-in if the credential is unreadable or corrupted.
  const invalid = new Error(
    "访问密码文件无效，请重新运行 npm run set-password。",
  );
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (
    record?.version !== 1 ||
    typeof record.salt !== "string" ||
    !/^[a-f0-9]{32}$/.test(record.salt) ||
    typeof record.hash !== "string" ||
    !/^[a-f0-9]{64}$/.test(record.hash)
  )
    throw invalid;
  const salt = Buffer.from(record.salt, "hex");
  const hash = Buffer.from(record.hash, "hex");
  return async (password: string) =>
    timingSafeEqual(hash, await derive(password, salt));
}
