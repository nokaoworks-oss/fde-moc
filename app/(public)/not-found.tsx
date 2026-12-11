/**
 * 公開ページが見つからないとき。**404 を返しつつ、理由を人の言葉で出す。**
 * Next の既定の 404 だと、リンクを受け取った住民には何が起きたのか分からない。
 */
export default function PublicNotFound() {
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-semibold">このページは公開されていません</h1>
      <p className="text-sm text-muted-foreground">
        リンクが間違っているか、公開が終了しています。リンクを配った担当にご確認ください。
      </p>
    </div>
  );
}
