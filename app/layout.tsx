import type { Metadata } from "next";
import { Geist, Geist_Mono, Lora } from "next/font/google";
import "./globals.css";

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
 * 器だけ。**関門はここに置かない。**
 *
 * 作業空間の画面（`(workspace)`）はログインと作業空間の解決が要るが、
 * 一般公開のダッシュボード（`(public)`）は **アカウントを持たない人が開く**。
 * 同じ層で関門をかけると、公開したはずの画面がログイン案内になる。
 * だから関門はそれぞれのグループのレイアウトに下ろしてある。
 */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="ja"
      className={`${geistSans.variable} ${geistMono.variable} ${lora.variable} h-full antialiased`}
    >
      <body className="min-h-full">{children}</body>
    </html>
  );
}
