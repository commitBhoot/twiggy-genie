// Dish pictures. The dataset has none, so these are free photos of the dish, with a drawing of every dish on a steel plate
// behind them. Neither says anything about ingredients or allergens. All coordinates live on a 320 x 326 plate.
import { useState, type ReactNode } from "react";
import photos from "../../data/photos.json";

type P = [number, number];
/** Even, natural looking spread that is the same on every render. */
const spread = (n: number, radius: number, [cx, cy]: P = [160, 160], turn = 0): P[] =>
  Array.from({ length: n }, (_, i) => {
    const r = radius * Math.sqrt((i + 0.5) / n), a = i * 2.4 + turn;
    return [Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))];
  });
const each = (points: P[], draw: (x: number, y: number, i: number) => ReactNode) => <>{points.map(([x, y], i) => <g key={i}>{draw(x, y, i)}</g>)}</>;

const Dot = ({ at: [x, y], r, c }: { at: P; r: number; c: string }) => <circle cx={x} cy={y} r={r} fill={c} />;
const dots = (n: number, radius: number, r: number, c: string, at?: P, turn?: number) => each(spread(n, radius, at, turn), (x, y) => <Dot at={[x, y]} r={r} c={c} />);
const Bar = ({ x, y, w, h, c, turn = 0, rx = 3 }: { x: number; y: number; w: number; h: number; c: string; turn?: number; rx?: number }) =>
  <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={rx} fill={c} transform={`rotate(${turn} ${x} ${y})`} />;

/** Small steel cup. */
const Cup = ({ at: [x, y], r = 32, c, children }: { at: P; r?: number; c: string; children?: ReactNode }) => (
  <><circle cx={x + 2} cy={y + 5} r={r + 3} fill="#8d9596" /><circle cx={x} cy={y} r={r + 3} fill="#dfe4e4" /><circle cx={x} cy={y} r={r - 1} fill="#a9b1b2" /><circle cx={x} cy={y} r={r - 4} fill={c} />{children}</>
);
/** Wide bowl in the middle of the plate. */
const Bowl = ({ rim, c, children }: { rim: string; c: string; children?: ReactNode }) => (
  <><circle cx="162" cy="168" r="94" fill="#8d9596" /><circle cx="160" cy="162" r="94" fill="#e3e8e8" /><circle cx="160" cy="162" r="86" fill={rim} /><circle cx="160" cy="162" r="81" fill={c} />{children}</>
);
const Leaf = ({ at: [x, y], c = "#3f6b2c", turn = 0, s = 1 }: { at: P; c?: string; turn?: number; s?: number }) =>
  <path d="M-9 1Q0-8 11-1Q1 8-9 1z" fill={c} transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`} />;
const leaves = (points: P[], c?: string, s?: number) => each(points, (x, y, i) => <Leaf at={[x, y]} c={c} turn={i * 67} s={s} />);
/** A piece with a darker underside: meat, dumplings, fried things. */
const Lump = ({ at: [x, y], c, under, w = 22, h = 17, turn = 0 }: { at: P; c: string; under: string; w?: number; h?: number; turn?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}><ellipse cx="1" cy="4" rx={w} ry={h} fill={under} /><ellipse rx={w} ry={h} fill={c} /><ellipse cx={-w * 0.25} cy={-h * 0.3} rx={w * 0.45} ry={h * 0.35} fill="#fff" opacity="0.16" /></g>
);
const lumps = (points: P[], c: string, under: string, w?: number, h?: number) => each(points, (x, y, i) => <Lump at={[x, y]} c={c} under={under} w={w} h={h} turn={i * 47} />);
const Cube = ({ at: [x, y], c = "#fbf3df", under = "#dcc79c", s = 26, turn = 0 }: { at: P; c?: string; under?: string; s?: number; turn?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}><rect x={-s / 2} y={-s / 2 + 4} width={s} height={s} rx="5" fill={under} /><rect x={-s / 2} y={-s / 2} width={s} height={s} rx="5" fill={c} /></g>
);
const cubes = (points: P[], c?: string, under?: string, s?: number) => each(points, (x, y, i) => <Cube at={[x, y]} c={c} under={under} s={s} turn={i * 31 - 20} />);
const Egg = ({ at: [x, y], turn = 0 }: { at: P; turn?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}><ellipse cx="1" cy="4" rx="25" ry="19" fill="#cdbf9d" /><ellipse rx="25" ry="19" fill="#fffaf0" /><circle cx="2" r="11" fill="#f0a92b" /></g>
);
const Cream = ({ c = "#fdf0dc" }: { c?: string }) => <path d="M118 168c4-34 46-46 66-24s2 48-20 42-14-28 4-26" fill="none" stroke={c} strokeWidth="6" strokeLinecap="round" />;
const Ring = ({ at: [x, y], r = 15, c = "#a8486f" }: { at: P; r?: number; c?: string }) => <circle cx={x} cy={y} r={r} fill="none" stroke={c} strokeWidth="4" />;
const Lemon = ({ at: [x, y], turn = 0 }: { at: P; turn?: number }) => <path d="M-20 0a20 20 0 0 1 40 0z" fill="#ecd94a" stroke="#c9b22e" strokeWidth="3" transform={`translate(${x} ${y}) rotate(${turn})`} />;
const Raita = ({ at }: { at: P }) => <Cup at={at} r={30} c="#f1f0df"><Leaf at={[at[0] - 4, at[1] - 6]} /><Dot at={[at[0] + 8, at[1] + 6]} r={2} c="#5a3216" /></Cup>;
const Sambar = ({ at }: { at: P }) => <Cup at={at} r={40} c="#b9561a"><Dot at={[at[0] - 12, at[1] - 10]} r={5} c="#e2902f" /><Dot at={[at[0] + 10, at[1] + 10]} r={6} c="#e2902f" /><Bar x={at[0] - 2} y={at[1] + 14} w={18} h={7} c="#5f7a33" turn={24} />{dots(4, 24, 2, "#4a1d0b", at, 1)}</Cup>;
/** Heap of rice: grains on a soft mound. */
const Rice = ({ c, grain, under, r = 96, children }: { c: string; grain: string; under: string; r?: number; children?: ReactNode }) => (
  <><circle cx="162" cy="168" r={r} fill={under} /><circle cx="160" cy="162" r={r} fill={c} />{each(spread(64, r - 10, [160, 162]), (x, y, i) => <Bar x={x} y={y} w={12} h={4} c={grain} turn={i * 53} rx={2} />)}{children}</>
);
const Bun = ({ at: [x, y], turn = 0, s = 1, children }: { at: P; turn?: number; s?: number; children?: ReactNode }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${s})`}><rect x="-38" y="-30" width="76" height="70" rx="20" fill="#9a5a1c" /><rect x="-38" y="-36" width="76" height="70" rx="20" fill="#d28a37" /><rect x="-28" y="-29" width="50" height="40" rx="16" fill="#e2a553" />{children}</g>
);
const Dosa = ({ filling }: { filling: string }) => (
  <><path d="M56 214L214 92q18-6 24 10L118 254q-40 6-62-40z" fill="#8a4c12" /><path d="M54 206L212 86q18-6 24 10L116 246q-40 6-62-40z" fill="#d9912f" /><path d="M72 206L208 102q10-2 14 6L118 228q-28 2-46-22z" fill={filling} />
    {each([[118, 188], [140, 176], [160, 150], [184, 132], [110, 212], [198, 114], [150, 190]], (x, y) => <Dot at={[x, y]} r={3.4} c="#a55a18" />)}
    <Cup at={[104, 104]} r={36} c="#b9561a"><Dot at={[110, 94]} r={5} c="#e2902f" />{dots(3, 16, 2.6, "#4a1d0b", [102, 108])}</Cup><Raita at={[222, 200]} /></>
);
const curry = (c: string, rim: string, children: ReactNode) => <Bowl rim={rim} c={c}>{children}</Bowl>;
const MID = [160, 162] as P;
const greens = (n: number, radius: number, s = 1.5) => each(spread(n, radius, MID), (x, y, i) => <Leaf at={[x, y]} c={["#4f7f35", "#6b9a45", "#3f6b2c"][i % 3]} turn={i * 71} s={s} />);

export const PLATES: Record<string, () => ReactNode> = {
  // South Indian
  "Idli Sambar": () => <>{each([[104, 176], [160, 214], [112, 236]], (x, y) => <><circle cx={x + 2} cy={y + 5} r="38" fill="#a9b1b2" /><circle cx={x} cy={y} r="38" fill="#efe7d3" /><circle cx={x - 2} cy={y - 3} r="33" fill="#fbf7ec" />{dots(5, 24, 1.6, "#e2d8c0", [x, y])}</>)}<Sambar at={[198, 104]} /><Raita at={[232, 192]} /></>,
  "Masala Dosa": () => <Dosa filling="#e8ac4c" />,
  "Mysore Masala Dosa": () => <Dosa filling="#cf5a2a" />,
  "Medu Vada": () => <>{each([[108, 130], [130, 216], [208, 214]], (x, y) => <><circle cx={x + 2} cy={y + 6} r="40" fill="#7d4212" /><circle cx={x} cy={y} r="40" fill="#c07a28" /><circle cx={x - 3} cy={y - 4} r="31" fill="#d2923d" /><circle cx={x} cy={y} r="11" fill="#d9dede" />{dots(5, 30, 2, "#7d4212", [x, y], 1)}</>)}<Sambar at={[212, 112]} /></>,
  "Lemon Rice": () => <Rice c="#efc52f" grain="#f9e07a" under="#b8901a">{leaves([[120, 130], [196, 150], [150, 212], [176, 108]])}{dots(9, 74, 3, "#5a3216", MID, 2)}<Lemon at={[214, 226]} turn={-30} /></Rice>,
  "Rava Upma": () => <Rice c="#f0e2bd" grain="#fbf3da" under="#bfab7c">{dots(7, 70, 5, "#5f9a3a", MID, 1)}{each(spread(7, 76, MID, 3), (x, y, i) => <Bar x={x} y={y} w={9} h={9} c="#e07b28" turn={i * 40} rx={2} />)}{leaves([[140, 140], [186, 190]])}</Rice>,
  "Chettinad Chicken": () => curry("#7a3514", "#5a240c", <>{lumps([[124, 138], [190, 134], [152, 190], [204, 192], [160, 146]], "#a55b26", "#54220b", 25, 19)}{leaves([[110, 190], [178, 164], [150, 112]])}{dots(8, 70, 2.5, "#2e1006", MID, 2)}</>),
  // Chinese
  "Chilli Paneer": () => curry("#b5341a", "#86230f", <>{cubes([[122, 138], [172, 122], [206, 160], [150, 172], [118, 190], [186, 204]])}{each([[146, 144], [196, 188], [150, 210], [182, 150]], (x, y, i) => <Bar x={x} y={y} w={26} h={10} c="#4f7f35" turn={i * 50} />)}</>),
  "Veg Manchurian": () => curry("#8a3513", "#63230a", <>{lumps([[122, 132], [178, 122], [208, 168], [156, 170], [116, 188], [172, 212]], "#a9562a", "#4a1a07", 24, 23)}{dots(9, 74, 3, "#6b9a45", MID, 1)}</>),
  "Kung Pao Chicken": () => curry("#8f2c14", "#661c0a", <>{lumps([[120, 140], [170, 124], [202, 168], [152, 184], [116, 196]], "#c0702f", "#5c2109", 23, 17)}{each([[146, 152], [190, 142], [182, 206], [134, 168]], (x, y, i) => <Bar x={x} y={y} w={30} h={7} c="#d3281c" turn={i * 55 - 20} rx={3.5} />)}{dots(6, 72, 4, "#6b9a45", MID, 3)}</>),
  "Schezwan Fried Rice": () => <Rice c="#d9652a" grain="#f09a52" under="#96400f">{each(spread(8, 78, MID, 1), (x, y, i) => <Bar x={x} y={y} w={14} h={6} c={i % 2 ? "#4f7f35" : "#c9241a"} turn={i * 61} />)}</Rice>,
  "Egg Fried Rice": () => <Rice c="#ecd9a4" grain="#fbf1d0" under="#b39a58">{lumps(spread(7, 74, MID, 1), "#f2bd3a", "#c98f1c", 13, 9)}{dots(8, 80, 4, "#4f7f35", MID, 4)}</Rice>,
  "Veg Hakka Noodles": () => <><circle cx="162" cy="168" r="96" fill="#96601a" /><circle cx="160" cy="162" r="96" fill="#cf9433" /><g fill="none" stroke="#edc06a" strokeWidth="6" strokeLinecap="round">{[24, 40, 56, 72, 86].map((r, i) => <circle key={r} cx={160 + (i % 2) * 6} cy={162 - (i % 3) * 4} r={r} strokeDasharray={`${r * 2.2} ${r * 0.5}`} transform={`rotate(${i * 73} 160 162)`} />)}</g>{each(spread(9, 78, MID, 2), (x, y, i) => <Bar x={x} y={y} w={24} h={6} c={["#4f7f35", "#e07b28", "#c9241a"][i % 3]} turn={i * 47} />)}</>,
  // Biryani
  "Veg Dum Biryani": () => <><Biryani>{each(spread(10, 78, MID, 1), (x, y, i) => i % 2 ? <Bar x={x} y={y} w={16} h={9} c="#e07b28" turn={i * 40} /> : <Dot at={[x, y]} r={6} c="#5f9a3a" />)}</Biryani></>,
  "Paneer Biryani": () => <Biryani>{cubes([[124, 134], [182, 126], [198, 186], [140, 196], [160, 158]], "#f7d9a0", "#c98f3c")}</Biryani>,
  "Egg Biryani": () => <Biryani><Egg at={[126, 142]} turn={-20} /><Egg at={[194, 138]} turn={30} /><Egg at={[160, 206]} /></Biryani>,
  "Hyderabadi Chicken Biryani": () => <Biryani>{lumps([[126, 138], [190, 134], [154, 196], [202, 196]], "#b9662a", "#6b2f0c", 28, 21)}</Biryani>,
  "Mutton Biryani": () => <Biryani>{lumps([[122, 144], [182, 124], [204, 182], [146, 200]], "#7a3a1c", "#451b09", 27, 21)}</Biryani>,
  // Street food
  "Pav Bhaji": () => <><circle cx="118" cy="132" r="60" fill="#a9b1b2" /><path d="M62 134c-4-36 30-62 62-56s56 26 52 60-30 52-62 50-48-20-52-54z" fill="#b2431a" /><path d="M76 134c0-26 22-44 48-42s40 20 38 44-24 38-46 38-40-16-40-40z" fill="#c9571f" /><Bar x={117} y={129} w={26} h={22} c="#f6d877" turn={-12} rx={4} />{dots(7, 46, 3.4, "#4f7f35", [118, 134], 1)}<Bun at={[214, 130]} turn={8} /><Bun at={[196, 212]} turn={-10} /><Ring at={[112, 232]} /><Ring at={[126, 238]} r={11} /><Lemon at={[78, 212]} turn={-20} /></>,
  "Vada Pav": () => <>{each([[122, 140], [200, 198]], (x, y, i) => <Bun at={[x, y]} turn={i ? -14 : 10} s={1.15}><rect x="-41" y="4" width="82" height="16" rx="8" fill="#e0b040" /><rect x="-36" y="0" width="72" height="8" rx="4" fill="#4f7f35" /></Bun>)}<Cup at={[214, 104]} r={28} c="#5f8a35" />{each([[92, 226], [122, 240]], (x, y) => <Bar x={x} y={y} w={40} h={9} c="#4f7f35" turn={-24} rx={5} />)}</>,
  Dabeli: () => <>{each([[122, 136], [198, 200]], (x, y, i) => <Bun at={[x, y]} turn={i ? -10 : 12} s={1.15}><rect x="-41" y="2" width="82" height="18" rx="8" fill="#a5391c" />{dots(7, 30, 3, "#c21f3a", [0, 10])}</Bun>)}{dots(14, 34, 3, "#e7b43c", [106, 222])}{dots(9, 26, 4, "#c21f3a", [222, 112])}</>,
  "Pani Puri": () => <>{each([[104, 116], [160, 92], [98, 180], [152, 156], [130, 232], [190, 224]], (x, y) => <><circle cx={x + 2} cy={y + 5} r="28" fill="#8f571a" /><circle cx={x} cy={y} r="28" fill="#dba14a" /><circle cx={x + 3} cy={y + 2} r="13" fill="#7a4a1a" />{dots(4, 9, 3, "#e8d6a4", [x + 3, y + 2])}</>)}<Cup at={[224, 150]} r={42} c="#7d9a35">{leaves([[214, 142], [234, 158], [228, 134]], "#4f7f35", 0.8)}</Cup></>,
  "Bhel Puri": () => <Rice c="#e3b566" grain="#f7e3b0" under="#a3742a">{dots(10, 80, 5, "#d43a26", MID, 1)}{leaves(spread(7, 76, MID, 3), "#4f7f35", 0.9)}{each(spread(5, 60, MID, 5), (x, y) => <Ring at={[x, y]} r={8} />)}</Rice>,
  "Chicken Kathi Roll": () => <>{each([[132, 134], [186, 194]], (x, y) => <g transform={`rotate(-34 ${x} ${y})`}><rect x={x - 88} y={y - 20} width="176" height="54" rx="27" fill="#96601a" /><rect x={x - 88} y={y - 27} width="176" height="54" rx="27" fill="#e2b066" />{dots(8, 24, 4, "#b5752a", [x - 40, y])}<ellipse cx={x + 74} cy={y} rx="14" ry="25" fill="#a5532a" /><path d={`M${x + 70} ${y - 16}l6 30`} stroke="#4f7f35" strokeWidth="6" strokeLinecap="round" /></g>)}<Ring at={[96, 226]} /><Lemon at={[226, 108]} turn={30} /></>,
  // Healthy
  "Grilled Chicken Bowl": () => <Bowl rim="#c9d2a8" c="#e9ecd0">{greens(16, 74)}{each([[124, 156], [150, 150], [176, 146], [202, 144]], (x, y) => <><Bar x={x} y={y + 4} w={20} h={66} c="#8f571a" turn={14} rx={10} /><Bar x={x} y={y} w={20} h={66} c="#d99a4a" turn={14} rx={10} />{[-16, 2, 20].map((d) => <Bar key={d} x={x - d / 4} y={y + d} w={18} h={4} c="#6b3a10" turn={14} rx={2} />)}</>)}{dots(5, 60, 9, "#d43a26", [160, 206])}</Bowl>,
  "Millet Khichdi": () => curry("#dfae3a", "#b07f1c", <>{each(spread(40, 72, MID), (x, y) => <Dot at={[x, y]} r={3} c="#f1cf74" />)}{leaves([[138, 142], [186, 172]])}{dots(7, 64, 5, "#5f9a3a", MID, 2)}</>),
  "Paneer Tikka Salad": () => <Bowl rim="#b9c795" c="#dfe6c4">{greens(18, 74)}{cubes([[126, 138], [178, 126], [198, 176], [148, 188]], "#e58a34", "#a3500f")}<Ring at={[168, 158]} /><Ring at={[128, 176]} r={11} /></Bowl>,
  "Quinoa Salad": () => <Bowl rim="#cdbb8a" c="#ecdfb8">{each(spread(46, 74, MID), (x, y) => <Dot at={[x, y]} r={3} c="#fbf6e2" />)}{leaves(spread(8, 72, MID, 2), "#4f7f35", 1.2)}{dots(6, 66, 9, "#d43a26", MID, 4)}</Bowl>,
  "Sprouts Chaat": () => <Bowl rim="#a8b46a" c="#d3dc9c">{each(spread(26, 72, MID), (x, y, i) => <><Dot at={[x, y]} r={6} c="#7d9a35" /><path d={`M${x} ${y}q8 ${i % 2 ? 10 : -10} 14 0`} fill="none" stroke="#f4f2dc" strokeWidth="3" strokeLinecap="round" /></>)}{dots(6, 62, 6, "#d43a26", MID, 3)}<Lemon at={[200, 212]} turn={-30} /></Bowl>,
  // Desserts
  "Gulab Jamun": () => curry("#c97a22", "#a45a14", <>{each([[128, 134], [194, 142], [156, 204]], (x, y) => <><Lump at={[x, y]} c="#7a3516" under="#4a1a08" w={33} h={33} /><Bar x={x + 6} y={y - 4} w={9} h={4} c="#8fae4e" turn={30} rx={2} /><Bar x={x + 12} y={y + 8} w={8} h={4} c="#8fae4e" turn={-20} rx={2} /></>)}</>),
  Rasmalai: () => curry("#f6e3a6", "#dcc070", <>{each([[128, 134], [194, 142], [156, 204]], (x, y) => <><circle cx={x + 1} cy={y + 5} r="32" fill="#d9bd72" /><circle cx={x} cy={y} r="32" fill="#fffaf0" /><Bar x={x} y={y - 4} w={9} h={4} c="#8fae4e" turn={30} rx={2} /><path d={`M${x - 10} ${y + 8}l12 4`} stroke="#d9731c" strokeWidth="2.500" /></>)}{each(spread(6, 72, MID, 2), (x, y, i) => <Bar x={x} y={y} w={10} h={2} c="#d9731c" turn={i * 50} rx={1} />)}</>),
  "Chocolate Brownie": () => <>{each([[122, 138], [202, 158], [146, 218]], (x, y, i) => <g transform={`rotate(${i * 14 - 12} ${x} ${y})`}><rect x={x - 34} y={y - 24} width="68" height="66" rx="6" fill="#2b1208" /><rect x={x - 34} y={y - 34} width="68" height="66" rx="6" fill="#5a2c16" /><path d={`M${x - 22} ${y - 14}l18 12M${x + 6} ${y - 22}l12 20M${x - 18} ${y + 14}l26 6`} stroke="#7d4526" strokeWidth="4" strokeLinecap="round" /></g>)}{dots(10, 26, 3, "#5a2c16", [220, 222])}</>,
  "Fruit Custard": () => curry("#f5d674", "#d1a83a", <>{each(spread(14, 70, MID), (x, y, i) => i % 3 === 0 ? <><Dot at={[x, y]} r={13} c="#f7efcf" /><Dot at={[x, y]} r={4} c="#d9c48a" /></> : <Dot at={[x, y]} r={i % 3 === 1 ? 9 : 7} c={i % 3 === 1 ? "#b8222f" : "#4b2a5c"} />)}</>),
  "Peanut Chikki": () => <>{each([[118, 130], [196, 134], [132, 212], [208, 214]], (x, y, i) => <g transform={`rotate(${i * 9 - 12} ${x} ${y})`}><rect x={x - 34} y={y - 24} width="68" height="60" rx="6" fill="#6b3a10" /><rect x={x - 34} y={y - 30} width="68" height="60" rx="6" fill="#b5722a" />{lumps(spread(9, 26, [x, y]), "#eccf94", "#8f571a", 7, 5)}</g>)}</>,
  // North Indian
  "Butter Chicken": () => curry("#dd6a26", "#b04a12", <>{lumps([[120, 140], [186, 124], [206, 186], [142, 200]], "#eea25a", "#a3440f", 25, 18)}<Cream /></>),
  "Paneer Butter Masala": () => curry("#e07a2e", "#b5541a", <>{cubes([[116, 142], [190, 120], [212, 172], [136, 206], [184, 212]])}<Cream /></>),
  "Kadai Paneer": () => curry("#a83c18", "#7d290d", <>{cubes([[122, 136], [176, 122], [204, 170], [150, 176], [124, 202]])}{each([[150, 140], [186, 150], [176, 206], [112, 170]], (x, y, i) => <Bar x={x} y={y} w={30} h={11} c={i % 2 ? "#d43a26" : "#4f7f35"} turn={i * 52 - 10} />)}</>),
  "Dal Makhani": () => curry("#5f2a16", "#421a0b", <>{each(spread(24, 72, MID), (x, y, i) => <Lump at={[x, y]} c="#7d3d22" under="#35140a" w={7} h={5} turn={i * 40} />)}<Cream /><Bar x={196} y={196} w={22} h={18} c="#f6d877" turn={14} rx={4} /></>),
  "Rogan Josh": () => curry("#8f2614", "#671708", <>{lumps([[122, 138], [184, 128], [204, 186], [146, 198]], "#6b2c18", "#3a1006", 27, 21)}{leaves([[156, 160], [112, 178], [182, 210]], "#5f8a35", 0.8)}</>),
  "Jeera Rice": () => <Rice c="#f7f1de" grain="#fffdf6" under="#bdb497">{each(spread(16, 78, MID, 1), (x, y, i) => <Bar x={x} y={y} w={8} h={2.500} c="#7a4a1a" turn={i * 61} rx={1} />)}{leaves([[130, 134], [192, 186]])}</Rice>,
  "Aloo Paratha": () => <><circle cx="140" cy="172" r="84" fill="#8f571a" /><circle cx="138" cy="166" r="84" fill="#dba658" /><circle cx="138" cy="166" r="68" fill="#e8bd78" />{lumps(spread(11, 62, [138, 166], 1), "#c07f35", "#a86a26", 10, 7)}<Bar x={134} y={158} w={30} h={26} c="#fbe28c" turn={12} rx={4} /><Raita at={[236, 118]} /><Cup at={[234, 212]} r={26} c="#a5391c" /></>,
  "Chole Bhature": () => <>{each([[108, 128], [120, 220]], (x, y) => <><circle cx={x + 2} cy={y + 6} r="50" fill="#96601a" /><circle cx={x} cy={y} r="50" fill="#e2ad5a" /><ellipse cx={x - 14} cy={y - 16} rx="22" ry="14" fill="#f0c988" />{dots(5, 36, 4, "#c4863a", [x + 6, y + 8])}</>)}<Cup at={[212, 158]} r={50} c="#7d3d1a">{lumps(spread(10, 38, [212, 158]), "#cf9a52", "#4f210b", 9, 8)}</Cup><Ring at={[196, 236]} r={13} /></>,
  // Seafood, and the thali the same kitchens serve
  "Fish Fry": () => <>{each([[140, 126], [172, 200]], (x, y, i) => <g transform={`rotate(${i ? -12 : 14} ${x} ${y})`}><path d={`M${x - 76} ${y + 6}q50-46 112-8l34-20v52l-34-18q-62 34-112-6z`} fill="#6b2f0c" /><path d={`M${x - 76} ${y}q50-46 112-8l34-20v52l-34-18q-62 34-112-6z`} fill="#cd7a2c" />{[-30, -8, 14].map((d) => <path key={d} d={`M${x + d} ${y - 16}l-8 30`} stroke="#8a3f10" strokeWidth="5" strokeLinecap="round" />)}</g>)}<Lemon at={[228, 128]} turn={24} /><Ring at={[92, 222]} />{leaves([[116, 244], [232, 156]])}</>,
  "Prawn Curry": () => curry("#d8702a", "#a94c10", <>{each([[122, 140], [186, 130], [150, 190], [206, 188]], (x, y, i) => <g transform={`rotate(${i * 80} ${x} ${y})`} fill="none" strokeLinecap="round"><path d={`M${x - 18} ${y + 10}a20 20 0 1 1 34 4`} stroke="#b5431c" strokeWidth="16" /><path d={`M${x - 18} ${y + 8}a20 20 0 1 1 34 4`} stroke="#f2a07a" strokeWidth="12" /></g>)}{leaves([[156, 150], [112, 190]])}</>),
  "Crab Masala": () => curry("#a83f16", "#7a290a", <g><g fill="none" stroke="#e0562a" strokeWidth="9" strokeLinecap="round"><path d="M130 176l-34 18M134 190l-24 32M190 176l34 18M186 190l24 32M126 158l-34-10M194 158l34-10" /></g><Lump at={[118, 122]} c="#e8683a" under="#8f2c0c" w={20} h={13} turn={-40} /><Lump at={[202, 122]} c="#e8683a" under="#8f2c0c" w={20} h={13} turn={40} /><Lump at={[160, 168]} c="#e8683a" under="#8f2c0c" w={40} h={30} /><Dot at={[150, 146]} r={4} c="#2e1006" /><Dot at={[170, 146]} r={4} c="#2e1006" /></g>),
  "Veg Thali": () => <><circle cx="122" cy="206" r="44" fill="#bdb497" /><circle cx="120" cy="202" r="44" fill="#fbf7ea" />{each(spread(18, 38, [120, 202]), (x, y, i) => <Bar x={x} y={y} w={9} h={3} c="#e4dcc4" turn={i * 50} rx={1} />)}<circle cx="212" cy="212" r="44" fill="#96601a" /><circle cx="210" cy="208" r="44" fill="#e2b571" />{dots(6, 32, 5, "#b5752a", [210, 208])}<Cup at={[96, 118]} r={32} c="#dfae3a" /><Cup at={[164, 90]} r={32} c="#a83c18">{cubes([[156, 86], [174, 96]], undefined, undefined, 13)}</Cup><Cup at={[230, 124]} r={32} c="#4f7f35">{dots(4, 18, 4, "#f0e2bd", [230, 124])}</Cup></>,
};

function Biryani({ children }: { children: ReactNode }) {
  return (
    <Rice c="#e9b44a" grain="#fbe7b4" under="#a8701a" r={100}>
      {each(spread(8, 80, MID, 4), (x, y, i) => <Bar x={x} y={y} w={14} h={4} c={i % 2 ? "#d9731c" : "#8a4a1a"} turn={i * 57} rx={2} />)}
      {children}
      {leaves([[114, 176], [176, 162], [170, 100]], "#4f7f35")}
    </Rice>
  );
}

const Drawing = ({ dish }: { dish: string }) => (
  <svg className="plate" viewBox="0 0 326 326" aria-hidden="true">
    <circle cx="166" cy="172" r="150" opacity="0.16" /><circle cx="160" cy="160" r="152" fill="#c3cacb" /><circle cx="160" cy="160" r="146" fill="#e6eaea" />
    <circle cx="160" cy="160" r="128" fill="#b7bfc0" /><circle cx="160" cy="160" r="125" fill="#d9dede" />
    {PLATES[dish]?.()}
  </svg>
);

/** A photo of the dish, or its drawing where no free photo is a true match or the photo will not load. `name` may carry a size, as in "Masala Dosa (Special)". */
export function Plate({ name, large }: { name: string; large?: boolean }) {
  const dish = name.replace(/ \(.*$/, "");
  const [broken, setBroken] = useState("");
  if (!(dish in photos) || broken === dish) return <Drawing dish={dish} />;
  const file = dish.toLowerCase().replaceAll(" ", "-");
  // the dish is always named next to it, so a screen reader needs no second mention
  return <img className="plate photo" src={`/food/${file}${large ? "" : "-small"}.webp`} alt="" loading="lazy" decoding="async" onError={() => setBroken(dish)} />;
}

/** The colour behind a plate, by cuisine. */
const FIELD: Record<string, string> = {
  "South Indian": "turmeric", Seafood: "turmeric", "Street Food": "chutney", Healthy: "chutney",
  "North Indian": "beet", Desserts: "beet", Chinese: "tamarind", Biryani: "tamarind",
};
export const fieldOf = (cuisine: string) => FIELD[cuisine] ?? "turmeric";
