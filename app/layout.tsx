import type { Metadata } from "next";
import { Geist, Geist_Mono, Lora } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { currentAccess } from "@/lib/accounts/context";
import { AccessGate } from "@/components/access-gate";
import { accessState } from "@/lib/auth/session";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// claude.ai の見出しセリフ（Copernicus）に寄せた近似フォント
const lora = Lora({ variable: "--font-lora", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Connect",
};

/**
 * 画面は必ずリクエストごとに作る。
 *
 * ビルド時に焼き付けると、作業空間ごとに違うはずの内容が全員に同じものとして配られる。
 * 認証がある運用では、ビルド時にログインしていない状態の画面（ログイン案内）が
 * 焼き付いて、誰も先に進めなくなる。
 */
export const dynamic = "force-dynamic";

/**
 * 画面側の関門。API 側はデータの置き場所を決める瞬間（lib/tenants/context.ts）で
 * 落ちるので、ここは **人に理由を見せる**ための層でしかない。
 * 逆に言えば、ここを外しても他人のデータは出ない。
 */
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const access = await accessState();
  const site = process.env.DEPSMIND_SITE_URL ?? "";
  const body =
    access.kind === "login" ? (
      <AccessGate
        title="ログインが必要です"
        message="要件マップと同じアカウントで入ります。ログインしてから、もう一度開いてください。"
        actionLabel="ログインへ"
        actionHref={`${site}/login`}
        withReturn
      />
    ) : access.kind === "plan" ? (
      <AccessGate
        title="このプランでは利用できません"
        message={access.reason}
        actionLabel="プランを見る"
        actionHref={`${site}/pricing`}
      />
    ) : (
      <AppShell caps={(await currentAccess()).capabilities}>{children}</AppShell>
    );

  return (
    <html
      lang="ja"
      className={`${geistSans.variable} ${geistMono.variable} ${lora.variable} h-full antialiased`}
    >
      <body className="min-h-full">{body}</body>
    </html>
  );
}
