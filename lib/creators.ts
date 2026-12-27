// Creators link their own Instagram reel or YouTube Short to a dish. A person approves each post, and a paid one always names the brand.
// Posts are never given to the AI: their text is written by strangers.
import { z } from "zod";
import type { User } from "./auth.ts";
import { q } from "./db.ts";
import { AppError } from "./errors.ts";
import { MIN_PEOPLE } from "./taste.ts";

const REEL = /^https:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(reel|reels|p)\/([\w-]{5,40})\/?(?:[?#].*)?$/;
const SHORT = /^https:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]{11})\/?(?:[?#].*)?$/;
/** One spelling for each video, without the tracking part of the link. */
function cleanLink(url: string) {
  const reel = REEL.exec(url), short = SHORT.exec(url);
  return reel ? `https://www.instagram.com/${reel[1] === "p" ? "p" : "reel"}/${reel[2]}/` : short ? `https://www.youtube.com/shorts/${short[1]}` : null;
}
const line = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/\s+/g, " "));
export const postInput = z.object({
  url: z.string().trim().max(300).transform((url, c) => cleanLink(url) ?? (c.addIssue({ code: "custom", message: "Paste the link of an Instagram reel or a YouTube Short" }), z.NEVER)),
  handle: z.string().trim().regex(/^@?[\w.-]{1,30}$/, "Use your name there, like @name").transform((s) => s.replace(/^@/, "")),
  dish_id: z.string(),
  line: line(140).refine((s) => s, "Write one line about the dish"),
  paid: z.boolean({ message: "Say whether a brand paid you or gave you something for this" }),
  brand: line(40).nullish(),
}).refine((p) => !p.paid || p.brand, { path: ["brand"], message: "Name the brand. Paid posts are always labelled" });

/** The accounts named in ADMIN_EMAILS decide what is shown. */
const reviews = (user: User) => (process.env.ADMIN_EMAILS ?? "").toLowerCase().split(",").map((e) => e.trim()).filter(Boolean).includes(user.email);

export async function addPost(user: User, input: unknown) {
  const p = postInput.parse(input);
  const [{ n }] = await q("select count(*)::int as n from creator_posts where user_id=$1 and status='pending'", [user.id]);
  if (n >= 5) throw new AppError("Five of your posts are already waiting for review", 409, "TOO_MANY_POSTS");
  const done = await q(`insert into creator_posts(user_id, dish_id, handle, url, line, brand) select $1, id, $3, $4, $5, $6 from dishes where id=$2
    on conflict (url) where status <> 'rejected' do nothing returning id`,
    [user.id, p.dish_id, p.handle, p.url, p.line, p.paid ? p.brand : null]);
  if (done.length) return { id: done[0].id as number, status: "pending" };
  if (!(await q("select 1 from dishes where id=$1", [p.dish_id])).length) throw new AppError("Unknown dish", 404, "UNKNOWN_DISH");
  throw new AppError("This video is already linked to a dish", 409, "ALREADY_POSTED");
}

export type Post = { id: number; dish_id: string; handle: string; url: string; line: string; brand: string | null };
/** Newest first. Being paid for changes the label, never the place in the feed. */
export const livePosts = (city: string) => q<Post>(`select p.id, p.dish_id, p.handle, p.url, p.line, p.brand from creator_posts p
  join dishes d on d.id = p.dish_id join restaurants r on r.id = d.restaurant_id where p.status='approved' and r.city=$1 order by p.id desc limit 50`, [city]);

/** Remembers once per person that they opened the video, or put the dish on their ticket from it. */
export async function seen(user: User, id: number, did: "open" | "add") {
  await q(`insert into post_events(post_id, user_id, did) select id, $2, $3 from creator_posts where id=$1 and status='approved' on conflict do nothing`, [id, user.id, did]);
}

// one buyer must not be recognisable, so small numbers are not given exactly
const people = (n: number) => (n < MIN_PEOPLE ? `fewer than ${MIN_PEOPLE}` : `${n - (n % MIN_PEOPLE)} or more`);

/** Your own posts with how many different people opened them and ordered the dish afterwards, and for a reviewer everything there is to decide on. */
export async function creatorPage(user: User) {
  const reviewer = reviews(user);
  const list = async (where: string, params: unknown[], order = "p.id desc") => (await q(`
    with real as (select e.* from post_events e join creator_posts p on p.id = e.post_id join users u on u.id = e.user_id
      where e.user_id <> p.user_id and u.email not like '%@eval.invalid')
    select p.id, p.status, p.handle, p.url, p.line, p.brand, d.name as dish, r.name as restaurant, r.city,
      (select count(*) from real where post_id = p.id and did = 'open')::int as opened,
      (select count(*) from real where post_id = p.id and did = 'add' and exists (select 1 from orders o where o.user_id = real.user_id and o.cancelled_at is null
        and o.placed_at >= real.at and o.items @> jsonb_build_array(jsonb_build_object('dish_id', p.dish_id))))::int as ordered
    from creator_posts p join dishes d on d.id = p.dish_id join restaurants r on r.id = d.restaurant_id where ${where} order by ${order} limit 200`, params))
    .map((p) => ({ ...p, opened: people(p.opened), ordered: people(p.ordered) }));
  return { reviewer, mine: await list("p.user_id=$1", [user.id]), review: reviewer ? await list("p.status <> 'rejected'", [], "(p.status = 'pending') desc, case when p.status = 'pending' then p.id end, p.id desc") : [] };
}

export async function reviewPost(user: User, id: number, approve: boolean) {
  if (!reviews(user)) throw new AppError("Only a reviewer can do this", 403, "NOT_A_REVIEWER");
  // a rejected post stays rejected: its video may have been linked again since
  const done = await q("update creator_posts set status=$2 where id=$1 and status <> 'rejected' returning id", [id, approve ? "approved" : "rejected"]);
  if (!done.length) throw new AppError("No such post", 404, "NOT_FOUND");
}

export async function removePost(user: User, id: number) {
  const done = await q("delete from creator_posts where id=$1 and user_id=$2 returning id", [id, user.id]);
  if (!done.length) throw new AppError("No such post", 404, "NOT_FOUND");
}
