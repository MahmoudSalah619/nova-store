import { readFileSync } from "node:fs";
import path from "node:path";
import { CITIES } from "@/lib/checkout";
import { STORE } from "../identity";
import type { Skill } from "./types";

/**
 * Skills are Markdown files in this folder: a name and description between "---" lines, then the playbook.
 * "{currency}" in a playbook becomes the store's currency, and "{cities}" the cities it delivers to. They're loaded whole (not through document
 * search), because following half a playbook is worse than not having it.
 */
function readSkill(file: string): Skill {
  // next.config.ts lists these files in outputFileTracingIncludes so they're deployed with the chat route.
  const raw = readFileSync(path.join(process.cwd(), "lib/ai/skills", file), "utf8").replace(/\r\n/g, "\n");
  const match = raw.match(/^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]+)$/);
  if (!match) throw new Error(`Skill ${file} needs "name" and "description" between "---" lines, then instructions`);
  const [, name, description, body] = match;
  return { name, description, instructions: body.trim().replaceAll("{currency}", STORE.currency).replaceAll("{cities}", CITIES.join(", ")) };
}

/**
 * Every skill the assistant can load. To add one, write a file like order-management.md and list it here.
 * Skills must stay inside the store's scope: the scope guard still refuses anything else.
 */
export const SKILLS: readonly Skill[] = ["order-management.md", "refund-management.md", "product-analysis.md", "checkout.md"].map(readSkill);

export const SKILL_NAMES = SKILLS.map((s) => s.name) as [string, ...string[]];

export function getSkill(name: string): Skill | undefined {
  return SKILLS.find((s) => s.name === name);
}

/** The short list that goes in the system prompt. */
export const SKILL_CATALOG = SKILLS.map((s) => `- ${s.name}: ${s.description}`).join("\n");
