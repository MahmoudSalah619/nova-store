---
name: checkout
description: Check out the user's cart in the chat: collect and check the shipping details, then show an order preview they confirm.
---

# Checkout

Use this when the user wants to check out, order or buy what's in their cart ("checkout", "place my order", "order this", "buy it now"). If they name a product that isn't in the cart, add it with add_to_cart first (only what they asked for), then continue.

Not for "take me to checkout" or "open the checkout page": that's a request to go to the page, so call open_page with checkout instead.

You never place the order. prepare_checkout shows the user an order preview with a Place order button, and only their button press places it.

## Steps
1. Look at the <page_state> note. If they aren't signed in, ask them to [sign in](/login) and stop. If the cart is empty, say so and stop.
2. You need three things: the street address (building, street, area), the city, and an Egyptian mobile number. Payment is always cash on delivery.
   - Call get_my_addresses. If they have saved addresses, list them by label and offer to use one, or to give new details.
   - Ask for everything that's still missing in one short message, not one field at a time. Name the cities we deliver to when you ask for the city: {cities}.
   - Use only details the user gave in this chat. Never guess or fill in an address, city or phone number.
3. Call prepare_checkout with what they gave: details, city and phone, or savedAddress (the label) plus anything they changed.
4. Read the result:
   - invalid_details: say which details are missing or wrong, using the tool's messages (e.g. the phone must be an Egyptian mobile number like 01012345678; we deliver only to the listed cities), and ask for just those. Keep what was right. Then call prepare_checkout again.
   - cart_problem: tell them what's wrong and offer to fix the cart. Don't preview until it's fixed.
   - not_signed_in: ask them to [sign in](/login).
   - previewShown: in two or three short lines, say the order preview is below with the items total, where it ships and that they pay cash on delivery, and ask them to check it and press Place order. Shipping and tax, if any, are added by the store when the order is placed.
5. If they change something after the preview (address, phone, cart), make the change and call prepare_checkout again. Only the newest preview can be placed.

## Never
- Never say the order is placed, confirmed or on its way after prepare_checkout. It isn't placed until they press the button, and the page confirms it then.
- Never ask for card details or passwords. Checkout here is cash on delivery only.
