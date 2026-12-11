/**
 * 静的に書き出す公開ページの見た目。**Tailwind を使わず、使うクラスだけを自分で書く。**
 *
 * 書き出した HTML は別サーバ（nginx / Cloudflare / 静的ホスティング）に置く前提なので、
 * アプリのビルド成果物に依存させない ―― 依存させると、配った先で見た目だけ壊れる。
 *
 * **ここに無いクラスを部品が使い始めたら、`css.test.ts` が落ちる。**
 * 静かに崩れた見た目は誰も直さないので、うるさく落とす。
 */
export const PUBLIC_CSS = `
:root{--fg:#1b1b1f;--muted:#6b6b76;--border:#e3e3e8;--card:#fff;--bg:#fafafa}
@media(prefers-color-scheme:dark){:root{--fg:#ececf1;--muted:#a1a1ab;--border:#2e2e36;--card:#1b1b1f;--bg:#131316}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);
  font-family:system-ui,-apple-system,"Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif;
  -webkit-font-smoothing:antialiased;line-height:1.5}
h1{margin:0}
p{margin:0}
.mx-auto{margin-left:auto;margin-right:auto}
.max-w-5xl{max-width:64rem}
.px-4{padding-left:1rem;padding-right:1rem}
.py-8{padding-top:2rem;padding-bottom:2rem}
.p-4{padding:1rem}
.relative{position:relative}
.flex{display:flex}
.grid{display:grid}
.flex-col{flex-direction:column}
.flex-wrap{flex-wrap:wrap}
.flex-1{flex:1 1 0%}
.items-center{align-items:center}
.items-end{align-items:flex-end}
.justify-end{justify-content:flex-end}
.text-center{text-align:center}
.gap-1{gap:.25rem}
.gap-2{gap:.5rem}
.gap-3{gap:.75rem}
.gap-4{gap:1rem}
.gap-x-4{column-gap:1rem}
.gap-y-1{row-gap:.25rem}
.space-y-1>*+*{margin-top:.25rem}
.space-y-1\\.5>*+*{margin-top:.375rem}
.space-y-2>*+*{margin-top:.5rem}
.space-y-5>*+*{margin-top:1.25rem}
.mb-0\\.5{margin-bottom:.125rem}
.ml-1\\.5{margin-left:.375rem}
.w-full{width:100%}
.w-16{width:4rem}
.w-32{width:8rem}
.h-full{height:100%}
.h-36{height:9rem}
.h-4{height:1rem}
.min-h-full{min-height:100%}
.min-w-0{min-width:0}
.size-3{width:.75rem;height:.75rem}
.size-32{width:8rem;height:8rem}
.shrink-0{flex-shrink:0}
.border{border:1px solid var(--border)}
.rounded-sm{border-radius:.125rem}
.rounded-t-sm{border-radius:.125rem .125rem 0 0}
.rounded-lg{border-radius:.5rem}
.rounded-full{border-radius:9999px}
.overflow-hidden{overflow:hidden}
.bg-card{background:var(--card)}
.bg-muted{background:color-mix(in srgb,var(--fg) 8%,transparent)}
.text-muted-foreground{color:var(--muted)}
.text-\\[10px\\]{font-size:10px}
.text-xs{font-size:.75rem}
.text-sm{font-size:.875rem}
.text-xl{font-size:1.25rem}
.text-3xl{font-size:1.875rem}
.text-right{text-align:right}
.font-normal{font-weight:400}
.font-medium{font-weight:500}
.font-semibold{font-weight:600}
.tracking-tight{letter-spacing:-.015em}
.tabular-nums{font-variant-numeric:tabular-nums}
.truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.antialiased{-webkit-font-smoothing:antialiased}
.absolute{position:absolute}
.inset-4{top:1rem;right:1rem;bottom:1rem;left:1rem}
.justify-between{justify-content:space-between}
.justify-center{justify-content:center}
.gap-0\\.5{gap:.125rem}
.h-5{height:1.25rem}
.h-6{height:1.5rem}
.w-14{width:3.5rem}
.w-28{width:7rem}
.size-2\\.5{width:.625rem;height:.625rem}
.max-w-md{max-width:28rem}
.max-w-lg{max-width:32rem}
.mt-1{margin-top:.25rem}
.px-1{padding-left:.25rem;padding-right:.25rem}
.px-2{padding-left:.5rem;padding-right:.5rem}
.px-5{padding-left:1.25rem;padding-right:1.25rem}
.py-4{padding-top:1rem;padding-bottom:1rem}
.font-bold{font-weight:700}
.text-4xl{font-size:2.25rem}
.text-white{color:#fff}
@media(min-width:640px){.sm\\:grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}}
`.trim();
