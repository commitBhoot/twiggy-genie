import type { VegType } from "./types.ts";

// One line set, 18px, 1.5 stroke, drawn for this app. Decorative: the text next to an icon carries the meaning.
const PATHS = {
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 4.5L21 19.5H3zM12 10v4.5M12 17v.01",
  mic: "M12 3.5a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-5 0V6A2.5 2.5 0 0 1 12 3.5zM6 11a6 6 0 0 0 12 0M12 17v3.5",
  stop: "M7 7h10v10H7z",
  send: "M12 19V5M6 11l6-6 6 6",
  speaker: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11",
  muted: "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5",
  replay: "M5 5v5h5M5.5 10A7.5 7.5 0 1 1 4.5 14",
  up: "M6 15l6-6 6 6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
  shield: "M12 3.5l7.5 3V12c0 4.5-3.2 7.4-7.5 8.5C7.7 19.4 4.5 16.5 4.5 12V6.5zM9 12l2.2 2.2L15.2 10",
  plug: "M9 3.5v5M15 3.5v5M6.5 8.5h11V12a5.5 5.5 0 0 1-11 0zM12 17.5v3",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4 4",
  left: "M15 5l-7 7 7 7",
  pin: "M12 21s-7-6-7-11.5a7 7 0 0 1 14 0C19 15 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  heart: "M12 20S4 15 4 9.200A4.200 4.200 0 0 1 12 7a4.200 4.200 0 0 1 8 2.200C20 15 12 20 12 20z",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  star: "M12 4l2.500 5.100 5.500.800-4 3.900 1 5.600-5-2.700-5 2.700 1-5.600-4-3.900 5.500-.800z",
  exit: "M14 4.5H6v15h8M10.5 12H20M16.5 8.5L20 12l-3.5 3.5",
} as const;

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** A twig that is also an order spike: the product mark. */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path d="M12 21V8M12 15c-4 0-6-2-6.5-5.5C9.5 9.5 12 11.5 12 15zM12 11c0-4 2-6.5 6.5-7.5C18.5 8 16 11 12 11z" />
  </svg>
);

const DIET_MARKS: Record<VegType, string> = { veg: "Veg", egg: "Contains egg", nonveg: "Non-veg" };

/** The square-and-dot mark printed on Indian food packaging, always with its meaning in words. */
export const DietMark = ({ type, jain }: { type: string; jain?: boolean }) => (
  <span className={`diet ${type}`}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="1" y="1" width="14" height="14" rx="1.5" /><circle cx="8" cy="8" r="3.5" />
    </svg>
    {DIET_MARKS[type as VegType] ?? type}{jain && ", Jain friendly"}
  </span>
);

export const Spice = ({ level }: { level: number }) => (
  <span className="spice">
    <span className="pips" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= level ? "on" : ""} />)}</span>
    Spice {level} of 5
  </span>
);
