import assert from "node:assert/strict";
import test from "node:test";
import { isYes, statedAllergens, statedCap, statedEta } from "../lib/guard.ts";

test("allergies in Devanagari and Hinglish are caught", () => {
  const cases: [string, string[]][] = [
    ["मुझे मूंगफली से एलर्जी है, कुछ मीठा दिखाओ।", ["peanut"]], ["मुझे मूँगफली से ऐलर्जी है", ["peanut"]],
    ["मुझे दूध से एलर्जी है", ["dairy"]], ["अंडा नहीं चाहिए", ["egg"]], ["बिना काजू के मिठाई", ["tree_nut"]], ["झींगे से एलर्जी", ["shellfish"]],
    ["ग्लूटन और सोया से एलर्जी है", ["gluten", "soy"]], ["moongphali se allergy hai", ["peanut"]], ["bina ande wala", ["egg"]],
    ["दो अंडा बिरयानी चाहिए", []], ["दूध वाली मिठाई चाहिए", []],
  ];
  for (const [text, allergens] of cases) assert.deepEqual(statedAllergens(text), allergens, text);
});

test("limits spoken as words are read in every script", () => {
  const caps: [string, number | null][] = [
    ["मुझे दो सौ पचास के अंदर कुछ स्पाइसी वेजिटेरियन खाना है।", 250], ["तीन सौ रुपये के अंदर", 300], ["३०० रुपए से कम", 300], ["ढाई सौ के अंदर", 250],
    ["dhai sau ke andar", 250], ["साढ़े तीन सौ तक", 350], ["under three hundred rupees", 300], ["एक हजार के अंदर", 1000], ["बजट डेढ़ सौ है", 150],
    ["do hazar paanch sau tak", 2500], ["under Rs. 1,500", 1500], ["under three hundred.", 300], ["teen, chaar sau tak", 400], ["तीस मिनट के अंदर", null], ["दो वड़ा पाव और एक पाव भाजी", null], ["order kar do", null],
  ];
  for (const [text, cap] of caps) assert.equal(statedCap(text), cap, text);
  assert.equal(statedEta("तीस मिनट में चाहिए"), 30);
  assert.equal(statedEta("kar do tees minute me"), 30);
  assert.equal(statedEta("आधे घंटे में"), 30);
});

test("yes in Hindi is a yes, anything more is not", () => {
  for (const text of ["हाँ", "हां जी", "ठीक है", "ऑर्डर कर दो", "हाँ।"]) assert.ok(isYes(text), text);
  for (const text of ["हाँ मत करो", "ऑर्डर मत कर दो", "हाँ लेकिन दो", "नहीं"]) assert.ok(!isYes(text), text);
});
