import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ALLERGENS, type User } from "./auth.ts";
import * as shop from "./commerce.ts";
import { audited } from "./audit.ts";
import { AppError } from "./errors.ts";

const dish = z.object({
  dish_id: z.string(), name: z.string(), price: z.number(), veg_type: z.string(), jain_friendly: z.boolean(),
  spice_level: z.number(), allergens: z.array(z.string()),
  allergens_known: z.boolean().describe("false means the restaurant gave no allergen information"), rating: z.number(), eta_minutes: z.number(),
  reasons: z.array(z.string()),
});
const restaurant = z.object({
  restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), is_open: z.boolean(),
});
const cart = {
  restaurant: restaurant.nullable(),
  items: z.array(z.object({
    dish_id: z.string(), name: z.string(), quantity: z.number(), price: z.number(), line_total: z.number(),
    spice_level: z.number(), veg_type: z.string(), allergens: z.array(z.string()),
  })),
  subtotal: z.number(), delivery_fee: z.number(), packaging_fee: z.number(), taxes: z.number(),
  total: z.number(), eta_minutes: z.number().nullable(), over_budget: z.boolean(), above_2000: z.boolean(),
};
const order = {
  order_id: z.string(), status: z.string(), restaurant: z.string(),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), price: z.number() })),
  total: z.number(), address: z.string(), eta_minutes: z.number(), placed_at: z.string(),
};

/** One server per request, bound to one authenticated user. `extra` are allergens ruled out in this chat. */
export function buildServer(user: User, extra: string[] = []) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (
    name: string, description: string, inputSchema: z.ZodRawShape, outputSchema: z.ZodRawShape,
    run: (args: any) => Promise<object>,
  ) => {
    server.registerTool(name, { description, inputSchema, outputSchema }, async (args: any) => {
      try {
        const result = (await audited(user.id, name, () => run(args))) as Record<string, unknown>;
        return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent: result };
      } catch (error) {
        const known = error instanceof AppError;
        if (!known) console.error(error);
        return { content: [{ type: "text" as const, text: known ? `${error.message} [${error.code}]` : "Internal error [INTERNAL]" }], isError: true };
      }
    });
  };

  tool("search_restaurants",
    "Search open restaurants and dishes in the user's city. Results already exclude dishes that break the user's diet or allergies. Prices are in rupees.",
    {
      query: z.string().max(80).optional().describe("The dish or restaurant wanted, e.g. 'paneer biryani'. Write it in English letters. Typos and Hindi names are fine. Put diet, allergens, price, spice and time in their own fields."),
      cuisine: z.string().optional().describe(`Exactly one of: ${shop.CUISINES.join(", ")}. Leave out unless the user named one.`),
      veg_only: z.boolean().optional(), max_price: z.number().min(1).optional(), min_rating: z.number().optional(),
      max_eta_minutes: z.number().min(1).optional(),
      min_spice: z.number().int().min(0).max(5).optional(), max_spice: z.number().int().min(0).max(5).optional(),
      exclude_allergens: z.array(z.enum(ALLERGENS)).optional(), limit: z.number().int().min(1).max(20).optional(),
    },
    { city: z.string(), results: z.array(restaurant.extend({ match_count: z.number(), dishes: z.array(dish) })), note: z.string() },
    (args) => shop.search(user, args, extra));

  tool("get_menu", "Menu of one restaurant, limited to dishes this user can safely eat.",
    { restaurant_id: z.string() },
    { restaurant, delivers_to_you: z.boolean(), dishes: z.array(dish), hidden_for_your_diet_or_allergies: z.number() },
    (args) => shop.menu(user, args.restaurant_id, extra));

  tool("add_to_cart",
    "Add a dish to the cart, or set its quantity with mode='set' (quantity 0 removes it). One restaurant per cart.",
    {
      dish_id: z.string(), quantity: z.number().int().min(0).max(50).optional(), mode: z.enum(["add", "set"]).optional(),
      replace_cart: z.boolean().optional().describe("Empty a cart from another restaurant first. Ask the user before using it."),
    }, cart, (args) => shop.addToCart(user, args, extra));

  tool("view_cart", "Show the current cart, total and delivery ETA.", {}, cart, () => shop.viewCart(user));

  tool("preview_order",
    "Price the cart and get a confirmation_id valid for 5 minutes. Show the result to the user and wait for an explicit yes before place_order.",
    {
      max_total: z.number().min(1).optional().describe("The most the user said they will pay. The preview is refused above it."),
      max_eta_minutes: z.number().min(1).optional().describe("The longest delivery time the user accepts"),
    },
    {
      confirmation_id: z.string(), expires_in_seconds: z.number(), address: z.string(), ...cart,
      approvals_needed: z.number(), checks: z.array(z.string()), warnings: z.array(z.string()),
    },
    (args) => shop.previewOrder(user, args, extra));

  tool("get_user_profile", "The signed-in user's diet, allergies, city, address and usual budget.", {},
    { name: z.string(), city: z.string(), address: z.string(), diet: z.string(), allergens: z.array(z.string()), budget: z.number().nullable() },
    async () => ({ name: user.name, city: user.city, address: user.address, diet: user.diet, allergens: user.allergens, budget: user.budget }));

  tool("search_menu", "Search the dishes of one restaurant that this user can safely eat.",
    {
      restaurant_id: z.string(), query: z.string().max(80).optional(), max_price: z.number().min(1).optional(),
      min_spice: z.number().int().min(0).max(5).optional(), max_spice: z.number().int().min(0).max(5).optional(),
    },
    { dishes: z.array(dish), note: z.string() },
    async (args) => {
      const { results, note } = await shop.search(user, { ...args, dishes_each: 25 }, extra);
      return { dishes: results[0]?.dishes ?? [], note };
    });

  tool("get_dish_details", "One dish in full: whether this user can have it, why not, and the closest dishes they can have. Use it for 'why not this?' and for substitutions.",
    { dish_id: z.string() },
    {
      dish, restaurant, allowed: z.boolean(), blocked_reasons: z.array(z.string()),
      ingredients: z.null().describe("Ingredient lists are not provided by restaurants. Say so if asked."), alternatives: z.array(dish),
    },
    (args) => shop.dishDetails(user, args.dish_id, extra));

  tool("update_cart_item", "Set the quantity of a dish already in the cart.",
    { dish_id: z.string(), quantity: z.number().int().min(1).max(50) }, cart,
    (args) => shop.addToCart(user, { ...args, mode: "set" }, extra));

  tool("remove_from_cart", "Remove a dish from the cart.", { dish_id: z.string() }, cart,
    (args) => shop.addToCart(user, { dish_id: args.dish_id, quantity: 0, mode: "set" }, extra));

  tool("place_order",
    "Place the previewed order. Only call after the user has seen the preview and said yes.",
    {
      confirmation_id: z.string().describe("From preview_order"),
      confirm_high_value: z.boolean().optional().describe("Above ₹2000 the first call is always refused. Ask the user again, then call a second time with true."),
    }, order, (args) => shop.placeOrder(user, args.confirmation_id, args.confirm_high_value, extra));

  tool("track_order", "Current status of an order.", { order_id: z.string() }, order, (args) => shop.trackOrder(user, args.order_id));

  tool("cancel_order", "Cancel an order that has not started preparing.", { order_id: z.string() }, order,
    (args) => shop.cancelOrder(user, args.order_id));

  return server;
}
