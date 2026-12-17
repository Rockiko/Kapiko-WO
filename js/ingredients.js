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
  [174924, 'White sandwich bread', 'ขนมปังขาว', 266, 8.85, 49.42, 3.33, 2.7, ['bread', 'white bread', 'sandwich bread', 'ขนมปัง', 'ขนมปังขาว', 'ขนมปังแผ่น']],
  [172688, 'Whole-wheat bread', 'ขนมปังโฮลวีต', 252, 12.45, 42.71, 3.5, 6, ['bread', 'whole wheat bread', 'wholewheat', 'ขนมปัง', 'ขนมปังโฮลวีต', 'ขนมปังโฮลวีท', 'ขนมปังโฮลวี๊ต', 'โฮลวีต', 'โฮลวีท']],
  [171265, 'Whole milk, 3.25% fat (vitamin D added)', 'นมวัวเต็มมันเนย 3.25% (เสริมวิตามินดี)', 61, 3.15, 4.8, 3.25, 0, ['milk', 'cow milk', 'whole milk', 'นม', 'นมจืด', 'นมวัว', 'นมสด', 'นมสดรสจืด', 'นมเต็มมันเนย']],
  [171284, 'Plain yogurt (whole milk)', 'โยเกิร์ตรสธรรมชาติ (นมเต็มมันเนย)', 61, 3.47, 4.66, 3.25, 0, ['yogurt', 'yoghurt', 'plain yogurt', 'โยเกิร์ต', 'โยเกิต', 'โยเกิร์ตรสธรรมชาติ', 'โยเกิร์ตรสจืด']],
  [170894, 'Plain Greek yogurt (nonfat)', 'กรีกโยเกิร์ตรสธรรมชาติ (ไร้ไขมัน)', 59, 10.19, 3.6, 0.39, 0, ['yogurt', 'yoghurt', 'greek yogurt', 'nonfat yogurt', 'โยเกิร์ต', 'กรีกโยเกิร์ต', 'โยเกิร์ตไม่มีไขมัน', 'โยเกิร์ตไขมัน 0%']],
  [171688, 'Apple (raw, with skin)', 'แอปเปิล (สด พร้อมเปลือก)', 52, 0.26, 13.81, 0.17, 2.4, ['apple', 'fruit', 'แอปเปิล', 'แอปเปิ้ล', 'แอ๊ปเปิ้ล', 'ผลไม้']],
  [169097, 'Orange (raw)', 'ส้ม (สด ไม่รวมเปลือก)', 47, 0.94, 11.75, 0.12, 2.4, ['orange', 'fruit', 'ส้ม', 'ส้มสด', 'ผลไม้']],
  [169910, 'Mango (raw, generic)', 'มะม่วง (สด ค่าอ้างอิงทั่วไป)', 60, 0.82, 14.98, 0.38, 1.6, ['mango', 'fruit', 'มะม่วง', 'มะม่วงสด', 'ผลไม้']],
  [169926, 'Papaya (raw, generic)', 'มะละกอ (สด ค่าอ้างอิงทั่วไป)', 43, 0.47, 10.82, 0.26, 1.7, ['papaya', 'fruit', 'มะละกอ', 'มะละกอสด', 'ผลไม้']],
  [171705, 'Avocado (raw)', 'อะโวคาโด (สด)', 160, 2, 8.53, 14.66, 6.7, ['avocado', 'fruit', 'อะโวคาโด', 'อโวคาโด', 'ผลไม้']],
  [168409, 'Cucumber (raw, with peel)', 'แตงกวา (สด พร้อมเปลือก)', 15, 0.65, 3.63, 0.11, 0.5, ['cucumber', 'vegetable', 'แตงกวา', 'ผัก']],
  [170393, 'Carrot (raw)', 'แครอต (สด)', 41, 0.93, 9.58, 0.24, 2.8, ['carrot', 'carrots', 'vegetable', 'แครอต', 'แครอท', 'แครอ็ต', 'ผัก']],
  [170457, 'Red tomato (raw, ripe)', 'มะเขือเทศแดง (สด ผลสุก)', 18, 0.88, 3.89, 0.2, 1.2, ['tomato', 'vegetable', 'มะเขือเทศ', 'ผัก']],
  [169975, 'Cabbage (raw)', 'กะหล่ำปลี (สด)', 25, 1.28, 5.8, 0.1, 2.5, ['cabbage', 'vegetable', 'กะหล่ำปลี', 'กะหล่ำ', 'กระหล่ำปลี', 'ผัก']],
  [169248, 'Iceberg lettuce (raw)', 'ผักกาดแก้ว (สด)', 14, 0.9, 2.97, 0.14, 1.2, ['lettuce', 'iceberg', 'vegetable', 'ผักกาดแก้ว', 'ผักสลัด', 'ผัก']],
  [169999, 'Sweet corn (boiled, drained, unsalted)', 'ข้าวโพดหวาน (ต้ม สะเด็ดน้ำ ไม่ใส่เกลือ)', 96, 3.41, 20.98, 1.5, 2.4, ['corn', 'sweetcorn', 'ข้าวโพด', 'ข้าวโพดหวาน', 'ข้าวโพดต้ม']],
  [170440, 'Potato (boiled, peeled, unsalted)', 'มันฝรั่ง (ต้ม ไม่รวมเปลือก ไม่ใส่เกลือ)', 86, 1.71, 20.01, 0.1, 1.8, ['potato', 'boiled potato', 'มันฝรั่ง', 'มันฝรั่งต้ม']],
  [173709, 'Light tuna (canned in water, drained)', 'ทูน่ากระป๋องในน้ำ (สะเด็ดน้ำ)', 86, 19.44, 0, 0.96, 0, ['tuna', 'canned tuna', 'fish', 'ปลาทูน่า', 'ทูน่า', 'ทูน่ากระป๋อง', 'ปลา']],
  [172388, 'Chicken thigh, meat only (roasted)', 'สะโพกไก่ส่วนเนื้อ (อบสุก)', 179, 24.76, 0, 8.15, 0, ['chicken', 'chicken thigh', 'cooked chicken thigh', 'ไก่', 'สะโพกไก่', 'ไก่อบ']],
  [173757, 'Chickpeas (boiled, unsalted)', 'ถั่วลูกไก่ (ต้ม ไม่ใส่เกลือ)', 164, 8.86, 27.42, 2.59, 7.6, ['chickpea', 'chickpeas', 'garbanzo', 'ถั่วลูกไก่', 'ถั่วชิกพี']],
  [170567, 'Almonds (plain)', 'อัลมอนด์ (รสธรรมชาติ)', 579, 21.15, 21.55, 49.93, 12.5, ['almond', 'almonds', 'nuts', 'อัลมอนด์', 'อัลม่อน', 'ถั่ว']],
  [172470, 'Smooth peanut butter (unsalted)', 'เนยถั่วลิสงเนื้อเนียน (ไม่ใส่เกลือ)', 598, 22.21, 22.31, 51.36, 5, ['peanut butter', 'เนยถั่ว', 'เนยถั่วลิสง']],
  [173430, 'Unsalted butter', 'เนยจืด', 717, 0.85, 0.06, 81.11, 0, ['butter', 'unsalted butter', 'เนย', 'เนยจืด']],
  [171413, 'Olive oil', 'น้ำมันมะกอก', 884, 0, 0, 100, 0, ['oil', 'olive oil', 'น้ำมัน', 'น้ำมันมะกอก']],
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
