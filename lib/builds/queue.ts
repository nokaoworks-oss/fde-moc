import { runBuild } from "@/lib/builds/run";
import type { Build } from "@/lib/builds/store";

/**
 * ビルドを **積む** 口。server 専用。
 *
 * いまは積んだ先で即座に走らせる（＝手元の単体インストールでは今までどおり同期実行）。
 * 分けてあるのは、製品版で走らせ方が変わるため。
 *
 * **リクエストの中で長い処理を走らせる形は、複数台構成では成り立たない。**
 * ECS のようにタスクを入れ替える構成だと、デプロイのたびにビルドが途中で切れる。
 * また、スケジュールを時計で起こすには、リクエストと無関係に走る主体が要る。
 * 製品版ではここが「キューに積む」になり、ワーカーが拾って `runBuild` を呼ぶ。
 *
 * `runBuild` 自体は変えない ―― 走らせ方が変わるだけで、やることは同じ。
 *
 * 呼び出し側が壊れないのは、**画面がビルドの状態を DB から読んでいる**から
 * （`lib/builds/store.ts`）。積んだ直後に完了していなくても、画面は状態を見るだけでよい。
 */
export async function submitBuild(input: {
  target: string;
  executor: string;
  branch: string;
}): Promise<Build> {
  return runBuild(input);
}
