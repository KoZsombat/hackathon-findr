import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createCatalogStore } from "../src/cache";
import { createApp } from "../src/server";
import { defaultAdapters } from "../src/sources/registry";

const root = join(import.meta.dir, "..");
const evidenceDir = join(root, "docs/evidence/hackathon-findr");
const productUiDir =
  process.env.PRODUCT_UI_DIR ?? `${process.env.HOME ?? ""}/.agents/skills/product-ui`;
const productUiScripts = join(productUiDir, "scripts");
const checkScript = join(productUiScripts, "check.mjs");
const lintScript = join(productUiScripts, "design_lint.py");

async function run(
  command: string[],
  opts?: { capture?: boolean; cwd?: string },
): Promise<{ exitCode: number; output: string }> {
  const proc = Bun.spawn(command, {
    cwd: opts?.cwd ?? root,
    stdout: opts?.capture ? "pipe" : "inherit",
    stderr: opts?.capture ? "pipe" : "inherit",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    opts?.capture ? new Response(proc.stdout).text() : Promise.resolve(""),
    opts?.capture ? new Response(proc.stderr).text() : Promise.resolve(""),
    proc.exited,
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

await mkdir(evidenceDir, { recursive: true });
if (!(await Bun.file(checkScript).exists())) {
  console.error(`Product UI check script not found: ${checkScript}`);
  process.exit(1);
}

const snapshotPath = process.env.FINDR_SNAPSHOT_PATH ?? join(root, "data/cache/opportunities.json");
const store = createCatalogStore({
  adapters: defaultAdapters({ env: process.env }),
  snapshotPath,
});
console.log("findr ui:check loading catalog...");
const catalog = await store.get();
console.log(
  `catalog ready: ${catalog.items.length} confirmed, ${catalog.needsVerification.length} needs verification, stale=${catalog.stale}`,
);

const app = createApp({ store });
const server = Bun.serve({ port: 0, fetch: app });
const baseUrl = `http://127.0.0.1:${server.port}`;

try {
  const sampleTitle =
    catalog.items.find((item) => item.title.trim().length > 0 && item.title.trim().length <= 48)
      ?.title ??
    catalog.items[0]?.title ??
    "";
  const snapshotQuery = sampleTitle ? `/?q=${encodeURIComponent(sampleTitle)}` : "/";
  const pageResponse = await app(new Request(`${baseUrl}${snapshotQuery}`));
  const pageHtml = await pageResponse.text();
  const css = await Bun.file(join(root, "public/styles.css")).text();
  const staticSnapshot = pageHtml
    .replace('<link rel="stylesheet" href="/styles.css">', `<style>\n${css}\n</style>`)
    .replace('  <script src="/vendor/htmx.min.js" defer></script>\n', "");
  const snapshotHtmlPath = join(evidenceDir, "rendered.html");
  await Bun.write(snapshotHtmlPath, staticSnapshot);

  const lint = await run(
    ["python3", lintScript, snapshotHtmlPath, "--style", join(root, "STYLE.md")],
    { capture: true },
  );
  await Bun.write(join(evidenceDir, "design-lint.txt"), lint.output);
  console.log(lint.output.trim());
  if (lint.exitCode !== 0) {
    throw new Error(`design_lint failed with exit ${lint.exitCode}`);
  }

  const flowPath = join(evidenceDir, "flows.json");
  const checkArgs = [
    "bun",
    checkScript,
    "--url",
    baseUrl,
    "--scheme",
    "dark",
    "--out",
    evidenceDir,
  ];
  if (await Bun.file(flowPath).exists()) {
    checkArgs.push("--flows", flowPath);
  }
  const check = await run(checkArgs, { capture: true });
  console.log(check.output.trim());
  await Bun.write(join(evidenceDir, "check.log"), check.output);
  if (check.exitCode !== 0) {
    throw new Error(`check.mjs failed with exit ${check.exitCode}`);
  }
  console.log(`ui check passed for ${baseUrl}`);
} finally {
  server.stop(true);
}
