// The most viewed food Shorts of the last 7 days, from the official YouTube Data API. Off until YOUTUBE_API_KEY is set.
// YouTube's rules forbid a score of our own made from views or likes, so these are ordered by YouTube's own view counts and nothing else.
import { remember } from "./cache.ts";
import { q } from "./db.ts";

/** What is searched for, and the dishes of ours it matches. YouTube allows 100 searches a day: 12 of these every 6 hours is 48. */
const SEARCHES: Record<string, RegExp> = {
  biryani: /biryani/i, "masala dosa": /masala ?dosa/i, "butter chicken": /butter ?chicken/i, "pav bhaji": /pav ?bhaji/i, "pani puri": /pani ?puri/i, "vada pav": /vada ?pav/i,
  "chole bhature": /chole ?bhature/i, "dal makhani": /dal ?makhani/i, "kathi roll": /kathi ?roll/i, "gulab jamun": /gulab ?jamun/i, rasmalai: /rasmalai/i, brownie: /brownie/i,
};
export type Short = { about: string; id: string; channel: string; views: number; paid: boolean };
export const shows = (short: Short, dish: string) => !!SEARCHES[short.about]?.test(dish);

async function youtube(path: string, params: Record<string, string>): Promise<any[]> {
  const response = await fetch(`${process.env.YOUTUBE_BASE_URL || "https://www.googleapis.com/youtube/v3"}/${path}?${new URLSearchParams(params)}`, {
    // in a header, so the key cannot end up in a logged address
    headers: { "X-goog-api-key": process.env.YOUTUBE_API_KEY! }, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);
  return ((await response.json()) as { items?: any[] }).items ?? [];
}

const seconds = (duration = "") => {
  const [, h, m, s] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration) ?? [];
  return duration ? 3600 * +(h ?? 0) + 60 * +(m ?? 0) + +(s ?? 0) : Infinity;
};

async function fetchShorts(): Promise<Short[]> {
  const publishedAfter = new Date(Date.now() - 7 * 86400_000).toISOString();
  const searches = await Promise.allSettled(Object.keys(SEARCHES).map(async (about) => (await youtube("search", {
    part: "id", q: about, type: "video", videoDuration: "short", videoEmbeddable: "true", safeSearch: "strict", regionCode: "IN", order: "viewCount", publishedAfter, maxResults: "12",
  })).map((r) => [r.id?.videoId, about] as const)));
  const failed = searches.find((s) => s.status === "rejected");
  if (failed) console.error("Shorts search:", (failed.reason as Error).message);
  if (searches.every((s) => s.status === "rejected")) throw new Error("no search worked");
  const about = new Map(searches.flatMap((s) => (s.status === "fulfilled" ? s.value : [])).filter(([id]) => /^[\w-]{11}$/.test(id ?? "")));
  const ids = [...about.keys()];
  const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => youtube("videos", {
    part: "snippet,contentDetails,statistics,status,player,paidProductPlacementDetails", id: ids.slice(50 * i, 50 * i + 50).join(","), maxHeight: "800",
  })));
  return pages.flat()
    // YouTube has no "is a Short" field: a Short is upright and at most 3 minutes. The title must name the dish, as search also returns loose matches
    .filter((v) => v.status?.embeddable && !v.status.madeForKids && v.statistics?.viewCount && seconds(v.contentDetails?.duration) <= 180
      && +v.player?.embedHeight > +v.player?.embedWidth && about.has(v.id) && SEARCHES[about.get(v.id)!].test(v.snippet?.title.replace(/#/g, "") ?? ""))
    .map((v) => ({ about: about.get(v.id)!, id: v.id, channel: String(v.snippet.channelTitle).slice(0, 80), views: +v.statistics.viewCount, paid: !!v.paidProductPlacementDetails?.hasPaidProductPlacement }))
    .sort((a, b) => b.views - a.views);
}

const recent = remember<Short[]>(() => 300);
/** Kept in the database, so all servers together ask YouTube once in 6 hours. Any failure only means older Shorts, or none. */
export const trending = (): Promise<Short[]> => (!process.env.YOUTUBE_API_KEY ? Promise.resolve([]) : recent("all", async () => {
  try {
    const [turn] = await q(`insert into feeds(name, asked_at) values('shorts', now())
      on conflict (name) do update set asked_at = now() where feeds.asked_at < now() - interval '6 hours' returning name`);
    if (turn) {
      await fetchShorts().then((videos) => q("update feeds set videos=$1, got_at=now() where name='shorts'", [JSON.stringify(videos)]), async (error) => {
        console.error("Shorts:", (error as Error).message);
        await q("update feeds set asked_at = now() - interval '5 hours' where name='shorts'"); // try again in an hour
      });
    }
    // after two days without news they are not trending any more
    const [feed] = await q("select videos from feeds where name='shorts' and got_at > now() - interval '2 days'");
    return feed?.videos ?? [];
  } catch (error) {
    console.error("Shorts:", (error as Error).message);
    return [];
  }
}));
