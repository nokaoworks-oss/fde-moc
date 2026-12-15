export type Role = "admin" | "member";

export type Member = {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
  addedAt: string;
  lastSeenAt: string;
  idpGroups: string[];
};

export type RoleInput = {
  authConfigured: boolean;
  userId: string | null;
  email?: string;
  members: Member[];
  serviceAdmins?: readonly string[];
};

export type RoleDecision = {
  role: Role;
  enroll: boolean;
};

function normEmail(s: string): string {
  return s.trim().toLowerCase();
}

export function isServiceAdmin(email: string, serviceAdmins: readonly string[]): boolean {
  const e = normEmail(email);
  if (e === "") return false;
  return serviceAdmins.map(normEmail).includes(e);
}

export function decideRole(input: RoleInput): RoleDecision {
  if (!input.authConfigured) return { role: "admin", enroll: false };

  if (!input.userId) return { role: "member", enroll: false };

  const named = (input.serviceAdmins ?? []).filter((e) => e.trim() !== "");

  if (isServiceAdmin(input.email ?? "", named)) return { role: "admin", enroll: false };

  const found = input.members.find((m) => m.userId === input.userId);
  if (found) return { role: found.role, enroll: false };

  if (input.members.length === 0 && named.length === 0) return { role: "admin", enroll: true };

  return { role: "member", enroll: true };
}

export function needsIdentityRefresh(input: {
  member: Member | undefined;
  email: string;
  displayName: string;
  idpGroups: string[] | null;
  nowMs: number;
  staleMs?: number;
}): boolean {
  const m = input.member;
  if (!m) return false;
  if (m.email !== input.email || m.displayName !== input.displayName) return true;
  if (input.idpGroups !== null && !sameList(m.idpGroups, input.idpGroups)) return true;
  const seen = Date.parse(m.lastSeenAt);
  if (Number.isNaN(seen)) return true;
  return input.nowMs - seen >= (input.staleMs ?? 5 * 60_000);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function wouldOrphan(members: Member[], userId: string): boolean {
  const admins = members.filter((m) => m.role === "admin");
  return admins.length === 1 && admins[0].userId === userId;
}
