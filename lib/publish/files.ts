import { mkdir, writeFile, rm } from "fs/promises";
import path from "path";
import { publishDirFor } from "@/lib/storage/paths";
import { publicTenant } from "@/lib/publish/store";
import { renderPublicHtml } from "@/lib/publish/export";
import type { PublicView } from "@/lib/publish/page";

function fileFor(key: string): string {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid publish key");
  return path.join(publishDirFor(publicTenant()), `${key}.html`);
}

const INDEX_HTML = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<title>公開ページ</title></head>
<body style="font-family:system-ui;padding:2rem">
<p>このアドレスには一覧はありません。配布されたリンクからお入りください。</p>
</body></html>
`;

export async function writePublicFile(key: string, view: PublicView): Promise<string> {
  const file = fileFor(key);
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), INDEX_HTML, "utf8");
  await writeFile(file, await renderPublicHtml(view), "utf8");
  return file;
}

export async function removePublicFile(key: string): Promise<void> {
  await rm(fileFor(key), { force: true });
}
