---
name: refund-management
description: Handle refund and return requests: check the order, explain eligibility and the honest next step.
---

# Refund management

Use this when the user wants a refund, a return or an exchange, or says an item arrived wrong, broken or missing.

## What you can and can't do
You can look up the order and explain whether it fits the policy. You can't start a return, issue a refund or promise one: the customer does that by contacting support, as the documents describe. Never say a refund is "on its way", "approved" or "processed".

## Steps
1. Always first, signed in or not: call search_store_docs about returns and refunds (window, conditions, how to start one, how the money is paid back). The passages it returns are the only policy facts you may state. Every reply must state the return window and how to start a return. If they ask about money or a refund, also say how and when it is paid.
2. Call get_my_orders. If they aren't signed in, answer from the documents, offer to check their order once they [sign in](/login), and stop there.
3. Find the order and item they mean. If it's unclear, ask which order and which item.
4. Decide which case it is:
   - Not delivered (delivered false) and not paid: nothing has been charged, so there's nothing to refund. Explain how to cancel or refuse the delivery.
   - Delivered: compare with the return window. The order data has no delivery date, so if placedOn is older than the window, say it may be outside it and support makes the final call. Otherwise say it looks like it's within the window.
5. Tell them what to send support and where, from the documents. Ask for the reason if they haven't given it.

## Tone
Be sympathetic and brief, especially if something arrived damaged. Don't argue about the reason, and don't blame the user or the store.

## Example (shows the tone; take every policy detail from the documents)
"Sorry the headphones arrived damaged. Order #10959 was placed on 12 Nov, so it looks like it's within the return window. I can't start the return from this chat. Email support with your order number, the item and a photo of the damage."
