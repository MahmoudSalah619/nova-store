import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
import { AIMessage, HumanMessage, ToolMessage, type BaseMessage } from "langchain";

/**
 * Use-case tags for LangSmith, so you can filter the runs list by what customers use the assistant for.
 * One run is one chat message and can have several tags. They come from the tool calls that succeeded.
 * A new tool needs an entry here, or its use isn't counted.
 */
const TOOL_TAGS: Record<string, string> = {
  search_products: "product_search",
  list_categories: "product_search",
  list_subcategories: "product_search",
  list_brands: "product_search",
  get_category_brands: "product_search",
  get_brand_overview: "product_search",
  find_related_products: "product_search",
  get_product_details: "product_info",
  get_product_reviews: "product_info",
  add_to_cart: "cart_addition",
  update_cart_quantity: "cart_update",
  remove_from_cart: "cart_removal",
  get_my_wishlist: "wishlist",
  add_to_wishlist: "wishlist",
  remove_from_wishlist: "wishlist",
  prepare_checkout: "checkout",
  get_my_orders: "orders_account",
  get_my_addresses: "orders_account",
  get_account_status: "orders_account",
  search_store_docs: "store_policy",
};

function failed(m: ToolMessage) {
  if (m.status === "error") return true;
  try {
    return Boolean(JSON.parse(m.text)?.error);
  } catch {
    return false;
  }
}

/** The tags for a finished turn, from the graph's final state. */
export function useCaseTags(state: { messages?: BaseMessage[]; denied?: boolean }): string[] {
  if (state.denied) return ["out_of_scope"];
  const messages = state.messages ?? [];
  const turn = messages.slice(messages.findLastIndex((m) => HumanMessage.isInstance(m)) + 1);
  const calls = new Map(turn.flatMap((m) => (AIMessage.isInstance(m) ? (m.tool_calls ?? []) : [])).map((c) => [c.id, c]));

  const tags = new Set<string>();
  /** Products looked at closely. Two or more in one message counts as comparing. */
  const viewed = new Set<string>();
  for (const m of turn) {
    if (!ToolMessage.isInstance(m) || failed(m)) continue;
    const call = calls.get(m.tool_call_id);
    const tag = call && TOOL_TAGS[call.name];
    if (!tag) continue;
    tags.add(tag);
    if (tag === "product_info" && call.args.productId) viewed.add(call.args.productId);
  }
  if (viewed.size > 1) tags.add("comparing");
  return [...tags];
}

/** LangSmith's tracer, adding the tags to the top-level run just before its final update is sent. */
export class UseCaseTracer extends LangChainTracer {
  async onRunUpdate(run: Parameters<LangChainTracer["onRunUpdate"]>[0]) {
    if (!run.parent_run_id && run.outputs) run.tags = [...new Set([...(run.tags ?? []), ...useCaseTags(run.outputs)])];
    await super.onRunUpdate(run);
  }
}

/** Pass as `callbacks` to the agent. Empty when tracing is off, so nothing is sent. */
export const tracingCallbacks = () => (process.env.LANGSMITH_TRACING === "true" ? [new UseCaseTracer()] : []);
