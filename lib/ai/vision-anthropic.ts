import Anthropic from "@anthropic-ai/sdk";
import type {
  VisionExtractor,
  VisionExtractRequest,
  VisionExtraction,
} from "@/lib/ai/types";
import { visionExtraction } from "@/lib/ai/types";

/**
 * 本物の Vision エンジン（Anthropic SDK）。アップロードされた画像/PDF を読み、
 * 対象オブジェクトの属性（defs 由来）を JSON で抽出する。
 * 「何を探すか」は引数の attributes から組み立て、業務固有の文言はコードに持たない。
 * ANTHROPIC_API_KEY があるときだけ index.ts から使われる。
 */
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-4-8";

export class AnthropicVisionExtractor implements VisionExtractor {
  private client = new Anthropic();

  async extract(req: VisionExtractRequest): Promise<VisionExtraction> {
    const spec = req.attributes
      .map((a) => {
        const opts = a.options ? `（候補: ${a.options.join(" / ")}）` : "";
        return `- ${a.name} (${a.label}, 型: ${a.type})${opts}`;
      })
      .join("\n");

    const prompt =
      `この書類から以下の項目を読み取り、JSON で返してください。\n` +
      `形式: {"fields":[{"attribute":"属性名","value":値}], "note":"備考(任意)"}\n` +
      `読み取れない項目は省略してください（推測で埋めない）。日付は YYYY-MM-DD。\n\n` +
      `抽出対象:\n${spec}`;

    const source = req.source;
    const docBlock =
      source.mediaType === "application/pdf"
        ? ({
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: source.dataBase64,
            },
          } as const)
        : ({
            type: "image",
            source: {
              type: "base64",
              media_type:
                source.mediaType as Anthropic.Base64ImageSource["media_type"],
              data: source.dataBase64,
            },
          } as const);

    const res = await this.client.messages.create({
      model: MODEL,
      max_tokens: 4096,
      messages: [
        {
          role: "user",
          // ドキュメント/画像はテキストの前に置く
          content: [docBlock, { type: "text", text: prompt }],
        },
      ],
    });

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    return visionExtraction.parse(JSON.parse(json));
  }
}
