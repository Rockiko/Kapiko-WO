import { readFile } from 'node:fs/promises';
import { parseBackup } from '../../js/backup.js';
import { expect, test } from '@playwright/test';

const CODE = '5901234123457';
const OFF = 'https://world.openfoodfacts.org/api/v2/product/**';
async function mockProduct(page) {
  await page.route(OFF, (route) => route.fulfill({ json: { product: { product_name_th: 'อกไก่แพ็ก', nutriments: {
    'energy-kcal_100g': 120, proteins_100g: 22, carbohydrates_100g: 0, fat_100g: 2,
  } } } }));
}

test('bundled camera decoder reads EAN-13 without native BarcodeDetector', async ({ page }) => {
  await page.addInitScript((code) => {
    Object.defineProperty(window, 'BarcodeDetector', { configurable: true, value: undefined });
    const l = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
    const g = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
    const parity = 'LGGLLG'; // leading digit 5
    const right = (n) => l[n].replace(/[01]/g, (x) => x === '0' ? '1' : '0');
    const bars = '101' + Array.from(code.slice(1, 7), (n, i) => (parity[i] === 'L' ? l : g)[n]).join('')
      + '01010' + Array.from(code.slice(7), right).join('') + '101';
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 680;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(12);
      window.testScanStream = stream;
      const draw = () => {
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 680, 240);
        ctx.fillStyle = '#000';
        Array.from(bars).forEach((bar, i) => { if (bar === '1') ctx.fillRect(55 + i * 6, 20, 6, 200); });
      };
      draw();
      const timer = setInterval(() => {
        if (stream.getTracks().every((track) => track.readyState === 'ended')) clearInterval(timer);
        else draw();
      }, 90);
      return stream;
    } });
  }, CODE);
  await mockProduct(page);
  await page.goto('/#/food/barcode');
  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.locator('[data-edit="barcode-name"]')).toHaveValue('อกไก่แพ็ก', { timeout: 15000 });
  await expect(page.getByRole('status')).toContainText('per 100 g');
  await expect.poll(() => page.evaluate(() => window.testScanStream.getVideoTracks()[0].readyState)).toBe('ended');
  await page.locator('[data-barcode-grams]').fill('150');
  await page.getByRole('button', { name: 'Log this meal' }).click();
  await expect(page.getByTestId('food-log')).toContainText('180 kcal');
  await expect(page.getByTestId('food-log')).toContainText('150 g');
});

test('saved barcodes work offline and do not create duplicates', async ({ page, context }) => {
  await mockProduct(page);
  await page.goto('/#/food/barcode');
  await page.getByText('Enter barcode manually').click();
  await page.locator('[data-edit="barcode-code"]').fill(CODE);
  await page.getByRole('button', { name: 'Find product' }).click();
  await expect(page.getByRole('status')).toContainText('Open Food Facts');
  await page.getByRole('button', { name: 'Save to My foods' }).click();
  await expect(page.locator('[data-food-name="อกไก่แพ็ก"]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/#/food/barcode');
  await page.getByText('Enter barcode manually').click();
  await page.locator('[data-edit="barcode-code"]').fill(CODE);
  await page.getByRole('button', { name: 'Find product' }).click();
  await expect(page.getByRole('status')).toContainText('My foods');
  await page.locator('[data-edit="barcode-name"]').fill('Corrected label');
  await page.getByRole('button', { name: 'Save to My foods' }).click();
  await expect(page.locator('[data-food-name="Corrected label"]')).toHaveCount(1);
  await expect(page.locator('[data-food-name="อกไก่แพ็ก"]')).toHaveCount(0);
});

test('320px layout, Thai ingredient search and offline gram logging', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#/food');
  await expect(page.getByRole('link', { name: 'Search food' })).toBeVisible();
  expect(await page.locator('.food-actions > a').evaluateAll((links) => links.every((link) =>
    link.scrollWidth <= link.clientWidth && link.scrollHeight <= link.clientHeight
    && link.getBoundingClientRect().height >= 48))).toBe(true);
  await page.getByRole('link', { name: 'Scan barcode' }).click();
  expect(await page.getByRole('button', { name: 'Scan with camera' }).evaluate((button) =>
    button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight)).toBe(true);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Search food' }).click();
  const input = page.getByRole('searchbox');
  await input.fill('ข้าวสวย');
  await expect(input).toBeFocused();
  await expect(page.locator('.ingredient-card')).toHaveCount(1);
  const amount = page.getByRole('spinbutton', { name: 'Portion (g)' });
  await amount.click();
  await expect(amount).toBeFocused();
  await amount.fill('150');
  await expect(amount).toHaveValue('150');
  await page.getByRole('button', { name: 'Log ingredient' }).click();
  await expect(page.getByTestId('food-log')).toContainText('195 kcal');
  await expect(page.locator('.food-nutrients')).toContainText('Fibre');
});

test('Thai bread search and saved food share one offline search screen', async ({ page, context }) => {
  await page.goto('/#/food/ingredients');
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.evaluate(async () => (await import('/js/db.js')).putFood({
    id: 'bread-saved', name: 'ขนมปังร้านโปรด', kcal: 150, proteinG: 6,
  }));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('searchbox').fill('ขนมปัง');
  await expect(page.getByText('ขนมปังร้านโปรด', { exact: true })).toBeVisible();
  await expect(page.getByText('White sandwich bread', { exact: true })).toBeVisible();
  await expect(page.getByText('Whole-wheat bread', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '1×', exact: true }).click();
  await expect(page.getByTestId('food-log')).toContainText('ขนมปังร้านโปรด');
});

test('removing a saved food survives reload and backup without deleting logged meals', async ({ page }) => {
  await page.goto('/#/food/foods');
  await page.getByRole('link', { name: 'Add food' }).click();
  await page.getByLabel('Name').fill('Saved rice');
  await page.getByLabel('Calories (kcal)').fill('160');
  await page.getByLabel('Protein (g)').fill('3');
  await page.getByRole('button', { name: 'Save food' }).click();
  const card = page.locator('[data-food-name="Saved rice"]');
  await card.getByRole('button', { name: '1×', exact: true }).click();

  await page.getByRole('link', { name: 'My foods' }).click();
  await card.getByRole('button', { name: 'Remove', exact: true }).click();
  const dialog = page.getByTestId('confirm-sheet');
  await expect(dialog).toContainText('Previously logged meals will stay');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Remove', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove food' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('No saved foods yet')).toBeVisible();
  await page.getByTestId('nav-food').click();
  await expect(page.getByTestId('food-log')).toContainText('Saved rice');
  await expect(page.getByTestId('food-log')).toContainText('160 kcal');

  await page.getByTestId('nav-settings').click();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const backup = parseBackup(await readFile(await (await downloaded).path(), 'utf8'));
  expect(backup.foods).toHaveLength(0);
  expect(backup.foodEntries.find((entry) => entry.name === 'Saved rice')?.kcal).toBe(160);
});
