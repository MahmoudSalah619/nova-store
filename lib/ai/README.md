# Nova Assistant (AI)

A LangGraph agent (`@langchain/langgraph`, with LangChain models and tools) that answers questions about the Nova store only. It calls the LLM through OpenRouter (`@langchain/openrouter`), so any OpenRouter model with tool calling works.

## Setup

1. Copy `.env.example` to `.env.local`.
2. Set `OPENROUTER_API_KEY` (get one at https://openrouter.ai/keys). Optionally set `CHAT_MODEL` to another OpenRouter model id.
3. Restart `npm run dev`. Without a key the chat button still shows, replies say the assistant is unavailable, and the server log explains why.

## How a message flows

```
ChatWidget (browser)                      components/chat/
  └─ POST /api/chat  { messages, cart }   app/api/chat/route.ts
       1. validate body, length and rate limit
       2. verify the sign-in token  ─────► Route API /auth/verifyToken
       3. graph.stream()  ──────────────► agent.ts  (LangGraph StateGraph)
            guard ── out of scope ──► "denied" event, fixed reply from identity.ts
              └─► agent ⇄ tools        model call with tools / LangGraph ToolNode
                    └─ over the limits ─► finish   final reply without tools
            └─ tools call the store API, write status + actions
  ◄── NDJSON events: text | status | action | denied | error | done
  └─ applies actions (cart, wishlist refresh, navigation)
```

## Files

| File | What it owns |
|---|---|
| `config.ts` | Model, fallback models, effort, limits (calls per turn, message size, rate limit), feature switches. |
| `model.ts` | Creates the chat model (OpenRouter). The only file that knows the provider. |
| `identity.ts` | Store name, page list, and the fixed out-of-scope reply. |
| `prompt.ts` | The agent's system prompt and the scope-guard prompt. |
| `scope-guard.ts` | Layer 1 of scope enforcement: the classifier the graph's `guard` node runs. |
| `agent.ts` | The LangGraph graph: guard → agent ⇄ tools → finish, call limits, live page state. |
| `context.ts` | Per-request data tools can read (token, verified user, cart). Never sent to the model. |
| `events.ts` | The stream protocol and the allow-list of browser actions. |
| `tools/general.ts` | Store document search, open a page, calculator, current time. |
| `tools/catalog.ts` | Public API: products, categories, subcategories, brands, reviews. |
| `tools/account.ts` | Signed-in API: account status, wishlist (read/add/remove), orders, addresses. |
| `tools/cart.ts` | The browser cart: view, add, change quantity, remove. |
| `tools/checkout.ts` | `prepare_checkout`: checks shipping details and the cart, then shows an order preview (see Checkout in the chat). |
| `tools/shared.ts` | Helpers: authed API calls, error wrapping, product summaries, status/actions. |
| `tools/skills.ts` | `load_skill`: returns a skill's full playbook. |
| `skills/` | The playbooks: `order-management`, `refund-management`, `product-analysis`. |

## Store documents (RAG)

Policies and store facts are Markdown files in `knowledge/`. **Edit them there.** `search_store_docs` returns the most relevant sections, and the model answers from those.

- `lib/rag/documents.ts` splits each file with LangChain's `RecursiveCharacterTextSplitter`: one chunk per `##` section, and a section over 1,000 characters is split further.
- `lib/rag/embeddings.ts` embeds text with LangChain's `OpenAIEmbeddings`, pointed at OpenRouter (`EMBEDDING_MODEL`).
- `lib/rag/graph-store.ts` searches the copy in Memgraph. `npm run graph:docs` loads it as `(:Document)-[:HAS_SECTION]->(:DocSection)` with a vector index.
- `lib/rag/search.ts` uses Memgraph first. If it's off, empty or older than the files, vectors are built and compared in memory. If embeddings fail, sections are ranked by shared words (English only).

After editing a document, run `npm run graph:docs` and restart the server (a skill edit needs only the restart). The assistant repeats what the documents say. **The current policies are made-up demo content** (including the support address); replace them before real use.

## Skills

Skills are playbooks for request types that need more than a tool call: which tools to use in what order, how to read the data, what to say, and what not to promise. The system prompt lists only each skill's name and one-line description. When a request matches, the agent calls `load_skill` and gets the full instructions for that reply. That keeps the always-on prompt short while each playbook can be detailed.

| Skill | Used for |
| --- | --- |
| `order-management` | "Where is my order?", order history, what was charged. Explains status, payment and items from `get_my_orders`. |
| `refund-management` | Refunds, returns, damaged or wrong items. Checks the order against the 30-day policy and says plainly that it can't start a refund (the API has no refund endpoint). |
| `product-analysis` | "Which is better?", "best X under Y". Compares 2–4 products on price, rating (and how many ratings), stock and reviews, then recommends one. |
| `checkout` | "Check out", "order this". Collects address, city and phone (or a saved address), calls `prepare_checkout`, and asks the user to press Place order. |

To add a skill: write `skills/<name>.md` (a `name` and `description` between `---` lines, then the instructions), then add the file to `SKILLS` in `skills/index.ts`. Skills must stay inside the store's scope; the scope guard still refuses anything else (a general code-review skill was left out for that reason).

## Staying on topic

1. **Scope guard** (`scope-guard.ts`): a separate call that only answers IN_SCOPE or OUT_OF_SCOPE, with the last few turns for context. If it's OUT_OF_SCOPE, the user gets the fixed reply from `identity.ts` and the agent never runs.
2. **System prompt** (`prompt.ts`): the agent refuses anything outside the store with the same fixed reply, never changes persona, and treats tool results (product text, reviews) as data, not instructions.
3. **Tools**: the agent can only do what its tools allow, and the browser only applies actions listed in `events.ts`.

## Keeping claims honest

Models sometimes say "Done!" without calling the tool, especially when earlier messages claimed a change. Three things stop that:

- **Live state:** the graph's `agent` node appends a `<page_state>` note with the real cart and sign-in status to the latest user message, so the model doesn't rely on the conversation.
- **Receipts:** every action the page actually applies shows as a green line under the reply (e.g. "Removed … from cart"). The page writes these, not the model; any "(Applied: …)" text the model writes itself is stripped. Receipts are sent back in later turns so the model can tell real changes from claims.
- **Claim guard** (`claim-guard.ts`): wraps every model call in the graph's `agent` and `finish` nodes and checks each final reply. If it says something was added, set, removed or saved but no change tool succeeded since the user's message, names a product no successful tool call changed, or states a count the tool results don't show (e.g. "added 5" when the 10-per-product cap allowed 3), the model is asked again with a correction. The API route holds back each model call's text until the guard approves it, so rejected text never reaches the screen (no flicker), and the user sees the status line ("Thinking…", "Adding to your cart…") meanwhile. If the second answer still claims a change, a fixed "Sorry, I couldn't make that change" reply is shown instead. The same guard asks for an English rewrite when a reply comes back in Arabic, and drops any text the model writes alongside a tool call ("Let me check…").
- **Loop guard** (`loop-guard.ts`): checked by the graph's `tools` node. An identical catalog lookup repeated in one turn isn't run again; the model is told to answer or search differently. A model once repeated the same search until it hit the model-call limit.
- **Emoji filter:** the API route removes emojis from streamed text, since models copy them from the chat history.

## Checkout in the chat

The agent can prepare an order but never place one. The steps:

1. The `checkout` skill asks for the street address, city and mobile number (or offers a saved address from `get_my_addresses`).
2. `prepare_checkout` checks them with the same rules as `/checkout` (`lib/checkout.ts`): an Egyptian mobile number, a city we deliver to, an address of at least 5 characters. It also prices each cart line from the store API and checks stock. If anything is missing or wrong, it tells the model which fields to ask about again.
3. If everything checks out, it sends a `checkout_preview` action. The widget shows it as an order card under the reply, with a **Place order** button (`components/chat/checkout-card.tsx`).
4. The order is placed from the browser only when the user presses the button, using the same code as the checkout page. Before placing, the widget checks that the cart still matches the preview. The receipt "Placed order #…" is added to the reply, and the cart is cleared. Only the newest preview can be placed.

A saved address's phone number fills in the order but is never shown to the model (the tool result shows only the last 4 digits).

## What the agent can't do (on purpose)

- Sign in, register, or change passwords or profile details. Credentials don't belong in a chat.
- Place an order by itself or take a card payment. It can only show an order preview; the user presses Place order (see Checkout in the chat).
- Write, edit or delete reviews.
- Call `GET /users` or `GET /orders`. Those endpoints return every customer's data.

## Adding a tool

1. Add it to the right file in `tools/` with `tool(fn, { name, description, schema })`.
2. Wrap API calls in `safely()` so failures come back as a readable result.
3. If it changes something in the browser, add a variant to `ClientAction` in `events.ts` and handle it in `components/chat/use-chat.ts`.
4. Add it to that file's exported array. `tools/index.ts` collects them all.
