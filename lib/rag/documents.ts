/**
 * Loads the store documents in knowledge/*.md and splits them into chunks, one per "##" section.
 * The "#" title is kept on every chunk so a short section still says what it's about.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export type Chunk = {
  /** File name, e.g. "returns.md" */
  source: string;
  /** The document's "#" title */
  title: string;
  /** The section's "##" heading ("" for text before the first one) */
  section: string;
  text: string;
};

export function chunkMarkdown(source: string, markdown: string): Chunk[] {
  const title = markdown.match(/^#\s+(.+)$/m)?.[1].trim() ?? source.replace(/\.md$/, "");
  const chunks: Chunk[] = [];
  let section = "";
  let lines: string[] = [];
  const flush = () => {
    const text = lines.join("\n").trim();
    if (text) chunks.push({ source, title, section, text });
    lines = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      flush();
      section = heading[1].trim();
    } else if (!/^#\s/.test(line)) {
      lines.push(line);
    }
  }
  flush();
  return chunks;
}

export async function loadChunks(): Promise<Chunk[]> {
  // next.config.ts lists this folder in outputFileTracingIncludes so it's deployed with the chat route.
  const dir = path.join(process.cwd(), "knowledge");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  const perFile = await Promise.all(files.map(async (f) => chunkMarkdown(f, await readFile(path.join(dir, f), "utf8"))));
  return perFile.flat();
}
