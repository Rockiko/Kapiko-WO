// Generic reference values per 100 g edible portion (not a branded food label).
// U.S. Department of Agriculture, Agricultural Research Service, FoodData Central,
// SR Legacy (April 2018), CC0 1.0: https://fdc.nal.usda.gov/download-datasets/
// Row columns: FDC id, English/Thai labels, kcal, protein, carbs, fat, fibre (g), search aliases.
const ROWS = [
  [171477, 'Chicken breast, skinless (roasted)', 'อกไก่ไม่ติดหนัง (อบสุก)', 165, 31.02, 0, 3.57, 0, ['chicken breast', 'chicken', 'cooked chicken breast', 'อกไก่', 'อกไก่สุก', 'อกไก่อบ']],
  [169757, 'Long-grain white rice (cooked)', 'ข้าวขาวเมล็ดยาว (หุงสุก)', 130, 2.69, 28.17, 0.28, 0.4, ['rice', 'white rice', 'cooked white rice', 'ข้าว', 'ข้าวสวย', 'ข้าวขาว', 'ข้าวหุงสุก']],
  [173424, 'Whole egg (hard-boiled)', 'ไข่ไก่ทั้งฟอง (ต้มสุก)', 155, 12.58, 1.12, 10.61, 0, ['egg', 'eggs', 'boiled egg', 'ไข่', 'ไข่ไก่', 'ไข่ต้ม']],
  [168250, 'Pork tenderloin, lean only (roasted)', 'หมูสันในส่วนเนื้อ (อบสุก)', 143, 26.17, 0, 3.51, 0, ['pork', 'pork tenderloin', 'cooked pork', 'หมู', 'เนื้อหมู', 'หมูสันใน', 'สันในหมู', 'หมูสุก']],
  [174031, 'Ground beef, 90% lean (broiled patty)', 'เนื้อวัวบดไม่ติดมัน 90% (ย่างสุก)', 217, 26.11, 0, 11.75, 0, ['beef', 'ground beef', 'cooked beef', 'วัว', 'เนื้อวัว', 'เนื้อบด', 'เนื้อวัวบด', 'เนื้อวัวสุก']],
  [175177, 'Tilapia (cooked, dry heat)', 'ปลานิล (สุกด้วยความร้อนแห้ง)', 128, 26.15, 0, 2.65, 0, ['fish', 'tilapia', 'cooked tilapia', 'ปลา', 'ปลานิล', 'ปลานิลสุก']],
  [175168, 'Farmed Atlantic salmon (cooked, dry heat)', 'แซลมอนแอตแลนติกเลี้ยง (สุกด้วยความร้อนแห้ง)', 206, 22.1, 0, 12.35, 0, ['fish', 'salmon', 'cooked salmon', 'ปลา', 'ปลาแซลมอน', 'แซลมอน', 'แซลมอนสุก']],
  [169704, 'Long-grain brown rice (cooked)', 'ข้าวกล้องเมล็ดยาว (หุงสุก)', 123, 2.74, 25.58, 0.97, 1.6, ['rice', 'brown rice', 'cooked brown rice', 'ข้าว', 'ข้าวกล้อง', 'ข้าวกล้องสุก']],
  [172475, 'Firm tofu, calcium-set (as sold)', 'เต้าหู้แข็งชนิดใช้แคลเซียมซัลเฟต (ก่อนปรุง)', 144, 17.27, 2.78, 8.72, 2.3, ['tofu', 'firm tofu', 'เต้าหู้', 'เต้าหู้แข็ง']],
  [173944, 'Banana (raw, peeled)', 'กล้วย (สด ไม่รวมเปลือก)', 89, 1.09, 22.84, 0.33, 2.6, ['banana', 'กล้วย', 'กล้วยสด']],
  [169967, 'Broccoli (boiled, drained, unsalted)', 'บรอกโคลี (ต้ม สะเด็ดน้ำ ไม่ใส่เกลือ)', 35, 2.38, 7.18, 0.41, 3.3, ['broccoli', 'boiled broccoli', 'บรอกโคลี', 'บร็อคโคลี่', 'บร็อกโคลี']],
  [169705, 'Oats (dry)', 'ข้าวโอ๊ต (แห้ง ก่อนปรุง)', 389, 16.89, 66.27, 6.9, 10.6, ['oats', 'oat', 'ข้าวโอ๊ต', 'โอ๊ต']],
  [168483, 'Sweet potato flesh (baked, unsalted)', 'มันเทศส่วนเนื้อ (อบสุก ไม่ใส่เกลือ)', 90, 2.01, 20.71, 0.15, 3.3, ['sweet potato', 'baked sweet potato', 'มันเทศ', 'มันหวาน', 'มันเทศอบ']],
  [171077, 'Chicken breast, skinless (raw)', 'อกไก่ไม่ติดหนัง (ดิบ)', 120, 22.5, 0, 2.62, 0, ['chicken breast', 'chicken', 'raw chicken breast', 'อกไก่', 'อกไก่ดิบ']],
  [169756, 'Long-grain white rice (dry, uncooked)', 'ข้าวขาวเมล็ดยาว (แห้ง ก่อนหุง)', 365, 7.13, 79.95, 0.66, 1.3, ['rice', 'white rice', 'raw white rice', 'ข้าว', 'ข้าวสาร', 'ข้าวขาว', 'ข้าวดิบ']],
  [171287, 'Whole egg (raw)', 'ไข่ไก่ทั้งฟอง (ดิบ)', 143, 12.56, 0.72, 9.51, 0, ['egg', 'eggs', 'raw egg', 'ไข่', 'ไข่ไก่', 'ไข่ดิบ']],
  [168249, 'Pork tenderloin, lean only (raw)', 'หมูสันในส่วนเนื้อ (ดิบ)', 109, 20.95, 0, 2.17, 0, ['pork', 'pork tenderloin', 'raw pork', 'หมู', 'เนื้อหมู', 'หมูสันใน', 'สันในหมู', 'หมูดิบ']],
  [174030, 'Ground beef, 90% lean (raw)', 'เนื้อวัวบดไม่ติดมัน 90% (ดิบ)', 176, 20, 0, 10, 0, ['beef', 'ground beef', 'raw beef', 'วัว', 'เนื้อวัว', 'เนื้อบด', 'เนื้อวัวบด', 'เนื้อวัวดิบ']],
  [175176, 'Tilapia (raw)', 'ปลานิล (ดิบ)', 96, 20.08, 0, 1.7, 0, ['fish', 'tilapia', 'raw tilapia', 'ปลา', 'ปลานิล', 'ปลานิลดิบ']],
  [175167, 'Farmed Atlantic salmon (raw)', 'แซลมอนแอตแลนติกเลี้ยง (ดิบ)', 208, 20.42, 0, 13.42, 0, ['fish', 'salmon', 'raw salmon', 'ปลา', 'ปลาแซลมอน', 'แซลมอน', 'แซลมอนดิบ']],
  [169703, 'Long-grain brown rice (dry, uncooked)', 'ข้าวกล้องเมล็ดยาว (แห้ง ก่อนหุง)', 367, 7.54, 76.25, 3.2, 3.6, ['rice', 'brown rice', 'raw brown rice', 'ข้าว', 'ข้าวกล้อง', 'ข้าวกล้องดิบ']],
];

export const INGREDIENT_SOURCE = 'USDA FoodData Central (SR Legacy)';
export const INGREDIENTS = Object.freeze(ROWS.map(([fdcId, name, nameTh, kcal, proteinG, carbsG, fatG, fibreG, aliases]) =>
  Object.freeze({
    id: `usda-${fdcId}`, name, nameTh, kcal, proteinG, carbsG, fatG, fibreG,
    servingG: 100, basis: '100g', shellfish: false,
    source: INGREDIENT_SOURCE, sourceUrl: `https://fdc.nal.usda.gov/food-details/${fdcId}/nutrients`,
    aliases: Object.freeze(aliases),
  })));

const normalize = (value) => String(value ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const INDEX = INGREDIENTS.map((food) => ({
  food,
  names: [food.name, food.nameTh, ...food.aliases].map(normalize),
}));

export function searchIngredients(query, limit = 12) {
  const term = normalize(query);
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 12;
  if (!term) return INGREDIENTS.slice(0, max);
  const tokens = term.split(' ');
  const matches = [];
  for (const { food, names } of INDEX) {
    let score = 0;
    if (names.includes(term)) score = 3;
    else if (names.some((name) => name.startsWith(term))) score = 2;
    else if (tokens.every((token) => names.some((name) => name.includes(token)))) score = 1;
    if (score) matches.push({ food, score });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, max).map(({ food }) => food);
}
