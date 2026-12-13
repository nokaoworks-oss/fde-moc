import { describe, it, expect } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { capabilityFor } from "./api-gate";
import { can } from "./capabilities";
import type { Role } from "./roles";

/** 実際の判定と同じ合成。経路に対して、その役割が通るか。 */
function allows(role: Role, path: string, method: string): boolean {
  const cap = capabilityFor(path, method);
  return cap === "any" || (cap !== null && can(role, cap));
}

/** app/api 以下の route.ts を、URL のパスに直して集める。 */
function routes(dir: string, base = "/api"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // 動的区間（[id]）は値を 1 つ入れて実際の形にする
      const seg = name.startsWith("[") ? "x" : name;
      out.push(...routes(full, `${base}/${seg}`));
    } else if (name === "route.ts") {
      out.push(base);
    }
  }
  return out;
}

/**
 * この関門（`withValidation` / `withRoute`）を通らない口。**ここを増やすときは理由を書く。**
 *
 * - `/api/service` —— 合言葉で入る別サービス用（人のログインを持たない）
 * - `/api/public`  —— 一般公開のダッシュボード。アカウントを持たない人が開く。
 *   守りは口の中にある（鍵の照合・作業空間を設定で固定・行を出すウィジェットの除去）
 */
const EXEMPT = ["/api/service", "/api/public"];

describe("capabilityFor", () => {
  it("長い前置きが先に当たる（/api/defs/print が /api/defs に飲まれない）", () => {
    expect(capabilityFor("/api/defs/print", "GET")).toBe("ontology:read");
    expect(capabilityFor("/api/defs/object", "POST")).toBe("ontology:edit");
  });

  it("読みと書きで要る権限が変わる", () => {
    expect(capabilityFor("/api/dashboard", "GET")).toBe("ontology:read");
    expect(capabilityFor("/api/dashboard", "POST")).toBe("ontology:edit");
  });

  it("前置きの途中一致では当てない", () => {
    // `/api/objectify` のような別経路が `/api/object` に当たってはいけない
    expect(capabilityFor("/api/objectx", "GET")).toBeNull();
  });

  it("表に無い経路は通さない", () => {
    expect(capabilityFor("/api/brand-new-thing", "GET")).toBeNull();
  });

  it("実在する API がすべて表にある（足したら必ずここが落ちる）", () => {
    // 付け忘れを「一般ユーザーが使えない」として気づけるようにするための網
    const missing = routes("app/api")
      .filter((p) => !EXEMPT.some((x) => p === x || p.startsWith(`${x}/`)))
      .filter((p) => capabilityFor(p, "GET") === null || capabilityFor(p, "POST") === null);
    expect(missing).toEqual([]);
  });

  it("関門を通らない経路は、数えられるだけしかない", () => {
    // 素通しの口が増えていないかを見る。**ここが増えるときは必ず理由を書くこと**
    const exempt = routes("app/api").filter((p) =>
      EXEMPT.some((x) => p === x || p.startsWith(`${x}/`)),
    );
    expect(exempt.sort()).toEqual([
      "/api/public/dashboard",
      "/api/service/datasets",
      "/api/service/options",
      "/api/service/rows",
      "/api/service/values",
    ]);
  });
});

describe("役割ごとに、実際に通る経路", () => {
  it("一般ユーザーは raw と加工に触れない", () => {
    for (const p of [
      "/api/datasets",
      "/api/datasets/ds_x/rows",
      "/api/ingest/table",
      "/api/connections/c_x/run",
      "/api/pipelines",
      "/api/lineage",
    ]) {
      expect(allows("member", p, "GET"), p).toBe(false);
      expect(allows("member", p, "POST"), p).toBe(false);
    }
  });

  it("一般ユーザーは運用と名簿に触れない", () => {
    for (const p of ["/api/backups", "/api/branches", "/api/builds", "/api/repository"]) {
      expect(allows("member", p, "GET"), p).toBe(false);
    }
  });

  it("一般ユーザーは完成したデータを読めて、定義は変えられない", () => {
    expect(allows("member", "/api/objects", "GET")).toBe(true);
    expect(allows("member", "/api/dashboard", "GET")).toBe(true);
    expect(allows("member", "/api/export", "GET")).toBe(true);
    expect(allows("member", "/api/registry", "GET")).toBe(true);
    // 読めても書けない
    expect(allows("member", "/api/objects", "POST")).toBe(false);
    expect(allows("member", "/api/dashboard", "POST")).toBe(false);
    expect(allows("member", "/api/defs/object", "POST")).toBe(false);
  });

  it("一般ユーザーは分析ボードと issue を使える", () => {
    expect(allows("member", "/api/analysis/preview", "POST")).toBe(true);
    expect(allows("member", "/api/issues", "POST")).toBe(true);
  });

  it("検証の結果と確認済みの付け外しは issue 管理の人にも開く。ルールの定義と確認済みの一覧は raw のまま", () => {
    // issue 管理に出す口（結果は口の中で、読める型・見える行に絞る）
    expect(allows("member", "/api/checks/hits", "GET")).toBe(true);
    expect(allows("member", "/api/checks/ack", "POST")).toBe(true);
    expect(allows("member", "/api/checks/ack", "DELETE")).toBe(true);
    // ルールの定義・下見・確認済みの一覧（メモが載る）は開かない
    expect(allows("member", "/api/checks", "GET")).toBe(false);
    expect(allows("member", "/api/checks", "POST")).toBe(false);
    expect(allows("member", "/api/checks/preview", "POST")).toBe(false);
    expect(allows("member", "/api/checks/ack", "GET")).toBe(false);
    expect(allows("admin", "/api/checks/ack", "GET")).toBe(true);
  });

  it("自分の役割を知る経路は誰でも通る（通らないと案内が出せない）", () => {
    expect(allows("member", "/api/accounts", "GET")).toBe(true);
  });

  it("管理者はすべて通る", () => {
    const missing = routes("app/api")
      .filter((p) => !EXEMPT.some((x) => p === x || p.startsWith(`${x}/`)))
      .filter((p) => !allows("admin", p, "GET") || !allows("admin", p, "POST"));
    expect(missing).toEqual([]);
  });
});
