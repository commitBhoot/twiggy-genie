import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { remember, together } from "./cache.ts";
import { q } from "./db.ts";
import { allergensNamed } from "./guard.ts";
import { AppError } from "./errors.ts";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

export type User = {
  id: number; email: string; name: string; city: string; address: string; lat: number; lng: number;
  diet: (typeof DIETS)[number]; allergens: string[]; budget: number | null;
  /** Hash of the token in use. Order confirmations are bound to it. */
  session: string;
  /** Signed in on the site. A token made for an AI client is not, however it is sent. */
  web: boolean;
};

const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).default("Twiggy user"),
  city: z.enum(CITIES).default("Bengaluru"),
  address: z.string().trim().max(200).default(""),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).default([]),
  budget: z.number().int().positive().max(100000).nullable().default(null),
});

const DIET_WORDS: Record<string, User["diet"]> = {
  veg: "veg", vegetarian: "veg", "pure veg": "veg", vegan: "veg", jain: "jain", eggetarian: "eggetarian", eggitarian: "eggetarian",
  nonveg: "nonveg", "non veg": "nonveg", nonvegetarian: "nonveg", "non vegetarian": "nonveg",
};
const CITY_WORDS: Record<string, string> = { ...Object.fromEntries(CITIES.map((c) => [c.toLowerCase(), c])), bangalore: "Bengaluru", blr: "Bengaluru", poona: "Pune", bombay: "Mumbai", madras: "Chennai", "new delhi": "Delhi" };

/** Other programs write "Vegetarian", "peanuts" or "Bangalore" and mean what we know. Whatever is still unknown is refused below, never guessed. */
export function readProfile(input: unknown) {
  const p = { ...(input as Record<string, unknown>) };
  const word = (v: unknown) => (typeof v === "string" ? v : "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  p.allergens = typeof p.allergens === "string" ? p.allergens.split(",") : p.allergens ?? undefined;
  if (Array.isArray(p.allergens) && p.allergens.length > 50) p.allergens = "more than 50"; // not a list, so refused below without a look at each entry
  if (Array.isArray(p.allergens)) p.allergens = [...new Set(p.allergens.filter((a) => word(a) !== "none").flatMap((a) => (typeof a === "string" ? allergensNamed(a) : [a])))];
  // vegan is no diet of the dataset, but it is exactly these three rules
  if (word(p.diet) === "vegan" && Array.isArray(p.allergens ??= [])) p.allergens = [...new Set([...(p.allergens as string[]), "dairy", "egg"])];
  p.diet = DIET_WORDS[word(p.diet)] ?? p.diet;
  p.city = CITY_WORDS[word(p.city).replace(/,.*| ncr$/, "")] ?? p.city;
  if (typeof p.budget === "string" && /^\d+(\.\d+)?$/.test(p.budget)) p.budget = Number(p.budget);
  if (typeof p.budget === "number") p.budget = Math.floor(p.budget);
  return profileSchema.parse(p);
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// takes about 40 ms, so it must not run on the main thread, where it would hold up everyone else
const slowHash = promisify(scrypt) as (password: string, salt: string, length: number) => Promise<Buffer>;
async function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${(await slowHash(password, salt, 32)).toString("hex")}`;
}

// no map picker: an address defaults to the centre of the city's restaurants
async function locate(city: string, lat?: number, lng?: number) {
  if (lat !== undefined && lng !== undefined) return { lat, lng };
  return centre(city, async () => (await q("select avg(lat) as lat, avg(lng) as lng from restaurants where city=$1", [city]))[0]);
}
const centre = remember<{ lat: number; lng: number }>(() => 3600);

/** Without a password nobody can log in to the account; it only works through its token. */
export async function createUser(email: string, password: string | null, input: unknown): Promise<number> {
  const p = readProfile(input);
  const { lat, lng } = await locate(p.city, p.lat, p.lng);
  const rows = await q(
    `insert into users(email, pass_hash, name, city, address, lat, lng, diet, allergens, budget)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (email) do nothing returning id`,
    [email.toLowerCase(), password === null ? "none" : await hashPassword(password), p.name, p.city, p.address || `${p.city} city centre`, lat, lng,
      p.diet, JSON.stringify(p.allergens), p.budget],
  );
  if (!rows.length) throw new AppError("That email is already registered", 409, "EMAIL_TAKEN");
  return rows[0].id;
}

export async function updateProfile(userId: number, input: unknown) {
  const p = readProfile(input);
  const { lat, lng } = await locate(p.city, p.lat, p.lng);
  await q(`update users set name=$2, city=$3, address=$4, lat=$5, lng=$6, diet=$7, allergens=$8, budget=$9 where id=$1`,
    [userId, p.name, p.city, p.address || `${p.city} city centre`, lat, lng, p.diet, JSON.stringify(p.allergens), p.budget]);
}

export async function login(email: string, password: string): Promise<number> {
  const [row] = await q("select id, pass_hash from users where email=$1", [email.toLowerCase()]);
  const [salt] = (row?.pass_hash ?? "00:00").split(":");
  const given = Buffer.from(await hashPassword(password, salt));
  const stored = Buffer.from(row?.pass_hash ?? "");
  if (!row || given.length !== stored.length || !timingSafeEqual(given, stored)) {
    throw new AppError("Wrong email or password", 401, "BAD_CREDENTIALS");
  }
  return row.id;
}

/** Returns the raw token once; only its hash is stored. */
export async function createToken(userId: number, web = false): Promise<string> {
  const token = `tw_${randomBytes(24).toString("base64url")}`;
  await q("insert into tokens values($1,$2, now() + interval '30 days', $3)", [sha(token), userId, web]);
  return token;
}

// read on every request, never remembered: a logout or a new allergy must count at once
const signedIn = together(async (hashes: string[]) => {
  const rows = await q<User>(`select u.id, email, name, city, address, lat, lng, diet, allergens, budget, t.hash as session, t.web from tokens t
    join users u on u.id = t.user_id where t.hash = any($1) and t.expires_at > now()`, [hashes]);
  return new Map(rows.map((r) => [r.session, r]));
});

export async function userByToken(token: string | undefined): Promise<User> {
  const user = token && (await signedIn(sha(token))).get(sha(token));
  if (!user) throw new AppError("Invalid or missing token", 401, "UNAUTHORIZED");
  return { ...user };
}

export const COOKIE = "twiggy_session";

export const readToken = (request: Request) =>
  request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]
  ?? request.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];

export const userFromRequest = (request: Request) => userByToken(readToken(request));

export const revokeToken = (token: string) => q("delete from tokens where hash=$1", [sha(token)]);
