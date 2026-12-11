import { describe, it, expect } from "vitest";
import { decideRole, wouldOrphan, type Member } from "./roles";

const m = (userId: string, role: Member["role"]): Member => ({
  userId,
  email: `${userId}@example.com`,
  role,
  addedAt: "2026-01-01T00:00:00.000Z",
});

describe("decideRole", () => {
  it("単体インストールは管理者（応対すべき他人がいない）", () => {
    expect(decideRole({ authConfigured: false, userId: null, members: [] })).toEqual({
      role: "admin",
      bootstrap: false,
    });
  });

  it("単体インストールでは名簿を書かない", () => {
    // 認証が無いのに名簿へ書くと、あとで認証を入れた瞬間に
    // 出所の分からない行が管理者として残る
    expect(decideRole({ authConfigured: false, userId: null, members: [] }).bootstrap).toBe(false);
  });

  it("認証運用で利用者が分からなければ何も与えない", () => {
    expect(decideRole({ authConfigured: true, userId: null, members: [m("a", "admin")] })).toEqual({
      role: "member",
      bootstrap: false,
    });
  });

  it("名簿が空なら最初の 1 人を管理者として記録する", () => {
    expect(decideRole({ authConfigured: true, userId: "a", members: [] })).toEqual({
      role: "admin",
      bootstrap: true,
    });
  });

  it("名簿にあればその役割", () => {
    const members = [m("a", "admin"), m("b", "member")];
    expect(decideRole({ authConfigured: true, userId: "b", members }).role).toBe("member");
    expect(decideRole({ authConfigured: true, userId: "a", members }).role).toBe("admin");
  });

  it("名簿にあるときは記録し直さない", () => {
    const members = [m("a", "admin")];
    expect(decideRole({ authConfigured: true, userId: "a", members }).bootstrap).toBe(false);
  });

  it("名簿があって載っていない人は一般ユーザー（既定で与えない）", () => {
    // ここを管理者に倒すと、作業空間に入れる人全員が管理者になる
    const members = [m("a", "admin")];
    expect(decideRole({ authConfigured: true, userId: "z", members })).toEqual({
      role: "member",
      bootstrap: false,
    });
  });

  it("名簿が一般ユーザーだけでも、載っていない人を管理者にしない", () => {
    const members = [m("a", "member")];
    expect(decideRole({ authConfigured: true, userId: "z", members }).role).toBe("member");
  });
});

describe("wouldOrphan", () => {
  it("最後の管理者を外すのは止める", () => {
    expect(wouldOrphan([m("a", "admin"), m("b", "member")], "a")).toBe(true);
  });

  it("管理者が 2 人いれば通す", () => {
    expect(wouldOrphan([m("a", "admin"), m("b", "admin")], "a")).toBe(false);
  });

  it("一般ユーザーを外すのは止めない", () => {
    expect(wouldOrphan([m("a", "admin"), m("b", "member")], "b")).toBe(false);
  });

  it("管理者が 0 人なら誰を外しても孤立しない", () => {
    expect(wouldOrphan([m("b", "member")], "b")).toBe(false);
  });
});
