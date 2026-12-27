// Lets the safety rules read Hindi. Speech comes back in Devanagari, so an allergy spoken in Hindi would otherwise be missed.

/** Devanagari words that matter to allergies, limits and approval, as the spellings lib/guard.ts already knows. */
const LATIN: Record<string, string> = {
  दूध: "doodh", मिल्क: "milk", दही: "dahi", घी: "ghee", मक्खन: "butter", बटर: "butter", चीज: "cheese", डेयरी: "dairy", डेरी: "dairy", लैक्टोज: "lactose",
  अंडा: "anda", अंडे: "ande", अंडों: "ande", अण्डा: "anda", अण्डे: "ande", एग: "egg", एग्स: "eggs",
  ग्लूटेन: "gluten", ग्लूटन: "gluten", गेहूं: "wheat", मैदा: "maida", मैदे: "maida", आटा: "atta", आटे: "atta",
  मूंगफली: "peanut", मुंगफली: "peanut", मूंगफलियों: "peanut", पीनट: "peanut", पीनट्स: "peanuts", नट: "nut", नट्स: "nuts",
  सीफूड: "seafood", झींगा: "jhinga", झींगे: "jhinga", प्रॉन: "prawn", प्रॉन्स: "prawns", श्रिंप: "shrimp", केकडा: "crab", केकडे: "crab",
  सोया: "soya", सोय: "soy", टोफू: "tofu", काजू: "kaju", बादाम: "badam", अखरोट: "akhrot", पिस्ता: "pista", मेवा: "tree nuts", मेवे: "tree nuts",
  पनीर: "paneer", मलाई: "malai", क्रीम: "cream", लस्सी: "lassi", ब्रेड: "bread", रोटी: "roti", नान: "naan", सूजी: "sooji", वीगन: "vegan",
  मैं: "main", हम: "hum", हूं: "hoon", हैं: "hain", शुद्ध: "shudh", शाकाहारी: "shakahari", वेज: "veg", वेजिटेरियन: "vegetarian", जैन: "jain", नॉन: "non", खाता: "khata", खाती: "khati", खाते: "khate", ज्यादा: "zyada", नीचे: "neeche", दिक्कत: "dikkat",
  एलर्जी: "allergy", अलर्जी: "allergy", ऐलर्जी: "allergy", एलर्जिक: "allergic", एलर्जीक: "allergic",
  क्या: "kya", जिसमें: "jisme", ना: "na", हो: "ho", अलावा: "alawa", नहीं: "nahi", नही: "nahi", मत: "mat", बिना: "bina", बगैर: "bagair", नो: "no", फ्री: "free", लेकिन: "but",
  के: "ke", अंदर: "andar", अन्दर: "andar", से: "se", कम: "kam", तक: "tak", अंडर: "under", बजट: "budget",
  रुपये: "rupaye", रुपए: "rupaye", रुपया: "rupaye", रूपये: "rupaye", रुपयों: "rupaye", मिनट: "minute", मिनटों: "minutes", घंटा: "ghanta", घंटे: "ghante",
  हां: "haan", जी: "ji", ठीक: "theek", है: "hai", कर: "kar", दो: "do", भेज: "bhej", भेजो: "bhejo", चाहिए: "chahiye", चाहिये: "chahiye", कुछ: "kuch", वाला: "wala", वाली: "wali", वाले: "wale", दे: "de", डाल: "daal", खाना: "khana", खिलाओ: "khilao", मंगाओ: "mangao", मुझे: "mujhe", फिर: "phir", भी: "bhi", एक: "ek", करी: "curry", राइस: "rice", लेमन: "lemon", फ्राइड: "fried", बिरयानी: "biryani", चिकन: "chicken", मसाला: "masala", वडा: "vada", पाव: "pav", भाजी: "bhaji", भेल: "bhel", पानी: "pani", पूरी: "puri", पुरी: "puri", दाबेली: "dabeli", चिक्की: "chikki", गुलाब: "gulab", जामुन: "jamun", रसमलाई: "rasmalai", मखनी: "makhani", दाल: "dal", आलू: "aloo", पराठा: "paratha", छोले: "chole", भटूरे: "bhature", मंचूरियन: "manchurian", ऑर्डर: "order", ओके: "ok", यस: "yes",
};

/** One spelling per word: drops the nukta dot and turns chandrabindu into anusvara, which people mix freely. */
const plain = (text: string) => text.normalize("NFD").replace(/\u093C/g, "").replace(/\u0901/g, "\u0902").replace(/[\u200C\u200D]/g, "").normalize("NFC");
const words = new Map(Object.entries(LATIN).map(([hindi, latin]) => [plain(hindi), latin]));

export const latin = (text: string) => plain(text)
  .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
  .replace(/[।॥]/g, ".")
  .replace(/[\u0900-\u0963\u0970-\u097F]+/g, (word) => words.get(word) ?? word);

const VALUES: Record<string, number> = {
  "ek एक one": 1, "do दो two": 2, "teen तीन three": 3, "char chaar चार four": 4, "paanch panch पांच पाँच five": 5, "chhe chhah छह छः छे six": 6, "saat सात seven": 7,
  "aath आठ eight": 8, "nau नौ nine": 9, "das दस ten": 10, "pandrah पंद्रह पन्द्रह fifteen": 15, "bees बीस twenty": 20, "pachees pachis पच्चीस": 25,
  "tees तीस thirty": 30, "paintees पैंतीस": 35, "chalis chalees चालीस forty": 40, "paintalis पैंतालीस": 45, "pachas pachaas पचास fifty": 50, "saath साठ sixty": 60,
  "sattar सत्तर seventy": 70, "pachattar पचहत्तर": 75, "assi अस्सी eighty": 80, "nabbe नब्बे ninety": 90,
  "dedh डेढ़": 1.5, "dhai ढाई": 2.5, "sadhe saadhe साढ़े": 0.5, "sau सौ hundred": 100, "hazar hazaar हजार हज़ार thousand": 1000,
};
const values = new Map(Object.entries(VALUES).flatMap(([names, n]) => names.split(" ").map((name) => [plain(name), n] as const)));

/** "तीन सौ", "dhai sau" and "three hundred" become digits, so one set of patterns reads every way of saying a number. */
export function numbers(text: string): string {
  const out: string[] = [];
  let total = 0, part = 0, open = false;
  const close = () => { if (open) out.push(String(total + part)); total = part = 0; open = false; };
  for (const token of plain(text).split(/\s+/)) {
    const word = token.replace(/[.,;!?।]+$/, "");
    const n = values.get(word.toLowerCase());
    if (n === undefined) { close(); out.push(token); continue; }
    if (n >= 100) {
      if (n === 1000) { total = (total + part || 1) * n; } else total += (part || 1) * n;
      part = 0;
    } else {
      // "teen sau pachas" and "thirty five" add up; "do tees" are two separate numbers
      const adds = part === 0 || part === 0.5 || (part >= 20 && part % 10 === 0 && n < 10);
      if (!adds) close();
      part += n;
    }
    open = true;
    if (word !== token) { close(); out[out.length - 1] += token.slice(word.length); }
  }
  close();
  return out.join(" ");
}
