// Importing a shared Google Maps list: guess each place's type and spot places already on the map.
import { DIR } from './data.js?v=202612142104';
import { km, norm } from './util.js?v=202612142104';

export const CAT_GUESS = [
  ['stay', /hotel|hostel|resort|guest ?house|homestay|villa|residence|\binn\b|airbnb|condo|lodge|^home\b/i],
  ['night', /\bbar\b|bar\.|\bpub\b|club|jazz|cocktail|beer|brew|speakeasy/i],
  ['cafe', /กาแฟ|คาเฟ่|caf[eé]|coffee|roast|espresso|bakery|cake|dessert|\btea\b|brunch|matcha/i],
  ['shop', /ตลาด|market|bazaar|\bmall\b|\bshop|store|plaza|walking street/i],
  ['airport', /airport|สนามบิน|\bterminal\b/i],   // after stay and shop: 'Airport Hotel' is a stay, 'Airport Plaza' a mall
  ['nature', /national park|\bpark\b|\bdoi\b|waterfall|\bfalls?\b|lake|reservoir|garden|mountain|cave|hot spring|canyon|view ?point/i],
  ['see', /(?:^|\s)วัด|\bwat\b|temple|museum|gallery|monument|palace|chedi|\bgate\b|art village/i],
  ['eat', /restaurant|food|khao|kaphrao|noodle|kitchen|grill|bbq|eatery|diner|som ?tam|\bpad\b|crab|seafood|pork|chicken|curry|soup|ก๋วยเตี๋ยว|ร้านอาหาร|ข้าว|อาหาร|ครัว|ส้มตำ/i],
];
export function guessCat(name, note) {
  const d = DIR.find(x => norm(x.name) === norm(name) || (x.alias && norm(x.alias).split(' ').length > 1 && norm(name).includes(norm(x.alias))));
  if (d) return d.cat;
  const hay = `${name} ${note || ''}`;
  for (const [c, re] of CAT_GUESS) if (re.test(hay)) return c;
  return 'other';
}
export const listPinId = r => r.gid ? 'g' + r.gid.replace(/[^0-9-]+/g, '_').slice(0, 60) : null;
export function existingFor(places, r) {
  const id = listPinId(r);
  return places.find(p => (id && p.id === id) || (norm(p.name) === norm(r.name) && km(p, r) < 0.3) || km(p, r) < 0.025) || null;
}
