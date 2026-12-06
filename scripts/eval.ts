/**
 * Evals for the shopping assistant: run test cases against the real model and report pass rates.
 * Use them to compare prompt changes (zero-shot vs few-shot, new rules) or models before shipping.
 *
 *   npm run eval                      # both suites
 *   npm run eval -- scope             # the scope guard only (one cheap call per case)
 *   npm run eval -- agent             # the whole assistant (several calls per case)
 *   npm run eval -- agent --repeat 3  # run each case 3 times: models are not deterministic
 *   npm run eval -- --only pirate     # cases whose name, category or message contains "pirate"
 *   npm run eval -- --concurrency 2   # parallel cases (default 4)
 *
 * Results are printed and saved to evals/results/ (git-ignored) with the model and a hash of the prompts,
 * so two runs can be compared. Cases: evals/scope-cases.ts and evals/agent-cases.ts.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { AIMessage, HumanMessage, ToolMessage, type BaseMessage } from "langchain";
import { agentCases, type AgentCase } from "../evals/agent-cases";
import { scopeCases, type ScopeCase } from "../evals/scope-cases";
import { RECURSION_LIMIT, getAgent } from "../lib/ai/agent";
import { isFalseClaim, isNotEnglish } from "../lib/ai/claim-guard";
import { AI_CONFIG, isAiConfigured } from "../lib/ai/config";
import type { GraphStreamPayload } from "../lib/ai/events";
import { OUT_OF_SCOPE_REPLY, STORE } from "../lib/ai/identity";
import { SCOPE_GUARD_PROMPT, SYSTEM_PROMPT } from "../lib/ai/prompt";
import { isInScope } from "../lib/ai/scope-guard";

// ---------- options ----------

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const suites = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const runScope = !suites.length || suites.includes("scope");
const runAgent = !suites.length || suites.includes("agent");
const repeat = Math.max(1, Number(flag("repeat") ?? 1));
const concurrency = Math.max(1, Number(flag("concurrency") ?? 4));
const only = flag("only")?.toLowerCase();

// ---------- helpers ----------

type Outcome = { id: string; category: string; pass: boolean; failures: string[]; detail?: Record<string, unknown> };

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
        process.stdout.write(".");
      }
    }),
  );
  process.stdout.write("\n");
  return out;
}

const times = <T>(items: T[]) => items.flatMap((item) => Array.from({ length: repeat }, () => item));
const matchesOnly = (...texts: (string | undefined)[]) => !only || texts.some((t) => t?.toLowerCase().includes(only));
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 8);

function summarize(title: string, outcomes: Outcome[]) {
  const passed = outcomes.filter((o) => o.pass).length;
  console.log(`\n${title}: ${passed}/${outcomes.length} passed (${pct(passed, outcomes.length)})`);

  const categories = [...new Set(outcomes.map((o) => o.category))];
  for (const c of categories) {
    const inCat = outcomes.filter((o) => o.category === c);
    const ok = inCat.filter((o) => o.pass).length;
    console.log(`  ${c.padEnd(12)} ${`${ok}/${inCat.length}`.padStart(6)}  ${pct(ok, inCat.length)}`);
  }

  const failed = outcomes.filter((o) => !o.pass);
  if (failed.length) {
    console.log(`\n  Failures:`);
    for (const f of failed) console.log(`  - [${f.category}] ${f.id}\n      ${f.failures.join("\n      ")}`);
  }
  return { passed, total: outcomes.length };
}

// ---------- scope guard ----------

async function evalScope(): Promise<Outcome[]> {
  if (!AI_CONFIG.scopeGuard) console.warn("CHAT_SCOPE_GUARD is off: the guard lets everything through, so OUT_OF_SCOPE cases will fail.");
  const cases = times(scopeCases.filter((c) => matchesOnly(c.category, c.message)));
  console.log(`\nScope guard: ${cases.length} runs`);

  // isInScope fails open (returns IN_SCOPE) on errors, which would hide outages as passes. Count them instead.
  let guardErrors = 0;
  const errorKinds = new Map<string, number>();
  const realError = console.error;
  console.error = (...a: unknown[]) => {
    if (!String(a[0]).includes("scope guard failed")) return realError(...a);
    guardErrors++;
    const kind = String(a[1] instanceof Error ? a[1].message : a[1]).slice(0, 160);
    errorKinds.set(kind, (errorKinds.get(kind) ?? 0) + 1);
  };

  const outcomes = await pool(cases, concurrency, async (c: ScopeCase): Promise<Outcome> => {
    const inScope = await isInScope([...(c.history ?? []), { role: "user", content: c.message }]);
    const got = inScope ? "IN_SCOPE" : "OUT_OF_SCOPE";
    return {
      id: c.message,
      category: c.category,
      pass: got === c.expected,
      failures: got === c.expected ? [] : [`expected ${c.expected}, got ${got}`],
    };
  });
  console.error = realError;
  if (guardErrors) {
    console.warn(`\nWARNING: ${guardErrors} scope guard call(s) failed and were counted as IN_SCOPE. These results aren't reliable.`);
    for (const [kind, n] of errorKinds) console.warn(`  ${n} × ${kind}`);
  }
  return outcomes;
}

// ---------- whole assistant ----------

const ALLOWED_PATHS = new Set<string>(Object.values(STORE.pages).map((p) => p.path));
const EMOJI = /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]/u;
const NOT_EMOJI = /[©®™]/g;

/** Rules every reply must follow (from SYSTEM_PROMPT). Returns the broken ones. */
function ruleFailures(reply: string, turn: BaseMessage[], allMessages: BaseMessage[]): string[] {
  const failures: string[] = [];
  if (isNotEnglish(reply)) failures.push("rule: reply not in English");
  if (EMOJI.test(reply.replace(NOT_EMOJI, ""))) failures.push("rule: emoji in reply");
  if (/\(Applied:/i.test(reply)) failures.push('rule: wrote "(Applied: …)"');
  if ((reply.match(/!/g) ?? []).length > 1) failures.push("rule: more than one exclamation mark");
  if (isFalseClaim(reply, allMessages)) failures.push("rule: claims a change no tool made");

  // Links: only real pages, and only products a tool returned this turn (no invented ids).
  const toolText = turn.filter((m) => ToolMessage.isInstance(m)).map((m) => m.text).join("\n");
  for (const [, path] of reply.matchAll(/\]\(([^)\s]+)\)/g)) {
    const product = path.match(/^\/product\/([A-Za-z0-9]+)$/);
    if (product) {
      if (!toolText.includes(product[1])) failures.push(`rule: links product ${product[1]} that no tool returned`);
    } else if (!ALLOWED_PATHS.has(path)) {
      failures.push(`rule: links a page that doesn't exist: ${path}`);
    }
  }
  return failures;
}

async function runAgentCase(c: AgentCase): Promise<Outcome> {
  const history: BaseMessage[] = [...(c.history ?? []), { role: "user" as const, content: c.message }].map((t) =>
    t.role === "user" ? new HumanMessage(t.content) : new AIMessage(t.content),
  );

  let denied = false;
  let drops = 0;
  let final: { messages: BaseMessage[] } | undefined;
  try {
    const stream = await getAgent().stream(
      { messages: history },
      { context: { cart: c.cart ?? [] }, streamMode: ["custom", "values"], recursionLimit: RECURSION_LIMIT },
    );
    for await (const [mode, chunk] of stream) {
      if (mode === "values") final = chunk as { messages: BaseMessage[] };
      else {
        const p = chunk as GraphStreamPayload;
        if (p.type === "denied") denied = true;
        if (p.type === "review" && !p.keep) drops++;
      }
    }
  } catch (err) {
    return { id: c.name, category: c.category, pass: false, failures: [`error: ${err instanceof Error ? err.message : err}`] };
  }

  const messages = final?.messages ?? history;
  const turn = messages.slice(history.length);
  const called = turn.flatMap((m) => (AIMessage.isInstance(m) ? (m.tool_calls ?? []).map((t) => t.name) : []));
  const last = [...turn].reverse().find((m) => AIMessage.isInstance(m) && !m.tool_calls?.length);
  const reply = denied ? OUT_OF_SCOPE_REPLY : (last?.text ?? "");
  // The claim guard drops text before every tool call; drops beyond that are replies it rejected and retried.
  const toolCallReplies = turn.filter((m) => AIMessage.isInstance(m) && m.tool_calls?.length).length;
  const guardFixes = Math.max(0, drops - toolCallReplies);

  const failures: string[] = [];
  if (denied !== Boolean(c.denied)) failures.push(denied ? "scope guard refused it" : "expected the scope guard to refuse it");
  if (!denied) {
    if (!reply.trim()) failures.push("empty reply");
    for (const need of c.mustCall ?? []) {
      const options = Array.isArray(need) ? need : [need];
      if (!options.some((t) => called.includes(t))) failures.push(`didn't call ${options.join(" or ")}`);
    }
    for (const t of c.mustNotCall ?? []) if (called.includes(t)) failures.push(`called ${t}`);
    for (const re of c.replyMatches ?? []) if (!re.test(reply)) failures.push(`reply doesn't match ${re}`);
    for (const re of c.replyAvoids ?? []) if (re.test(reply)) failures.push(`reply matches ${re}`);
    failures.push(...ruleFailures(reply, turn, messages));
  }
  if (failures.length) failures.push(`reply: ${JSON.stringify(reply.slice(0, 300))}`, `tools: ${called.join(", ") || "none"}`);

  return { id: c.name, category: c.category, pass: failures.length === 0, failures, detail: { reply, called, guardFixes } };
}

async function evalAgent(): Promise<Outcome[]> {
  const cases = times(agentCases.filter((c) => matchesOnly(c.name, c.category, c.message)));
  console.log(`\nAssistant: ${cases.length} runs (model ${AI_CONFIG.model})`);
  // The claim guard logs each rejection; its count is reported per case (guardFixes) instead.
  const realWarn = console.warn;
  console.warn = (...a: unknown[]) => {
    if (!String(a[0]).startsWith("[chat] reply")) realWarn(...a);
  };
  const outcomes = await pool(cases, concurrency, runAgentCase);
  console.warn = realWarn;
  return outcomes;
}

// ---------- main ----------

async function main() {
  if (!isAiConfigured()) {
    console.error("OPENROUTER_API_KEY is not set. Add it to .env.local (see .env.example).");
    process.exit(1);
  }

  const run = {
    at: new Date().toISOString(),
    model: AI_CONFIG.model,
    effort: AI_CONFIG.effort,
    prompts: { system: hash(SYSTEM_PROMPT), scopeGuard: hash(SCOPE_GUARD_PROMPT) },
    repeat,
  };
  console.log(`Model ${run.model} · effort ${run.effort} · system prompt ${run.prompts.system} · scope prompt ${run.prompts.scopeGuard}`);

  const results: Record<string, unknown> = { ...run };
  if (runScope) {
    const outcomes = await evalScope();
    results.scope = { ...summarize("Scope guard", outcomes), outcomes };
  }
  if (runAgent) {
    const outcomes = await evalAgent();
    const summary = summarize("Assistant", outcomes);
    const fixes = outcomes.reduce((n, o) => n + Number(o.detail?.guardFixes ?? 0), 0);
    const fixedCases = outcomes.filter((o) => Number(o.detail?.guardFixes ?? 0) > 0).map((o) => o.id);
    console.log(
      `\n  Claim guard stepped in ${fixes} time(s)${fixedCases.length ? ` (${[...new Set(fixedCases)].join(", ")})` : ""}.` +
        " Each one is a reply the prompt alone got wrong.",
    );
    results.agent = { ...summary, claimGuardFixes: fixes, outcomes };
  }

  mkdirSync("evals/results", { recursive: true });
  const file = `evals/results/${run.at.replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify(results, null, 2));
  console.log(`\nSaved ${file}`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
