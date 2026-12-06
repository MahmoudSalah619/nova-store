/**
 * Checkout. The assistant never places an order itself: prepare_checkout checks the shipping details and the
 * cart, then shows the user an order preview with a Place order button. The browser places the order only
 * when the user presses it (components/chat/checkout-card.tsx).
 */
import { tool } from "langchain";
import { z } from "zod";
import { getProduct } from "@/lib/api";
import { CITIES, matchCity, normalizePhone, validateShipping, type OrderPreview } from "@/lib/checkout";
import { salePrice } from "@/lib/format";
import { NOT_SIGNED_IN, accountApi, clientAction, result, safely, status, type Runtime } from "./shared";

type SavedAddress = { name: string; details: string; city: string; phone: string };

export const prepareCheckout = tool(
  ({ details, city, phone, savedAddress }, runtime: Runtime) =>
    safely(async () => {
      if (!runtime.context?.user) return NOT_SIGNED_IN;
      const cart = runtime.context.cart;
      if (!cart.length) return result({ error: "empty_cart", message: "The cart is empty. There's nothing to check out." });

      // A saved address fills in whatever the user didn't give. Its phone never goes back to the model.
      let saved: SavedAddress | undefined;
      if (savedAddress) {
        status(runtime, "Checking your addresses…");
        const json = await accountApi<{ data: SavedAddress[] }>(runtime, "/addresses");
        saved = json.data.find((a) => a.name.trim().toLowerCase() === savedAddress.trim().toLowerCase());
        if (!saved) {
          return result({ error: "unknown_saved_address", message: "No saved address with that label.", labels: json.data.map((a) => a.name) });
        }
      }
      const fields = {
        details: (details ?? saved?.details ?? "").trim(),
        city: matchCity(city ?? saved?.city ?? "") ?? (city ?? saved?.city ?? "").trim(),
        phone: normalizePhone(phone ?? saved?.phone ?? ""),
      };

      const missing = (Object.keys(fields) as (keyof typeof fields)[]).filter((k) => !fields[k]);
      const errors = validateShipping(fields);
      if (missing.length || Object.keys(errors).length) {
        return result({
          error: "invalid_details",
          missing,
          // Messages for fields that were given but are wrong (missing ones are listed above).
          invalid: Object.fromEntries(Object.entries(errors).filter(([k]) => !missing.includes(k as keyof typeof fields))),
          citiesWeDeliverTo: CITIES,
          message: "Ask the user for the missing or invalid details only, then call prepare_checkout again.",
        });
      }

      // Re-price from the store API: the browser's cart snapshot isn't trusted for prices or stock.
      status(runtime, "Checking your cart…");
      const problems: string[] = [];
      const items: OrderPreview["items"] = [];
      for (const line of cart) {
        const product = await getProduct(line.id);
        if (!product) problems.push(`${line.title} is no longer sold.`);
        else if (product.quantity <= 0) problems.push(`${product.title} is out of stock.`);
        else if (product.quantity < line.quantity) problems.push(`Only ${product.quantity} of ${product.title} are in stock.`);
        else {
          const price = salePrice(product);
          items.push({ id: line.id, title: product.title, quantity: line.quantity, price, lineTotal: price * line.quantity });
        }
      }
      if (problems.length) {
        return result({ error: "cart_problem", problems, message: "Tell the user and let them fix the cart before checking out." });
      }

      const preview: OrderPreview = { items, itemsTotal: items.reduce((n, i) => n + i.lineTotal, 0), shippingAddress: fields };
      clientAction(runtime, { type: "checkout_preview", preview });
      return result({
        previewShown: true,
        orderPlaced: false,
        items: items.map(({ title, quantity, price }) => ({ title, quantity, price })),
        itemsTotal: preview.itemsTotal,
        shipTo: `${fields.details}, ${fields.city}`,
        phone: `ending in ${fields.phone.slice(-4)}`,
        payment: "Cash on delivery",
        message:
          "The user now sees this order under your reply with a Place order button. The order is NOT placed until they press it. " +
          "Briefly summarise it and ask them to check it and press Place order.",
      });
    }),
  {
    name: "prepare_checkout",
    description:
      "Check the user's shipping details and cart, then show them an order preview with a Place order button. " +
      "It doesn't place the order: the user does that by pressing the button. Needs sign-in and a non-empty cart. " +
      "Give either all of details, city and phone from the user, or savedAddress (a label from get_my_addresses) plus anything the user changed. " +
      "Only call it with details the user gave in this chat; never make them up.",
    schema: z.object({
      details: z.string().max(200).optional().describe("Street address: building, street, area"),
      city: z.string().max(50).optional().describe(`One of: ${CITIES.join(", ")}`),
      phone: z.string().max(20).optional().describe("Egyptian mobile number, e.g. 01012345678"),
      savedAddress: z.string().max(50).optional().describe("Label of a saved address from get_my_addresses"),
    }),
  },
);

export const checkoutTools = [prepareCheckout];
