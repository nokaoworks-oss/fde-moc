import { mkdir, writeFile, rm } from "fs/promises";
import path from "path";
import { publishDirFor } from "@/lib/storage/paths";
import { publicTenant } from "@/lib/publish/store";
import { renderPublicHtml } from "@/lib/publish/export";
import type { PublicView } from "@/lib/publish/page";

/**
 * 書き出した公開ページの置き場（server 専用）。**このフォルダを別サーバに配る。**
 *
 * 鍵をファイル名にするので、鍵を知らない人はファイルに辿り着けない
 * ―― 静的配信にディレクトリ一覧を出させないこと（nginx なら `autoindex off`、
 * これは既定）。一覧が出ると、鍵を URL にしか置いていない意味が無くなる。
 */
function fileFor(key: string): string {
  // 鍵の形を必ず確かめる。確かめずに連結すると `../` でどこにでも書けてしまう
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("invalid publish key");
  return path.join(publishDirFor(publicTenant()), `${key}.html`);
}

/**
 * 一覧を出させないための置き石。**これが無いと鍵が総なめで拾える。**
 *
 * 手元の `python -m http.server` で実際に一覧が出た。配信側の設定
 * （nginx の `autoindex off`）に頼ると、設定を間違えた側では静かに漏れる
 * ―― 鍵を URL にしか置かない設計が、設定 1 つで無意味になる。
 * index.html があれば、たいていの配信はそれを返して一覧を作らない。
 */
const INDEX_HTML = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">
<title>公開ページ</title></head>
<body style="font-family:system-ui;padding:2rem">
<p>このアドレスには一覧はありません。配布されたリンクからお入りください。</p>
</body></html>
`;

/** 公開・更新のたびに書き出す。写しを固めるのと同じ瞬間に書く。 */
export async function writePublicFile(key: string, view: PublicView): Promise<string> {
  const file = fileFor(key);
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), INDEX_HTML, "utf8");
  await writeFile(file, await renderPublicHtml(view), "utf8");
  return file;
}

/** 公開を止めたら消す。**残すと、止めたのに静的配信から出続ける。** */
export async function removePublicFile(key: string): Promise<void> {
  await rm(fileFor(key), { force: true });
}
