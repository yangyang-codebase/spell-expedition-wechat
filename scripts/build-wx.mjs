import { cp, mkdir, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(projectRoot, "dist-wx");

await build({
  configFile: false,
  root: projectRoot,
  mode: "production",
  logLevel: "info",
  build: {
    lib: {
      entry: path.join(projectRoot, "src/wechat.ts"),
      name: "BlackRogue",
      formats: ["iife"],
      fileName: () => "game.js",
    },
    outDir: outputDirectory,
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: Number.POSITIVE_INFINITY,
    target: "es2020",
  },
});

await mkdir(outputDirectory, { recursive: true });
await cp(path.join(projectRoot, "wx/game.json"), path.join(outputDirectory, "game.json"));
await cp(
  path.join(projectRoot, "wx/project.config.json"),
  path.join(outputDirectory, "project.config.json"),
);

const outputFiles = await readdir(outputDirectory);
if (outputFiles.includes("index.html")) {
  throw new Error("微信小游戏构建目录不应包含 HTML 文件");
}

if (!outputFiles.includes("game.js") || !outputFiles.includes("game.json")) {
  throw new Error("微信小游戏构建缺少 game.js 或 game.json");
}

const gameScript = await readFile(path.join(outputDirectory, "game.js"), "utf8");
if (/\b(?:document|window|HTMLElement|HTMLDocument)\b/.test(gameScript)) {
  throw new Error("微信小游戏构建包含 HTML DOM 全局对象引用");
}

const fileDetails = await Promise.all(
  outputFiles.map(async (fileName) => ({
    name: fileName,
    size: (await stat(path.join(outputDirectory, fileName))).size,
  })),
);
const totalBytes = fileDetails.reduce((total, file) => total + file.size, 0);
console.log("WeChat Mini Game package:");
for (const file of fileDetails) {
  console.log(`- ${file.name}: ${file.size} bytes`);
}
console.log(`Total: ${totalBytes} bytes`);
