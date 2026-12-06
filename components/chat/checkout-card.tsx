"use client";

import Link from "next/link";
import { useState } from "react";
import { formatPrice } from "@/lib/format";
import type { CheckoutState } from "./use-chat";

/**
 * The order preview the assistant prepared, under its reply. Pressing Place order is the only way the
 * chat places an order: the model can show this card but never press it.
 */
export function CheckoutCard({
  checkout,
  onPlace,
  onNavigate,
}: {
  checkout: CheckoutState;
  onPlace: (onStatus: (label: string) => void) => Promise<void>;
  onNavigate?: () => void;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { preview, state } = checkout;
  const { details, city, phone } = preview.shippingAddress;

  async function place() {
    setError(null);
    setStatus("Placing your order…");
    try {
      await onPlace(setStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't place your order. Please try again.");
    } finally {
      setStatus(null);
    }
  }

  return (
    <div className={`mt-3 rounded-xl border border-line bg-background p-3 ${state === "expired" ? "opacity-60" : ""}`}>
      <p className="font-semibold">{state === "placed" ? `Order #${checkout.orderId}` : "Order preview"}</p>

      <ul className="mt-2 space-y-1">
        {preview.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {i.quantity} × {i.title}
            </span>
            <span className="shrink-0 tabular-nums">{formatPrice(i.lineTotal)}</span>
          </li>
        ))}
      </ul>

      <dl className="mt-2 space-y-1 border-t border-line pt-2 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Items</dt>
          <dd className="tabular-nums">{formatPrice(preview.itemsTotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Shipping & tax</dt>
          <dd className="text-right text-muted">Set by the store at order</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Ship to</dt>
          <dd className="text-right">
            {details}, {city}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Phone</dt>
          <dd className="tabular-nums">{phone}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Payment</dt>
          <dd>Cash on delivery</dd>
        </div>
      </dl>

      {state === "ready" && (
        <>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-600">
              {error}
            </p>
          )}
          <button type="button" onClick={place} disabled={status !== null} className="btn-primary mt-3 w-full py-2 text-sm">
            {status ?? "Place order"}
          </button>
        </>
      )}
      {state === "placed" && (
        <p role="status" className="mt-3 text-xs">
          Confirmed. Pay <span className="font-medium">{formatPrice(checkout.total ?? preview.itemsTotal)}</span> in cash when it
          arrives.{" "}
          <Link href="/orders" onClick={onNavigate} className="font-medium underline">
            View my orders
          </Link>
        </p>
      )}
      {state === "expired" && <p className="mt-3 text-xs text-muted">Replaced by a newer preview.</p>}
    </div>
  );
}
