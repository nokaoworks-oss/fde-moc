import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const DOMAIN_WORDS = [
  "仕訳", "貸借", "借方", "貸方", "勘定", "科目", "元帳", "決算", "繰越",
  "伝票", "試算表", "帳簿", "複式", "損益", "赤伝",
  "被災者", "罹災", "避難者", "仮設", "義援金",
];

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
