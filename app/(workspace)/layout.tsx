import { AppShell } from "@/components/app-shell";
import { currentAccess } from "@/lib/accounts/context";
import { AccessGate } from "@/components/access-gate";
import { accessState } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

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
