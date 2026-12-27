// Group orders: friends put their own dishes on the host's cart. Each dish is checked against the person who will eat it,
// and only the host can approve, through the same preview and approval as any other order.
import { randomBytes } from "node:crypto";
import type { User } from "./auth.ts";
import { addToCart, menu, trackOrder, viewCart } from "./commerce.ts";
import { q } from "./db.ts";
import { AppError } from "./errors.ts";

const MAX_FRIENDS = 20;
type Group = { id: string; host_id: number; order_id: string | null };

/** Opens a group on the cart the host has started, or returns the one already open. Links last 6 hours. */
export async function openGroup(host: User) {
  if (!(await viewCart(host)).items.length) throw new AppError("Add a dish first, so your friends know which restaurant it is", 409, "EMPTY_CART");
  await q("delete from groups where host_id=$1 and order_id is null and created_at < now() - interval '6 hours'", [host.id]);
  await q("insert into groups(id, host_id) values($1,$2) on conflict (host_id) where order_id is null do nothing", [randomBytes(16).toString("base64url"), host.id]);
  const [group] = await q<Group>("select * from groups where host_id=$1 and order_id is null", [host.id]);
  return groupView(host, group.id);
}

/** The host's open group, if any. */
export async function hostedGroup(host: User) {
  const [group] = await q<Group>("select * from groups where host_id=$1 and order_id is null and created_at > now() - interval '6 hours'", [host.id]);
  return group ? groupView(host, group.id) : null;
}

export async function closeGroup(host: User) {
  await q("delete from groups where host_id=$1 and order_id is null", [host.id]);
  await q("delete from cart_lines where owner_id=$1 and eater_id<>$1", [host.id]);
  return viewCart(host);
}

async function load(id: string) {
  const [group] = await q<Group>("select * from groups where id=$1 and (order_id is not null or created_at > now() - interval '6 hours')", [id]);
  if (!group) throw new AppError("This group order has ended, or the link is wrong", 404, "NO_GROUP");
  const [host] = await q<User>("select id, email, name, city, address, lat, lng, diet, allergens, budget from users where id=$1", [group.host_id]);
  return { group, host };
}

async function loadAsMember(user: User, id: string) {
  const found = await load(id);
  const [member] = await q("select 1 from group_members where group_id=$1 and user_id=$2", [id, user.id]);
  if (!member && user.id !== found.host.id) throw new AppError("Join this group order first", 403, "NOT_A_MEMBER");
  return found;
}

export async function joinGroup(user: User, id: string, extra: string[] = []) {
  const { group, host } = await load(id);
  if (user.id !== host.id) {
    if (group.order_id) throw new AppError("This group order has already been placed", 409, "GROUP_CLOSED");
    const [{ n }] = await q("select count(*)::int as n from group_members where group_id=$1 and user_id<>$2", [id, user.id]);
    // shortcut: friends who join in the same instant can pass the limit, lock the group if that ever matters
    if (n >= MAX_FRIENDS) throw new AppError(`A group order can have ${MAX_FRIENDS} friends`, 409, "GROUP_FULL");
    await q("insert into group_members values($1,$2) on conflict do nothing", [id, user.id]);
  }
  return groupView(user, id, extra);
}

/** The friend's own diet and allergies, delivered to the host's address. */
const at = (user: User, host: User): User => ({ ...user, city: host.city, lat: host.lat, lng: host.lng });

export async function addToGroup(user: User, id: string, change: { dish_id: string; quantity: number }, extra: string[] = []) {
  const { group, host } = await loadAsMember(user, id);
  if (group.order_id) throw new AppError("This group order has already been placed", 409, "GROUP_CLOSED");
  await addToCart(at(user, host), { ...change, mode: "set" }, extra, host);
  return groupView(user, id, extra);
}

/** What one member may see: names, dishes and money. Never anyone else's diet, allergies, budget or the address. */
export async function groupView(user: User, id: string, extra: string[] = []) {
  const { group, host } = await loadAsMember(user, id);
  const order = group.order_id ? await trackOrder(host, group.order_id) : null;
  const cart = order ? null : await viewCart(host);
  const items: { dish_id: string; name: string; quantity: number; price: number; for?: string; eater?: number }[] = order?.items ?? cart!.items;
  const total = order?.total ?? cart!.total;
  const members = await q("select u.id, u.name from group_members m join users u on u.id = m.user_id where m.group_id=$1 order by u.id", [id]);
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const people = [{ id: host.id, name: host.name }, ...members].map((p) => {
    const own = items.filter((i) => (i.eater ?? host.id) === p.id).map(({ dish_id, name, quantity, price }) => ({ dish_id, name, quantity, price }));
    return { name: p.name as string, you: p.id === user.id, host: p.id === host.id, items: own, dishes_total: own.reduce((sum, i) => sum + i.price * i.quantity, 0), pays: 0 };
  });
  // fees are shared equally between people who ordered; the host covers the odd rupees
  const eating = people.filter((p) => p.items.length);
  const fee = eating.length ? Math.floor((total - subtotal) / eating.length) : 0;
  for (const p of eating) p.pays = p.dishes_total + fee;
  if (eating.length) people[0].pays += total - subtotal - fee * eating.length;
  const me = people.find((p) => p.you)!;
  const list = cart?.restaurant ? await menu(at(user, host), cart.restaurant.restaurant_id, extra) : null;
  return {
    group_id: id, host: host.name, city: host.city, restaurant: order?.restaurant ?? cart?.restaurant?.name ?? null,
    people, total, over_your_budget: user.budget !== null && me.pays > user.budget, order_status: order?.status ?? null,
    menu: user.id === host.id ? [] : list?.dishes ?? [], hidden_for_you: list?.hidden_for_your_diet_or_allergies ?? 0,
  };
}
