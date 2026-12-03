/** Turns texts into vectors with OpenRouter's OpenAI-compatible embeddings endpoint, using the same key as the chat model. */
import { OpenAIEmbeddings } from "@langchain/openai";
import { AI_CONFIG } from "@/lib/ai/config";

// Created on first use: the constructor throws without an API key.
let client: OpenAIEmbeddings | null = null;

export function embed(texts: string[]): Promise<number[][]> {
  client ??= new OpenAIEmbeddings({
    model: AI_CONFIG.embeddingModel,
    apiKey: process.env.OPENROUTER_API_KEY,
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
    encodingFormat: "float",
    // Keep the line breaks between a chunk's title, section and text.
    stripNewLines: false,
    timeout: 10_000,
    // One retry: a slow or dropped connection would otherwise push document search down to keyword matching.
    maxRetries: 1,
  });
  return client.embedDocuments(texts);
}
