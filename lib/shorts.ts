// The most viewed food Shorts of the last 7 days, from the official YouTube Data API. Off until YOUTUBE_API_KEY is set.
// YouTube's rules forbid a score of our own made from views or likes, so these are ordered by YouTube's own view counts and nothing else.
import { remember } from "./cache.ts";
import { q } from "./db.ts";

/** What is searched for, and the dishes of ours it matches. YouTube allows 100 searches a day: 12 of these every 6 hours is 48. */
const SEARCHES: Record<string, RegExp> = {
  biryani: /biryani/i, "masala dosa": /masala ?dosa/i, "butter chicken": /butter ?chicken/i, "pav bhaji": /pav ?bhaji/i, "pani puri": /pani ?puri/i, "vada pav": /vada ?pav/i,
  "chole bhature": /chole ?bhature/i, "dal makhani": /dal ?makhani/i, "kathi roll": /kathi ?roll/i, "gulab jamun": /gulab ?jamun/i, rasmalai: /rasmalai/i, brownie: /brownie/i,
};
/** A video that shows meat or egg, or a dish that usually has meat without saying it does not, is kept away from vegetarian dishes. */
const MEAT = /non[- ]?veg|chicken|murgh|mutton|gosht|beef|pork|keema|fish|prawn|\beggs?\b|\banda\b|चिकन|मटन|मुर्ग|अंडा/i;
const VEG = /\bveg|paneer|aloo|mushroom|soya|वेज|पनीर/i;
const hasMeat = (about: string, title: string) => MEAT.test(title) || /chicken/.test(about) || (/biryani|roll/.test(about) && !VEG.test(title));
/** Made with AI or drawn, by the creator's own words. YouTube's marker for it is not in what others can read: absent on 298 of 298 videos on 27 December 2026. Case matters: "bhai" and "rasmalai" end in ai. */
const AI = /\bA\.?I\b|[a-z]AI\b|\bA[Ii][A-Z][a-z]|एआई/;
const MADE = /#ai\b|\bai[ -]?(?:generated|videos?|art|cooking|food|story|stories|animation|made|recipes?|short)|ghibli|midjourney|\bveo ?\d|\bsora\b|kling|animat|cartoon|pixar|anime\b|\bcgi\b|\b3d\b|generated|synthetic|artificial intelligence/i;
export const isMade = (...words: string[]) => words.some((w) => AI.test(w) || MADE.test(w));
/** A title that runs the food down, like "Worst Food Combo", has no place above an order button. */
const PUTS_OFF = /\bworst\b|unhealthy|\bgross\b|disgust|\byuck|\bdirty\b|unhygienic|poison|\bexpired\b|adulterat|\b(?:never|don['’]?t) (?:eat|try|buy)|\balert\b|\bscam\b|\bfake\b|cockroach|\binsects?\b|vomit|\bruin|\bbekar\b|\bgand[ai]\b|\bghatiya\b|\bnakli\b|गंद[ाी]|घटिया|बेकार|नकली|🤢|🤮/iu;
export const putsOff = (title: string) => PUTS_OFF.test(title);
/** What the creator wrote above the video, without hashtags and the newest emoji, which older phones and Windows 10 show as an empty box. */
export const said = (title: string) => {
  const words = title.replace(/[#|]\S*|[\uFFFC\u{1F979}\u{1FA70}-\u{1FAFF}]/gu, " ").replace(/\s+/g, " ").trim();
  return words.length <= 72 ? words : `${words.slice(0, 72).replace(/\s+\S*$/, "")}…`; // two lines on a phone
};
export type Short = { about: string; id: string; channel: string; said: string; views: number; paid: boolean; meat: boolean };
export const shows = (short: Short, dish: { name: string; veg_type: string }) => !!SEARCHES[short.about]?.test(dish.name) && (!short.meat || dish.veg_type === "nonveg");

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

async function fetchShorts(old: Short[]): Promise<Short[]> {
  const publishedAfter = new Date(Date.now() - 7 * 86400_000).toISOString();
  const missed: string[] = [];
  const found = await Promise.all(Object.keys(SEARCHES).map((about) => youtube("search", {
    part: "id", q: about, type: "video", videoDuration: "short", safeSearch: "strict", regionCode: "IN", order: "viewCount", publishedAfter, maxResults: "25",
    topicId: "/m/02wbm", // YouTube's own topic for food
  }).catch((error) => { console.error(`Shorts of ${about}:`, error.message); missed.push(about); return []; })));
  const ids = [...new Set(found.flat().map((r) => r.id?.videoId).filter((id) => /^[\w-]{11}$/.test(id ?? "")))];
  const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => youtube("videos", {
    part: "snippet,contentDetails,statistics,player,paidProductPlacementDetails", id: ids.slice(50 * i, 50 * i + 50).join(","), maxHeight: "800",
  })));
  const fresh = pages.flat().flatMap((v): Short[] => {
    // YouTube has no "is a Short" field: a Short is upright and at most 3 minutes. The title must name the dish, as search also returns loose matches
    const title = String(v.snippet?.title ?? "").replace(/#/g, ""), about = Object.keys(SEARCHES).find((a) => SEARCHES[a].test(title));
    if (!about || !v.statistics?.viewCount || seconds(v.contentDetails?.duration) > 180 || !(+v.player?.embedHeight > +v.player?.embedWidth)) return [];
    if (putsOff(v.snippet.title) || isMade(v.snippet.title, v.snippet.channelTitle, v.snippet.description ?? "", (v.snippet.tags ?? []).join(" "))) return [];
    return [{ about, id: v.id, said: said(v.snippet.title), channel: String(v.snippet.channelTitle).trim().slice(0, 80), views: +v.statistics.viewCount, paid: !!v.paidProductPlacementDetails?.hasPaidProductPlacement, meat: hasMeat(about, title) }];
  });
  const perFood = new Map<string, number>();
  // a food whose search failed keeps what it had
  const all = [...fresh, ...old.filter((v) => missed.includes(v.about) && !fresh.some((f) => f.id === v.id))].sort((a, b) => b.views - a.views)
    .filter((v) => { const n = perFood.get(v.about) ?? 0; perFood.set(v.about, n + 1); return n < 4; }); // so one food does not fill the feed
  if (!all.length) throw new Error("no usable videos");
  return all;
}

const refreshed = remember<void>(() => 300);
/**
 * Asks YouTube when it is time to. Runs after a reply was sent, so nobody waits for YouTube.
 * The turn is taken in the database: all servers together ask once in 6 hours, or 4 after a failure. That is at most 84 of the 100 searches a day.
 */
export const refreshShorts = (): Promise<void> => (!process.env.YOUTUBE_API_KEY ? Promise.resolve() : refreshed("all", async () => {
  try {
    const [turn] = await q(`insert into feeds(name, asked_at) values('reels', now())
      on conflict (name) do update set asked_at = now() where feeds.asked_at < now() - interval '6 hours' returning videos`);
    if (!turn) return;
    try {
      await q("update feeds set videos=$1, got_at=now() where name='reels'", [JSON.stringify(await fetchShorts(turn.videos))]);
    } catch (error) {
      await q("update feeds set asked_at = now() - interval '2 hours' where name='reels'");
      throw error;
    }
  } catch (error) {
    console.error("Shorts:", (error as Error).message);
  }
}));

const kept = remember<Short[]>(() => Number(process.env.CATALOGUE_SECONDS ?? 30));
/** What was last fetched. After two days without news it is not trending any more. A failure only means no Shorts. */
export const trending = (): Promise<Short[]> => (!process.env.YOUTUBE_API_KEY ? Promise.resolve([]) : kept("all", () =>
  q("select videos from feeds where name='reels' and got_at > now() - interval '2 days'").then(([feed]) => (feed?.videos ?? []).filter((v: Short) => !putsOff(v.said)), (error) => {
    console.error("Shorts:", (error as Error).message);
    return [];
  })));
