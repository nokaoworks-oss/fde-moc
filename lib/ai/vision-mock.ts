import type {
  VisionExtractor,
  VisionExtractRequest,
  VisionExtraction,
  ExtractedField,
} from "@/lib/ai/types";
import { loadVisionSamples } from "@/lib/ai/scenarios";

/**
 * 汎用モック Vision エンジン。実際の画像は読まず、defs/vision-samples.json の台本から
 * 「Vision が抽出したであろう値」を返す（既存の AI モックと同じ思想＝コードは汎用・値はdefs）。
 * 台本はファイル名キーワード or 対象オブジェクトで選び、要求された属性だけに絞って返す。
 */
export class MockVisionExtractor implements VisionExtractor {
  async extract(req: VisionExtractRequest): Promise<VisionExtraction> {
    const file = await loadVisionSamples();
    const name = req.source.filename;
    const forObject = file.samples.filter((s) => s.object === req.object);
    const sample =
      forObject.find((s) => s.match.some((k) => name.includes(k))) ??
      forObject[0];
    if (!sample) return { fields: [] };

    // 要求属性のうち、台本に値があるものだけを採用（無い属性は捏造しない）
    const fields: ExtractedField[] = [];
    for (const a of req.attributes) {
      const v = sample.extract[a.name];
      if (v !== undefined) fields.push({ attribute: a.name, value: v });
    }
    return { fields, note: sample.note };
  }
}
