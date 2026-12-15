import type {
  VisionExtractor,
  VisionExtractRequest,
  VisionExtraction,
  ExtractedField,
} from "@/lib/ai/types";
import { loadVisionSamples } from "@/lib/ai/scenarios";

export class MockVisionExtractor implements VisionExtractor {
  async extract(req: VisionExtractRequest): Promise<VisionExtraction> {
    const file = await loadVisionSamples();
    const name = req.source.filename;
    const forObject = file.samples.filter((s) => s.object === req.object);
    const sample =
      forObject.find((s) => s.match.some((k) => name.includes(k))) ??
      forObject[0];
    if (!sample) return { fields: [] };

    const fields: ExtractedField[] = [];
    for (const a of req.attributes) {
      const v = sample.extract[a.name];
      if (v !== undefined) fields.push({ attribute: a.name, value: v });
    }
    return { fields, note: sample.note };
  }
}
