import type { Metadata } from "next";

export const dynamic = "force-dynamic";

/**
 * 一般公開のページ。**関門を置かない唯一のグループ。**
 *
 * ここにはアカウントを持たない人が来る。ナビも検索も出さない
 * ―― 作業空間の中への入口を 1 つでも出すと、押した人がログイン画面に行き着き、
 * 「見られるはずなのに見られない」と受け取られる。
 *
 * 検索エンジンには載せない。公開先は「リンクを知っている人」に配る前提で、
 * 一覧も作っていない（API 側でも `X-Robots-Tag` を返している）。
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="mx-auto max-w-5xl px-4 py-8">{children}</div>;
}
