import { readFileSync } from "node:fs";
import { join } from "node:path";

type Query = (sql: string, params?: unknown[]) => Promise<any[]>;

const SCHEMA = [
  `create table if not exists users(id serial primary key, email text unique not null, pass_hash text not null,
    name text not null, city text not null, address text not null, lat float8 not null, lng float8 not null,
    diet text not null check (diet in ('veg','jain','eggetarian','nonveg')), allergens jsonb not null default '[]', budget int)`,
  `create table if not exists tokens(hash text primary key, user_id int not null references users on delete cascade, expires_at timestamptz not null)`,
  `create table if not exists restaurants(id text primary key, name text, city text, cuisine text, description text,
    lat float8, lng float8, rating float8, open_hours text, is_open boolean, price_band int)`,
  `create table if not exists dishes(id text primary key, restaurant_id text references restaurants, name text, veg_type text,
    jain_friendly boolean, spice_level int, allergens jsonb, price int, prep_minutes int, rating float8)`,
  `create index if not exists dishes_restaurant on dishes(restaurant_id)`,
  // the owner approves and pays; the eater is whose diet and allergies apply, a friend in a group order
  `create table if not exists cart_lines(owner_id int references users on delete cascade, eater_id int references users on delete cascade,
    dish_id text references dishes, quantity int not null check (quantity between 1 and 50), primary key(owner_id, eater_id, dish_id))`,
  `create table if not exists confirmations(id text primary key, user_id int references users on delete cascade,
    cart_hash text not null, total int not null, expires_at timestamptz not null, used_at timestamptz)`,
  // one live confirmation per user, so a single cart can never be ordered twice
  `create unique index if not exists confirmations_live on confirmations(user_id) where used_at is null`,
  `create table if not exists orders(id text primary key, user_id int references users on delete cascade, restaurant_id text,
    items jsonb not null, total int not null, address text not null, eta_minutes int not null,
    placed_at timestamptz not null default now(), cancelled_at timestamptz)`,
  `alter table confirmations add column if not exists session text not null default ''`,
  // the id of the second approval of a large order, made when the first one is given
  `alter table confirmations add column if not exists second_id text unique`,
  `alter table orders add column if not exists confirmation_id text unique`,
  `create table if not exists audit_log(id bigserial primary key, user_id int references users on delete cascade,
    action text not null, code text not null, ms int not null default 0, at timestamptz not null default now())`,
  // made by signing in on the site, not handed out for an AI client
  `alter table tokens add column if not exists web boolean not null default false`,
  // allergens the eater ticked off for this one dish, see releaseAllergens
  `alter table cart_lines add column if not exists accepted jsonb not null default '[]'`,
  `alter table users add column if not exists taste_since timestamptz`,
  `create index if not exists orders_placed on orders(placed_at)`,
  `create index if not exists orders_user on orders(user_id)`,
  `create table if not exists groups(id text primary key, host_id int not null references users on delete cascade, order_id text,
    created_at timestamptz not null default now())`,
  `create unique index if not exists groups_open on groups(host_id) where order_id is null`,
  `create table if not exists group_members(group_id text references groups on delete cascade, user_id int references users on delete cascade,
    primary key(group_id, user_id))`,
  // Save and Skip in the Crave feed
  `create table if not exists dish_votes(user_id int references users on delete cascade, dish_id text references dishes,
    liked boolean not null, at timestamptz not null default now(), primary key(user_id, dish_id))`,
  `create table if not exists chats(user_id int primary key references users on delete cascade, state jsonb not null)`,
  // brand is set when the post was paid for, and is always shown
  `create table if not exists creator_posts(id serial primary key, user_id int not null references users on delete cascade, dish_id text not null references dishes,
    handle text not null, url text not null, line text not null, brand text, status text not null default 'pending' check (status in ('pending','approved','rejected')),
    created_at timestamptz not null default now())`,
  `create unique index if not exists creator_posts_url on creator_posts(url) where status <> 'rejected'`,
  `create table if not exists post_events(post_id int references creator_posts on delete cascade, user_id int references users on delete cascade,
    did text not null check (did in ('open','add')), at timestamptz not null default now(), primary key(post_id, user_id, did))`,
  // what was last fetched from outside, shared by all servers
  `create table if not exists feeds(name text primary key, asked_at timestamptz not null, got_at timestamptz, videos jsonb not null default '[]')`,
];

async function connect(): Promise<Query> {
  let q: Query;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    // one stuck query must not hold a connection, or everyone waiting for it, forever. Timed here, as Neon's pooler refuses statement_timeout
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 10_000, query_timeout: 10_000 });
    pool.on("error", (error) => console.error("idle database connection dropped", error));
    // a frozen server does not notice that the database hung up, so after a quiet spell idle connections are tried first and dead ones dropped
    let used = Date.now();
    let checked: Promise<unknown> = Promise.resolve();
    q = async (sql, params) => {
      if (Date.now() - used > 5000) checked = Promise.allSettled(Array.from({ length: pool.idleCount }, () => pool.query("select 1")));
      used = Date.now();
      await checked;
      return (await pool.query(sql, params)).rows;
    };
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is not set"); // its disk cannot be written to
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite(process.env.PGLITE_DIR ?? ".pglite");
    q = async (sql, params) => (await db.query(sql, params)).rows as any[];
  }
  // a multi-statement query is one transaction; the lock stops two cold starts racing on an empty database
  if (process.env.DATABASE_URL) await q(["select pg_advisory_xact_lock(7001)", ...SCHEMA].join(";"));
  else for (const statement of SCHEMA) await q(statement);
  await seed(q);
  return q;
}

async function seed(q: Query) {
  const [{ n }] = await q("select count(*)::int as n from dishes");
  if (n >= 3000) return;
  for (const table of ["restaurants", "dishes"]) {
    const json = readFileSync(join(process.cwd(), "data", `${table}.json`), "utf8");
    await q(`insert into ${table} select * from jsonb_populate_recordset(null::${table}, $1::jsonb) on conflict do nothing`, [json]);
  }
}

// one connection per process, even when the bundler loads this module more than once
const g = globalThis as { twiggyDb?: Promise<Query> };

export async function q<T = any>(sql: string, params?: unknown[]): Promise<T[]> {
  g.twiggyDb ??= connect().catch((error) => {
    g.twiggyDb = undefined;
    throw error;
  });
  return (await g.twiggyDb)(sql, params);
}
