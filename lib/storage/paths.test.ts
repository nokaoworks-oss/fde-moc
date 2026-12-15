import { describe, it, expect } from "vitest";
import path from "path";
import {
  dataRootFor,
  dbDirFor,
  defsRootFor,
  defsGitRootFor,
  snapshotRootFor,
} from "./paths";
import { LOCAL_TENANT, isValidTenantId } from "@/lib/tenants/id";

const ALL = [dataRootFor, dbDirFor, defsRootFor, defsGitRootFor, snapshotRootFor];

describe("作業空間ごとの置き場", () => {
  it("違う作業空間は、どの置き場も一致しない", () => {
    for (const f of ALL) {
      expect(f("aaa")).not.toBe(f("bbb"));
    }
  });

  it("ある作業空間の置き場が、別の作業空間の中に入り込まない", () => {
    const inside = (parent: string, child: string) => {
      const rel = path.relative(parent, child);
      return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
    };
    expect(inside(dataRootFor("aaa"), dataRootFor("bbb"))).toBe(false);
    expect(inside(dataRootFor("bbb"), dataRootFor("aaa"))).toBe(false);
  });

  it("単体インストールの置き場は分離前と同じ（手元のデータを迷子にしない）", () => {
    expect(dbDirFor(LOCAL_TENANT)).toBe(path.join(dataRootFor(LOCAL_TENANT), "db"));
    expect(defsGitRootFor(LOCAL_TENANT)).toBe(
      path.join(dataRootFor(LOCAL_TENANT), "defs-git"),
    );
    expect(snapshotRootFor(LOCAL_TENANT)).toBe(
      path.join(dataRootFor(LOCAL_TENANT), "snapshots"),
    );
  });

  it("単体インストールの定義はプロジェクトの defs/、他の作業空間は絶対に共有しない", () => {
    expect(defsRootFor(LOCAL_TENANT)).toBe(path.join(process.cwd(), "defs"));
    expect(defsRootFor("aaa")).not.toBe(defsRootFor(LOCAL_TENANT));
  });

  it("単体インストールの置き場に、他の作業空間が混ざらない", () => {
    const rel = path.relative(dataRootFor("aaa"), dataRootFor(LOCAL_TENANT));
    expect(rel.startsWith("..")).toBe(true);
  });
});

describe("作業空間 id の検証", () => {
  it("ディレクトリを抜け出せる名前は通さない", () => {
    for (const bad of ["..", "../other", "a/b", "a\\b", "", "  ", "a".repeat(65), "a.b"]) {
      expect(isValidTenantId(bad)).toBe(false);
    }
  });

  it("発行元が配る形（UUID）は通る", () => {
    expect(isValidTenantId("3f2b6c1a-9d4e-4a77-bf60-1c2d3e4f5a6b")).toBe(true);
  });
});
