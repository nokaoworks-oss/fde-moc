import { describe, it, expect } from "vitest";
import {
  decideRole,
  isServiceAdmin,
  needsIdentityRefresh,
  wouldOrphan,
  type Member,
} from "./roles";

const m = (userId: string, role: Member["role"], over: Partial<Member> = {}): Member => ({
  userId,
  email: `${userId}@example.com`,
  displayName: "",
  role,
  addedAt: "2026-01-01T00:00:00.000Z",
  lastSeenAt: "",
  idpGroups: [],
  ...over,
});

describe("decideRole", () => {
  it("単体インストールは管理者（応対すべき他人がいない）", () => {
    expect(decideRole({ authConfigured: false, userId: null, members: [] })).toEqual({
      role: "admin",
      enroll: false,
    });
  });

  it("単体インストールでは名簿を書かない", () => {
    // 認証が無いのに名簿へ書くと、あとで認証を入れた瞬間に
    // 出所の分からない行が管理者として残る
    expect(decideRole({ authConfigured: false, userId: null, members: [] }).enroll).toBe(false);
  });

  it("認証運用で利用者が分からなければ何も与えない", () => {
    expect(decideRole({ authConfigured: true, userId: null, members: [m("a", "admin")] })).toEqual({
      role: "member",
      enroll: false,
    });
  });

  it("名簿が空なら最初の 1 人を管理者として記録する", () => {
    expect(decideRole({ authConfigured: true, userId: "a", members: [] })).toEqual({
      role: "admin",
      enroll: true,
    });
  });

  it("名簿にあればその役割", () => {
    const members = [m("a", "admin"), m("b", "member")];
    expect(decideRole({ authConfigured: true, userId: "b", members }).role).toBe("member");
    expect(decideRole({ authConfigured: true, userId: "a", members }).role).toBe("admin");
  });

  it("名簿にあるときは記録し直さない", () => {
    const members = [m("a", "admin")];
    expect(decideRole({ authConfigured: true, userId: "a", members }).enroll).toBe(false);
  });

  it("名簿があって載っていない人は、一般ユーザーとして載せる", () => {
    // 役割を管理者に倒すと、作業空間に入れる人全員が管理者になる。
    // 載せること自体は安全（付与がゼロなので何も開けない）で、
    // 載せないと SSO では管理者が利用者 id を知る手段が無い
    const members = [m("a", "admin")];
    expect(decideRole({ authConfigured: true, userId: "z", members })).toEqual({
      role: "member",
      enroll: true,
    });
  });

  it("名簿が一般ユーザーだけでも、載っていない人を管理者にしない", () => {
    const members = [m("a", "member")];
    expect(decideRole({ authConfigured: true, userId: "z", members }).role).toBe("member");
  });

  it("運営者が指名した人は、名簿が空でなくても管理者になる", () => {
    // SSO では最初に入ってくるのが管理者とは限らない
    const members = [m("a", "member")];
    expect(
      decideRole({
        authConfigured: true,
        userId: "z",
        email: "Boss@Example.com",
        members,
        serviceAdmins: ["boss@example.com"],
      }),
    ).toEqual({ role: "admin", enroll: false });
  });

  it("指名された人は名簿に載せない（環境変数から外せば、その場で管理者でなくなる）", () => {
    // 載せると、運営者のアクセスを切ったつもりが管理者の行として残る
    expect(
      decideRole({
        authConfigured: true,
        userId: "z",
        email: "boss@example.com",
        members: [],
        serviceAdmins: ["boss@example.com"],
      }).enroll,
    ).toBe(false);
  });

  it("名簿に一般ユーザーとして載っていても、指名があれば管理者", () => {
    // 名簿が勝つと、作業空間の中の人が運営者の指名を外せてしまう
    const members = [m("z", "member", { email: "boss@example.com" })];
    expect(
      decideRole({
        authConfigured: true,
        userId: "z",
        email: "boss@example.com",
        members,
        serviceAdmins: ["boss@example.com"],
      }).role,
    ).toBe("admin");
  });

  it("指名があるとき、名簿が空でも指名外の人は一般ユーザー", () => {
    // ここを従来どおり「空なら先着が管理者」にすると、
    // 指名した人より先に職員が 1 人入っただけで指名が無意味になる
    expect(
      decideRole({
        authConfigured: true,
        userId: "z",
        email: "staff@example.com",
        members: [],
        serviceAdmins: ["boss@example.com"],
      }),
    ).toEqual({ role: "member", enroll: true });
  });

  it("メールが分からなければ指名は効かない（空同士を一致させない）", () => {
    expect(
      decideRole({
        authConfigured: true,
        userId: "z",
        members: [m("a", "member")],
        serviceAdmins: ["", "  "],
      }).role,
    ).toBe("member");
  });
});

describe("isServiceAdmin", () => {
  it("大文字小文字と前後の空白を吸収する", () => {
    expect(isServiceAdmin(" Boss@Example.com ", ["boss@example.com"])).toBe(true);
  });

  it("空のメールは誰とも一致しない", () => {
    expect(isServiceAdmin("", ["", "boss@example.com"])).toBe(false);
  });

  it("指名が無ければ常に偽", () => {
    expect(isServiceAdmin("boss@example.com", [])).toBe(false);
  });
});

describe("needsIdentityRefresh", () => {
  const base = {
    email: "a@example.com",
    displayName: "能登 太郎",
    idpGroups: null,
    nowMs: Date.parse("2026-01-01T00:10:00.000Z"),
  };
  const known = m("a", "member", {
    email: "a@example.com",
    displayName: "能登 太郎",
    lastSeenAt: "2026-01-01T00:09:00.000Z",
  });

  it("変わっていなくて新しければ書かない（毎リクエストで書き込まない）", () => {
    expect(needsIdentityRefresh({ ...base, member: known })).toBe(false);
  });

  it("氏名が変われば書く", () => {
    expect(needsIdentityRefresh({ ...base, member: known, displayName: "能登 花子" })).toBe(true);
  });

  it("メールが変われば書く", () => {
    expect(needsIdentityRefresh({ ...base, member: known, email: "b@example.com" })).toBe(true);
  });

  it("しばらく経っていれば最終ログインを書き直す", () => {
    expect(
      needsIdentityRefresh({ ...base, member: known, nowMs: Date.parse("2026-01-01T00:20:00.000Z") }),
    ).toBe(true);
  });

  it("一度も入っていない人（最終ログインが空）は書く", () => {
    expect(needsIdentityRefresh({ ...base, member: m("a", "member") })).toBe(true);
  });

  it("IdP のグループが変われば書く", () => {
    const withGroups = m("a", "member", {
      email: "a@example.com",
      displayName: "能登 太郎",
      lastSeenAt: "2026-01-01T00:09:00.000Z",
      idpGroups: ["税務課"],
    });
    expect(needsIdentityRefresh({ ...base, member: withGroups, idpGroups: ["健康推進課"] })).toBe(true);
  });

  it("IdP が未設定（null）なら、グループの違いでは書かない", () => {
    const withGroups = m("a", "member", {
      email: "a@example.com",
      displayName: "能登 太郎",
      lastSeenAt: "2026-01-01T00:09:00.000Z",
      idpGroups: ["税務課"],
    });
    expect(needsIdentityRefresh({ ...base, member: withGroups, idpGroups: null })).toBe(false);
  });

  it("名簿に無い人は書かない（載せるのは enroll の仕事）", () => {
    expect(needsIdentityRefresh({ ...base, member: undefined })).toBe(false);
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
