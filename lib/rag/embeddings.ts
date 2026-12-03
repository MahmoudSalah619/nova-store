/** Turns texts into vectors with OpenRouter's embeddings endpoint, using the same key as the chat model. */
import { AI_CONFIG } from "@/lib/ai/config";

export async function embed(texts: string[]): Promise<number[][]> {
  // One retry: a slow or dropped connection would otherwise push document search down to keyword matching.
  let res = await request(texts).catch(() => null);
  // Other errors (bad key, unknown model) would fail the same way again.
  if (!res || res.status === 429 || res.status >= 500) res = await request(texts);
  if (!res.ok) throw new Error(`Embeddings request failed: ${res.status}`);
  const body: { data?: { index: number; embedding: number[] }[] } = await res.json();
  if (body.data?.length !== texts.length) throw new Error("Embeddings response is missing vectors");
  return [...body.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

function request(texts: string[]) {
  return fetch("https://openrouter.ai/api/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: AI_CONFIG.embeddingModel, input: texts }),
    signal: AbortSignal.timeout(10_000),
  });
}
