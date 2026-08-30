import { describe, it, expect } from "vitest";
import { lockFor, isLocked, lockedRows } from "./locks";
import type { EditLockDef } from "@/lib/ontology/schema";

/**
 * 締め（編集ロック）の判定。
 * ここが緩むと「締めた期の数字が後から動く」に戻るので、境界をテストで固定する。
 */

const lock: EditLockDef = {
  id: "lock_ds1",
  label: "仕訳明細",
  dataset: "ds1",
  column: "entry_date",
  until: "2026-08-31",
};

describe("lockFor", () => {
  it("そのデータセットに掛かっているものだけ返す", () => {
    const reg = { editLocks: [lock] };
    expect(lockFor(reg, "ds1")).toBe(lock);
    expect(lockFor(reg, "ds2")).toBeUndefined();
  });
});

describe("isLocked", () => {
  it("締め日と同じ日はロックされる（以下＝当日を含む）", () => {
    expect(isLocked(lock, { entry_date: "2026-08-31" })).toBe(true);
  });

  it("締め日より後は動かせる", () => {
    expect(isLocked(lock, { entry_date: "2026-09-01" })).toBe(false);
  });

  it("判定列が空の行はロックしない（判定材料が無い）", () => {
    expect(isLocked(lock, { entry_date: "" })).toBe(false);
    expect(isLocked(lock, {})).toBe(false);
  });
});

describe("lockedRows", () => {
  it("触れる行のうちロックに掛かるものだけ返す", () => {
    const rows = [
      { entry_date: "2026-08-20" },
      { entry_date: "2026-09-20" },
      { entry_date: "2026-04-01" },
    ];
    expect(lockedRows(lock, rows)).toHaveLength(2);
  });

  it("締めていなければ何も止めない", () => {
    expect(lockedRows(undefined, [{ entry_date: "2020-01-01" }])).toEqual([]);
  });

  it("変更前・変更後のどちらかが締め内なら止める（締めをまたぐ移動を防ぐ）", () => {
    const before = { entry_date: "2026-08-20" };
    const after = { entry_date: "2026-09-20" };
    expect(lockedRows(lock, [before, after])).toHaveLength(1);
  });
});
