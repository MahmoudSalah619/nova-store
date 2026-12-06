// Checkout rules shared by the checkout page, the assistant's prepare_checkout tool and the chat's order card.
// No server-only imports here.

import type { Order, ShippingAddress } from "./types";

export const CITIES = ["Cairo", "Giza", "Alexandria", "Mansoura", "Tanta", "Asyut", "Luxor", "Aswan", "Port Said", "Suez", "Hurghada"];

export type ShippingErrors = Partial<Record<keyof ShippingAddress, string>>;

export const PHONE_HINT = "An Egyptian mobile number, e.g. 01012345678";

/** Digits only, with an international +20 / 0020 prefix turned into the local leading 0. */
export function normalizePhone(raw: string) {
  const digits = raw.replace(/\D/g, "");
  if (/^(?:00)?201\d{9}$/.test(digits)) return "0" + digits.replace(/^(?:00)?20/, "");
  return digits;
}

/** The store's city spelling for a city name in any case, or null if we don't deliver there. */
export const matchCity = (raw: string) => CITIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase()) ?? null;

export function validateShipping(f: ShippingAddress): ShippingErrors {
  const e: ShippingErrors = {};
  if (f.details.trim().length < 5) e.details = "Enter your street address";
  if (!f.city.trim()) e.city = "Choose a city";
  else if (!matchCity(f.city)) e.city = `We deliver only to ${CITIES.join(", ")}`;
  if (!/^01[0125]\d{8}$/.test(f.phone)) e.phone = PHONE_HINT;
  return e;
}

type AuthedApi = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;

/**
 * Places a cash-on-delivery order. The order API works from the server-side cart, so the given lines are
 * mirrored there first. `onStatus` reports progress for the button label.
 */
export async function placeCashOrder(
  api: AuthedApi,
  lines: { id: string; quantity: number }[],
  shippingAddress: ShippingAddress,
  onStatus?: (label: string) => void,
): Promise<Order> {
  if (!lines.length) throw new Error("Your cart is empty.");
  onStatus?.("Preparing your cart…");
  await api("/cart", { method: "DELETE" }).catch(() => {}); // start clean; fails harmlessly if already empty
  let cartId = "";
  for (const line of lines) {
    const res = await api<{ cartId: string }>("/cart", { method: "POST", body: JSON.stringify({ productId: line.id }) });
    cartId = res.cartId;
    if (line.quantity > 1) {
      await api(`/cart/${line.id}`, { method: "PUT", body: JSON.stringify({ count: String(line.quantity) }) });
    }
  }
  onStatus?.("Placing your order…");
  const res = await api<{ data: Order }>(`/orders/${cartId}`, { method: "POST", body: JSON.stringify({ shippingAddress }) });
  return res.data;
}

/** The order the assistant prepared, shown in the chat with a Place order button. Prices come from the store API. */
export type OrderPreview = {
  items: { id: string; title: string; quantity: number; price: number; lineTotal: number }[];
  itemsTotal: number;
  shippingAddress: ShippingAddress;
};
