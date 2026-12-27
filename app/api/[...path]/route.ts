import { randomBytes } from "node:crypto";
import { after } from "next/server.js";
import { z, ZodError } from "zod";
import { endOrderInChat, loadChat, resetChat, runAgent } from "../../../lib/agent.ts";
import { audited, metrics } from "../../../lib/audit.ts";
import * as auth from "../../../lib/auth.ts";
import * as shop from "../../../lib/commerce.ts";
import * as creators from "../../../lib/creators.ts";
import { stricter } from "../../../lib/guard.ts";
import * as group from "../../../lib/group.ts";
import { refreshShorts } from "../../../lib/shorts.ts";
import * as taste from "../../../lib/taste.ts";
import { AppError } from "../../../lib/errors.ts";
import { bodyText, rateLimit } from "../../../lib/limit.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const credentials = z.object({ email: z.string().trim().email().max(200), password: z.string().min(8).max(200) });

const number = z.coerce.number().optional();
const searchFilters = z.object({
  query: z.string().max(80).optional(), cuisine: z.string().optional(), veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  max_price: number, min_rating: number, max_eta_minutes: number, min_spice: number, max_spice: number, limit: z.coerce.number().int().min(1).max(20).optional(),
});
const session = (token: string, maxAge = 30 * 86400) =>
  `${auth.COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

/** Best-effort client address for rate limits. Vercel sets this header itself. */
const address = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

function sse(run: (send: (event: unknown) => void, signal: AbortSignal) => Promise<void>, request: Request) {
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => { if (open) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); };
      try {
        await run(send, request.signal);
      } catch (error) {
        console.error(error);
        send({ type: "error", message: error instanceof AppError ? error.message : "Something went wrong" });
      }
      if (open) controller.close();
      open = false;
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
}

async function route(request: Request, path: string[]): Promise<Response> {
  const method = request.method;
  const [a, b, c] = path;
  const is = (m: string, pattern: string) =>
    method === m && pattern.split("/").length === path.length && pattern.split("/").every((p, i) => p === "*" || p === path[i]);
  const body = async () => {
    const text = await bodyText(request, 16_384);
    try { return JSON.parse(text) as any; } catch { return {}; }
  };
  const url = new URL(request.url);

  if (is("POST", "auth/signup") || is("POST", "auth/login")) {
    rateLimit(`auth:${address(request)}`, 100); // a whole campus can share one address
    const input = await body();
    const { email, password } = credentials.parse(input);
    rateLimit(`auth:${address(request)}:${email.toLowerCase()}`, 10); // password guessing on one account
    const id = b === "signup" ? await auth.createUser(email, password, input.profile) : await auth.login(email, password);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": session(await auth.createToken(id, true)) } });
  }
  // open by design: the brief's automated tests use it to create throwaway users
  if (is("POST", "eval/token")) {
    rateLimit(`eval:${address(request)}`, 120);
    const id = await auth.createUser(`eval-${randomBytes(8).toString("hex")}@eval.invalid`, null, await body());
    return Response.json({ token: await auth.createToken(id) });
  }

  const token = auth.readToken(request);
  const user = { ...(await auth.userByToken(token)) };
  rateLimit(`api:${user.id}`, 300);
  const logged = <T>(action: string, run: () => Promise<T>) => audited(user.id, action, run);
  /** What was said in the chat counts on every screen: the stricter diet from here on, and the allergies returned. */
  const extra = async () => {
    const said = await loadChat(user.id);
    user.diet = stricter(user.diet, said.diet);
    return said.avoid;
  };

  if (is("POST", "auth/logout")) {
    await auth.revokeToken(token!);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": session("", 0) } });
  }
  if (is("GET", "me")) {
    const { session: _, web: _____, id: __, lat: ___, lng: ____, ...profile } = user;
    return Response.json(profile);
  }
  if (is("PUT", "me")) {
    const input = await body();
    const { allergens, diet }: Pick<auth.User, "allergens" | "diet"> = auth.readProfile(input);
    // an AI client may add an allergy or a stricter diet, never take one away
    if (!user.web && (user.allergens.some((a) => !allergens.includes(a)) || stricter(diet, user.diet) !== diet)) {
      throw new AppError("Only the user can remove an allergy or loosen the diet, signed in on the Twiggy site. If you are, sign out and in again, then retry", 403, "USER_ONLY");
    }
    await auth.updateProfile(user.id, input);
    await shop.withdrawReleases(user.id, allergens.filter((a) => !user.allergens.includes(a)));
    return Response.json({ ok: true });
  }
  if (is("POST", "me/token")) return Response.json({ token: await auth.createToken(user.id) });

  if (is("GET", "restaurants")) {
    return Response.json(await shop.search(user, searchFilters.parse(Object.fromEntries(url.searchParams)), await extra()));
  }
  if (is("GET", "recommendations")) {
    const { craving } = z.object({ craving: z.enum(taste.CRAVINGS).optional() }).parse(Object.fromEntries(url.searchParams));
    return Response.json(await taste.recommend(user, { craving }, await extra()));
  }
  if (is("GET", "crave")) {
    after(refreshShorts);
    const { craving, saved, reels } = z.object({ craving: z.enum(taste.CRAVINGS).optional(), saved: z.literal("true").optional(), reels: z.literal("true").optional() }).parse(Object.fromEntries(url.searchParams));
    const filters = searchFilters.omit({ limit: true }).parse(Object.fromEntries(url.searchParams));
    return Response.json(await taste.crave(user, { craving, saved: !!saved, reels: !!reels, filters: Object.keys(filters).length ? filters : undefined }, await extra()));
  }
  if (is("POST", "crave/vote")) {
    const { dish_id, liked } = z.object({ dish_id: z.string(), liked: z.boolean().nullable() }).parse(await body());
    await taste.vote(user, dish_id, liked);
    return Response.json({ ok: true });
  }
  if (a === "creator") {
    const id = () => z.coerce.number().int().min(1).max(2 ** 31 - 1).parse(c);
    if (is("GET", "creator/posts")) return Response.json(await creators.creatorPage(user));
    if (is("POST", "creator/posts")) {
      rateLimit(`post:${user.id}`, 10);
      return Response.json(await creators.addPost(user, await body()));
    }
    if (is("POST", "creator/posts/*/review")) await creators.reviewPost(user, id(), z.object({ approve: z.boolean() }).parse(await body()).approve);
    else if (is("POST", "creator/posts/*/seen")) await creators.seen(user, id(), z.object({ did: z.enum(["open", "add"]) }).parse(await body()).did);
    else if (is("DELETE", "creator/posts/*")) await creators.removePost(user, id());
    else throw new AppError("Unknown endpoint", 404, "NOT_FOUND");
    return Response.json({ ok: true });
  }
  if (is("GET", "taste")) return Response.json({ ...(await taste.tasteProfile(user)), trends: await taste.popularNow(user.city) });
  if (is("DELETE", "taste")) {
    await taste.forgetTaste(user);
    return Response.json({ ok: true });
  }

  if (is("GET", "group")) return Response.json(await group.hostedGroup(user));
  if (is("POST", "group")) return Response.json(await group.openGroup(user));
  if (is("DELETE", "group")) return Response.json(await group.closeGroup(user));
  if (is("GET", "groups/*")) return Response.json(await group.groupView(user, b, await extra()));
  if (is("POST", "groups/*/join")) return Response.json(await group.joinGroup(user, b, await extra()));
  if (is("POST", "groups/*/dishes")) {
    const change = z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(50) }).parse(await body());
    return Response.json(await logged("group_add", async () => group.addToGroup(user, b, change, await extra())));
  }
  if (is("GET", "dishes/*")) return Response.json(await shop.dishDetails(user, b, await extra()));
  if (is("GET", "metrics")) return Response.json(await metrics());
  if (is("GET", "restaurants/*/menu")) return Response.json(await shop.menu(user, b, await extra()));

  if (is("GET", "cart")) return Response.json(await shop.viewCart(user));
  if (is("POST", "cart")) {
    const change = z.object({
      dish_id: z.string(), quantity: z.number().int().min(0).max(50).optional(),
      mode: z.enum(["add", "set"]).optional(), replace_cart: z.boolean().optional(),
    }).parse(await body());
    return Response.json(await logged("add_to_cart", async () => shop.addToCart(user, change, await extra())));
  }
  if (is("POST", "cart/release")) {
    // a person's own tick in the app, so a token made for an AI client is turned away
    if (!user.web || request.headers.has("authorization")) throw new AppError("Only you can release an allergy, signed in on the Twiggy site. Sign out and in again, then retry", 403, "USER_ONLY");
    const { dish_id, allergens, replace_cart } = z.object({ dish_id: z.string(), allergens: z.array(z.string()).min(1).max(20), replace_cart: z.boolean().optional() }).parse(await body());
    return Response.json(await logged("release_allergy", async () => shop.releaseAllergens(user, dish_id, allergens, replace_cart, await extra())));
  }
  if (is("DELETE", "cart")) return Response.json(await shop.clearCart(user));

  if (is("POST", "orders/preview")) return Response.json(await logged("preview_order", async () => shop.previewOrder(user, {}, await extra())));
  if (is("POST", "orders/approve")) {
    const { confirmation_id, step } = z.object({ confirmation_id: z.string(), step: z.union([z.literal(1), z.literal(2)]) }).parse(await body());
    const result = await logged("approve", async () => shop.approveOrder(user, confirmation_id, step, await extra()));
    if (result.status === "ORDER_PLACED") await endOrderInChat(user.id);
    return Response.json(result);
  }
  if (is("POST", "orders")) {
    const input = z.object({ confirmation_id: z.string(), confirm_high_value: z.boolean().optional() }).parse(await body());
    return Response.json(await logged("place_order", async () => shop.placeOrder(user, input.confirmation_id, input.confirm_high_value, await extra())));
  }
  if (is("GET", "orders")) return Response.json(await shop.listOrders(user));
  if (is("GET", "orders/stream")) {
    // closes after 40 to 50 s so serverless hosts do not kill it mid-write; EventSource reconnects by itself
    return sse(async (send, signal) => {
      let last = "";
      const end = Date.now() + 50_000;
      while (!signal.aborted) {
        const orders = await shop.listOrders(user, 3);
        const now = JSON.stringify(orders);
        if (now !== last) send(orders);
        last = now;
        // looks again when a status is due to change, and every 10 s for what another tab or assistant did
        const wait = Math.min(10_000, ...orders.map((o) => shop.untilNextStage(o) + 50));
        if (Date.now() + wait > end) break;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }, request);
  }
  if (is("GET", "orders/*")) return Response.json(await shop.trackOrder(user, b));
  if (is("POST", "orders/*/repeat")) {
    const { replace_cart } = z.object({ replace_cart: z.boolean().optional() }).parse(await body());
    return Response.json(await logged("repeat_order", async () => shop.repeatOrder(user, b, replace_cart, await extra())));
  }
  if (is("POST", "orders/*/cancel")) return Response.json(await shop.cancelOrder(user, b));

  if (is("GET", "chat")) {
    const { messages } = await loadChat(user.id);
    return Response.json(messages.filter((m) => (m.role === "user" || m.role === "assistant") && m.content));
  }
  if (is("DELETE", "chat")) {
    // it also forgets the allergies and diet said in chat
    if (!user.web) throw new AppError("Only the user can start a new chat, signed in on the Twiggy site. If you are, sign out and in again, then retry", 403, "USER_ONLY");
    await resetChat(user.id);
    return Response.json({ ok: true });
  }
  if (is("POST", "chat")) {
    rateLimit(`chat:${user.id}`, 20);
    const { message, ...spoken } = z.object({
      message: z.string().trim().min(1).max(1000), via: z.literal("voice").optional(), edited: z.boolean().optional(),
    }).parse(await body());
    return sse((send) => runAgent(user, message, send, spoken), request);
  }
  throw new AppError(`Unknown endpoint ${method} /api/${[a, b, c].filter(Boolean).join("/")}`, 404, "NOT_FOUND");
}

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    return await route(request, (await context.params).path);
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json({ error: error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), code: "INVALID_REQUEST" }, { status: 400 });
    }
    // Postgres refuses NUL characters in text
    if ((error as { code?: string }).code === "22021") return Response.json({ error: "Invalid characters", code: "INVALID_REQUEST" }, { status: 400 });
    if (error instanceof AppError) return Response.json({ error: error.message, code: error.code }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Internal error", code: "INTERNAL" }, { status: 500 });
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
