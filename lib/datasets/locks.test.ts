import { describe, it, expect } from "vitest";
import { lockFor, isLocked, lockedRows, changedLockedRows, lockConditions } from "./locks";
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

describe("lockConditions", () => {
  it("締めを条件として表す（JS と SQL で同じ意味にするため）", () => {
    expect(lockConditions(lock)).toEqual([
      { attribute: "entry_date", op: "notEmpty" },
      { attribute: "entry_date", op: "lte", value: "2026-08-31" },
    ]);
  });
});

/**
 * 取り込み直し・差分マージのように大量に書き換える操作の判定。
 * 「締めた期の中身が変わらないなら通す」―― ここが厳しすぎると取り込み直しが
 * 一切できなくなり、緩すぎると締めた数字が黙って動く。
 */
describe("changedLockedRows", () => {
  const cols = ["line_id", "entry_date", "debit"];
  const closed = { line_id: "A", entry_date: "2026-08-20", debit: "100" };
  const open = { line_id: "B", entry_date: "2026-09-20", debit: "200" };

  it("締めの中が同じなら通す（締めの外がいくら変わっても関係ない）", () => {
    const after = [{ ...closed }, { ...open, debit: "999" }, { line_id: "C", entry_date: "2026-10-01", debit: "5" }];
    expect(changedLockedRows(lock, [closed, open], after, cols)).toEqual([]);
  });

  it("締めの中の金額が変わったら止める", () => {
    const after = [{ ...closed, debit: "100000" }, open];
    expect(changedLockedRows(lock, [closed, open], after, cols)).toHaveLength(2); // 消えた分と増えた分
  });

  it("締めの中の行が消えたら止める（取り込み直しで落ちるのを防ぐ）", () => {
    expect(changedLockedRows(lock, [closed, open], [open], cols)).toHaveLength(1);
  });

  it("締めの中に行が増えたら止める（後から差し込むのを防ぐ）", () => {
    const added = { line_id: "Z", entry_date: "2026-07-01", debit: "1" };
    expect(changedLockedRows(lock, [closed], [closed, added], cols)).toHaveLength(1);
  });

  it("締めていなければ何も止めない", () => {
    expect(changedLockedRows(undefined, [closed], [], cols)).toEqual([]);
  });

  it("同じ内容の行が複数あっても件数の増減で気づく", () => {
    const dup = { ...closed };
    expect(changedLockedRows(lock, [closed, dup], [closed], cols)).toHaveLength(1);
  });
});
