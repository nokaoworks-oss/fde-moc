import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * **基盤の画面に業務の語を置かない。**
 *
 * この基盤はドメインを持たない。にもかかわらず、ドッグフーディングで作った
 * データの語（会計の「伝票」「貸借」、防災の「罹災証明」）が、見出し・ボタン・
 * 入力例として画面に残っていた。利用者には「この製品は会計用か」に見える
 * ――実際に「意味が分からない」と指摘された。
 *
 * **見つけても自動では直さない**（名前の付け替えは人の判断）。ここは挙げるだけ。
 * コメントは対象外 ―― 「会計で踏んだ」という来歴は消さない方がよい。
 */
const DOMAIN_WORDS = [
  // 会計
  "仕訳", "貸借", "借方", "貸方", "勘定", "科目", "元帳", "決算", "繰越",
  "伝票", "試算表", "帳簿", "複式", "損益", "赤伝",
  // 防災（ここで作ったサンプルの語）
  "被災者", "罹災", "避難者", "仮設", "義援金",
];

/** 行コメント・ブロックコメントを落とす（来歴の説明は対象外）。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("基盤の画面に業務の語を置かない", () => {
  it("components / app にドメイン語が出てこない（コメントを除く）", () => {
    const hits: string[] = [];
    for (const file of [...walk("components"), ...walk("app")]) {
      const src = stripComments(readFileSync(file, "utf8"));
      src.split("\n").forEach((line, i) => {
        for (const w of DOMAIN_WORDS) {
          if (line.includes(w)) hits.push(`${file}:${i + 1} 「${w}」 ${line.trim().slice(0, 70)}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
});
