/**
 * The store's name, pages and fixed reply. Policies and other store facts are documents in knowledge/*.md,
 * searched by the search_store_docs tool (lib/rag).
 */
export const STORE = {
  name: "Nova",
  assistantName: "Nova Assistant",
  tagline: "Fashion and electronics from the brands you love.",
  currency: "EGP",
  sells: "fashion (men's and women's) and electronics, from brands such as DeFacto, Puma, Dell, Lenovo, Canon and Sony",

  /** Pages the assistant can link to or open. */
  pages: {
    home: { path: "/", description: "Home page with best sellers and categories" },
    shop: { path: "/shop", description: "All products with category, brand, search and sort filters" },
    cart: { path: "/cart", description: "The shopping cart" },
    checkout: { path: "/checkout", description: "Place a cash-on-delivery order (requires sign-in)" },
    wishlist: { path: "/wishlist", description: "Saved products (requires sign-in)" },
    orders: { path: "/orders", description: "Order history (requires sign-in)" },
    login: { path: "/login", description: "Sign in or register" },
  },
} as const;

export type StorePage = keyof typeof STORE.pages;

/** The fixed reply for anything outside the store. Deterministic on purpose: no model call decides its wording. */
export const OUT_OF_SCOPE_REPLY =
  `I'm the ${STORE.name} shopping assistant, so I can only help with things on this store: ` +
  "finding products, prices and stock, your cart, wishlist and orders, and how shopping here works. " +
  "What can I help you find?";
