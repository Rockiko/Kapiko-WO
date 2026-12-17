import { dayTypeFor } from '../js/nutrition.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSavedBarcode, resolveBarcode } from '../js/barcode.js';
import { searchIngredients } from '../js/ingredients.js';
import { productFromOff, scaledAmount } from '../js/nutrition.js';

test('saved GTIN takes priority offline without sending a request', async () => {
  const food = { id: 'food-local', barcode: '012345678905', name: 'Label entry' };
  assert.equal(findSavedBarcode([food], '0012345678905'), food);
  const hit = await resolveBarcode('0 012345678905', {
    foods: [food], online: false, fetchImpl: () => assert.fail('must not fetch'),
  });
  assert.equal(hit.status, 'saved');
  assert.equal(hit.product, food);
  assert.equal((await resolveBarcode('012345678905', { online: false })).status, 'offline');
  assert.equal((await resolveBarcode('nope')).status, 'invalid');
});

test('a failed remote lookup distinguishes missing product and service failure', async () => {
  assert.equal((await resolveBarcode('8850123456789', { fetchImpl: async () => ({ ok: false, status: 404 }) })).status, 'missing');
  await assert.rejects(resolveBarcode('8850123456789', { fetchImpl: async () => ({ ok: false, status: 503 }) }), /lookup failed/);
});

test('product values never mix units or turn missing fibre into zero', () => {
  const product = productFromOff({ product: { product_name_th: 'นม', nutriments: {
    'energy-kcal_serving': 120, proteins_serving: 12, carbohydrates_serving: 0,
    'energy-kcal_100g': 60, proteins_100g: 6, fat_100g: 12, fiber_100g: 2,
  } } });
  assert.equal(product.name, 'นม');
  assert.equal(product.basis, 'serving');
  assert.equal(product.kcal, 120);
  assert.equal(product.carbsG, 0);
  assert.equal(product.fatG, null);
  assert.equal(product.fibreG, null);
});

test('starter foods are searchable in Thai and retain raw and cooked references', () => {
  const chicken = searchIngredients('อกไก่');
  assert.ok(chicken.some((item) => /roasted/.test(item.name)));
  assert.ok(chicken.some((item) => /raw/.test(item.name)));
  const rice = searchIngredients('ข้าวสวย')[0];
  assert.equal(scaledAmount(rice.kcal, 1.5), 195);
  assert.match(rice.sourceUrl, /^https:\/\/fdc\.nal\.usda\.gov\//);
});


test('nutrition days follow a restarted cycle unless a day was already saved', () => {
  const plan = { sessions: [{ weekday: 1 }, { weekday: 2 }, { weekday: 4 }, { weekday: 5 }] };
  const friday = '2026-12-25';
  assert.equal(dayTypeFor('2026-12-26', plan, [], friday), 'training');
  assert.equal(dayTypeFor('2026-12-29', plan, [], friday), 'training');
  assert.equal(dayTypeFor('2026-12-28', plan, [], '2026-12-27'), 'training');
  assert.equal(dayTypeFor('2026-12-28', plan, [], friday), 'training');
  assert.equal(dayTypeFor('2026-12-31', plan, [], friday), 'rest');
  assert.equal(dayTypeFor('2026-12-26', plan, [{ date: '2026-12-26', dayType: 'rest' }], friday), 'rest');
});
