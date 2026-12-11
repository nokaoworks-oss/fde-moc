import { AppShell } from "@/components/app-shell";
import { currentAccess } from "@/lib/accounts/context";
import { AccessGate } from "@/components/access-gate";
import { accessState } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * 画面側の関門。API 側はデータの置き場所を決める瞬間（lib/tenants/context.ts）で
 * 落ちるので、ここは **人に理由を見せる**ための層でしかない。
 * 逆に言えば、ここを外しても他人のデータは出ない。
 *
 * 一般公開のダッシュボードは `(public)` 側にあり、ここを通らない。
 */
export default async function WorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const access = await accessState();
  const site = process.env.DEPSMIND_SITE_URL ?? "";
  if (access.kind === "login")
    return (
      <AccessGate
        title="ログインが必要です"
        message="要件マップと同じアカウントで入ります。ログインしてから、もう一度開いてください。"
        actionLabel="ログインへ"
        actionHref={`${site}/login`}
        withReturn
      />
    );
  if (access.kind === "plan")
    return (
      <AccessGate
        title="このプランでは利用できません"
        message={access.reason}
        actionLabel="プランを見る"
        actionHref={`${site}/pricing`}
      />
    );
  return <AppShell caps={(await currentAccess()).capabilities}>{children}</AppShell>;
}
