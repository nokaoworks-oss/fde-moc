import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { PUBLIC_CSS } from "./css";

function classesIn(file: string): Set<string> {
  const src = readFileSync(file, "utf8");
  const out = new Set<string>();
  for (const m of src.matchAll(/className="([^"{}]+)"/g)) {
    for (const c of m[1].split(/\s+/)) if (c) out.add(c);
  }
  return out;
}

function definedIn(css: string): Set<string> {
  const out = new Set<string>();
  for (const m of css.matchAll(/\.([^\s,{>]+)[\s,{>]/g)) {
    out.add(m[1].replace(/\\/g, ""));
  }
  return out;
}

describe("公開ページの静的 CSS", () => {
  const defined = definedIn(PUBLIC_CSS);
  const used = new Set([
    ...classesIn("components/charts.tsx"),
    ...classesIn("components/public-dashboard-body.tsx"),
  ]);

  it("部品が使うクラスは、すべて PUBLIC_CSS に定義されている", () => {
    const missing = [...used].filter((c) => !defined.has(c)).sort();
    expect(missing, `PUBLIC_CSS に足りないクラス: ${missing.join(" ")}`).toEqual([]);
  });

  it("クラスを 1 つも拾えていない、という取りこぼしをしていない", () => {
    expect(used.size).toBeGreaterThan(20);
    expect(defined.size).toBeGreaterThan(20);
  });
});
