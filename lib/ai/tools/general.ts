/**
 * General tools: store documents, navigation, arithmetic and time.
 * None of these call the store API. Document search calls the embeddings endpoint (lib/rag).
 */
import { tool } from "langchain";
import { z } from "zod";
import { searchDocs } from "@/lib/rag/search";
import { STORE, type StorePage } from "../identity";
import { clientAction, result, safely, status, type Runtime } from "./shared";

const pageNames = Object.keys(STORE.pages) as [StorePage, ...StorePage[]];

export const searchStoreDocs = tool(
  async ({ query }, runtime: Runtime) =>
    safely(async () => {
      status(runtime, "Checking store information…");
      const { chunks } = await searchDocs(query);
      return result({
        store: STORE.name,
        passages: chunks.map(({ source, title, section, text }) => ({ source, title, section, text })),
        ...(chunks.length ? {} : { message: "Nothing in the store documents matches. Say you don't know." }),
      });
    }),
  {
    name: "search_store_docs",
    description:
      "Search the store's documents: payment, delivery times and shipping, returns, refunds and exchanges, warranty, " +
      "accounts and privacy, orders and cancelling, cart and wishlist, prices and discounts, stock and reviews, sizes, " +
      "product care and electronics setup, contacting support, and what the store sells. Use this for any question about the store or how shopping on the site works. " +
      "Passages may be only loosely related: use the ones that answer the question and ignore the rest.",
    schema: z.object({ query: z.string().min(1).describe("What you need to know, as a short question in English") }),
  },
);

export const openPage = tool(
  async ({ page, productId }, runtime: Runtime) => {
    const path = page === "product" ? `/product/${productId}` : STORE.pages[page].path;
    if (page === "product" && !productId) return result({ error: "productId is required for page=product" });
    clientAction(runtime, { type: "navigate", page, path });
    return result({ opened: path });
  },
  {
    name: "open_page",
    description:
      "Open a page of the store in the user's browser. Use only when the user asks to go somewhere " +
      `(e.g. "take me to checkout", "show me my orders"). Pages: ${pageNames
        .map((p) => `${p} (${STORE.pages[p].description})`)
        .join("; ")}; product (one product page, needs productId).`,
    schema: z.object({
      page: z.enum([...pageNames, "product"]),
      productId: z.string().optional().describe("Required when page is 'product'."),
    }),
  },
);

export const calculate = tool(
  async ({ operation, a, b }) => {
    const value = {
      add: a + b,
      subtract: a - b,
      multiply: a * b,
      divide: b === 0 ? NaN : a / b,
      percent_of: (a / 100) * b,
      percent_change: a === 0 ? NaN : ((b - a) / a) * 100,
    }[operation];
    if (!Number.isFinite(value)) return result({ error: "Not a valid calculation (division by zero?)" });
    return result({ operation, a, b, result: Math.round(value * 100) / 100 });
  },
  {
    name: "calculate",
    description:
      "Exact arithmetic for shopping questions: totals for several items, savings, splitting a price. " +
      "percent_of = a% of b. percent_change = change from a to b, in %. Use instead of doing math in your head.",
    schema: z.object({
      operation: z.enum(["add", "subtract", "multiply", "divide", "percent_of", "percent_change"]),
      a: z.number(),
      b: z.number(),
    }),
  },
);

export const getCurrentTime = tool(
  async () =>
    result({
      now: new Date().toLocaleString("en-US", {
        timeZone: "Africa/Cairo",
        dateStyle: "full",
        timeStyle: "short",
      }),
      timeZone: "Africa/Cairo",
    }),
  {
    name: "get_current_time",
    description: "The current date and time in Egypt. Use for questions like 'how long ago did I order'.",
    schema: z.object({}),
  },
);

export const generalTools = [searchStoreDocs, openPage, calculate, getCurrentTime];
