import { createBarcodeCamera, findSavedBarcode, normalizeBarcode, resolveBarcode } from './barcode.js';
import { todayISO } from './dates.js';
import { ingredientResults } from './food-view.js';
import { INGREDIENTS } from './ingredients.js';
import { freezeFoodDay, retargetFoodDay, scaledAmount, validateNutritionVersion } from './nutrition.js';
import { parseNum, uid } from './util.js';

export function createFoodController({ state, db, render, renderBackground, flash, showError, ask }) {
  const camera = createBarcodeCamera();
  let request;
  function stopScan() {
    camera.stop();
    state.scanning = false;
  }
  function leave() {
    stopScan();
    request?.abort();
    request = null;
    state.barcodeMessage = '';
    state.ingredientQuery = '';
    state.ingredientPortions = {};
  }
  function edit(el, key, value) {
    if (key === 'ingredient-grams') {
      state.ingredientPortions ||= {};
      state.ingredientPortions[el.dataset.ingredientId] = value;
      return true;
    }
    if (key === 'ingredient-search') {
      // The change event on blur follows input; do not replace the clicked result.
      if ((state.ingredientQuery || '') === value) return true;
      state.ingredientQuery = value;
      const results = document.querySelector('[data-ingredient-results]');
      if (results) results.innerHTML = ingredientResults(value, state.ingredientPortions, state.foods);
      return true;
    }
    const field = /^(?:food|quick|barcode)-(name|kcal|protein|carbs|fat|fibre|shellfish|code|grams)$/.exec(key)?.[1];
    if (!field) return false;
    const draft = ensureFoodDraft();
    const numbers = { kcal: 'kcal', protein: 'proteinG', carbs: 'carbsG', fat: 'fatG', fibre: 'fibreG', grams: 'quantityG' };
    if (numbers[field]) draftNumber(draft, numbers[field], value);
    else if (field === 'shellfish') draft.shellfish = !!value;
    else if (field === 'name') draft.name = value;
    else if (field === 'code' && value !== draft.barcode) {
      request?.abort();
      request = null;
      state.foodDraft = { ...blankFoodDraft(), barcode: value };
      state.barcodeMessage = '';
    }
    return true;
  }

  function blankFoodDraft() {
    return { name: '', kcal: null, proteinG: null, carbsG: null, fatG: null, fibreG: null, shellfish: false, barcode: '' };
  }

  function ensureFoodDraft() {
    if (!state.foodDraft) state.foodDraft = blankFoodDraft();
    return state.foodDraft;
  }

  function draftNumber(draft, key, value) {
    if (value === '') {
      draft[key] = null;
      return;
    }
    const number = parseNum(value);
    if (number != null && number < 0) {
      state.toast = `${key} cannot be negative`;
      renderBackground();
      return;
    }
    draft[key] = number;
  }

  function entryFromDraft(draft, { foodId = null, multiplier = 1, quantityG = null } = {}) {
    const date = state.foodDate || todayISO();
    return {
      id: uid('meal'),
      date,
      meal: Number(state.foodMeal) || 1,
      foodId,
      name: (draft.name || 'Quick meal').trim() || 'Quick meal',
      multiplier,
      ...(quantityG === null ? {} : { quantityG }),
      kcal: scaledAmount(draft.kcal, multiplier),
      proteinG: scaledAmount(draft.proteinG, multiplier),
      carbsG: scaledAmount(draft.carbsG, multiplier),
      fatG: scaledAmount(draft.fatG, multiplier),
      fibreG: scaledAmount(draft.fibreG, multiplier),
      estimated: !!state.foodEstimated,
      shellfish: !!draft.shellfish,
    };
  }

  async function commitEntry(entry) {
    try {
      await db.putFoodEntry(entry);
    } catch {
      showError('Could not save food');
      return;
    }
    state.foodEntries.push(entry);
    const frozen = freezeFoodDay(entry.date, state.ctx?.plan, state.nutritionVersions, state.days);
    try {
      await db.putDay(frozen);
      const index = state.days.findIndex((day) => day.date === entry.date);
      if (index >= 0) state.days[index] = frozen;
      else state.days.push(frozen);
    } catch {
      showError('Could not save the day type');
    }
    state.foodDraft = null;
    location.hash = '#/food';
    flash('Saved');
    render();
  }

  function askShellfish(entry) {
    ask('Shellfish', `${entry.name} is flagged for shrimp, shellfish, crab, oyster sauce, or shrimp paste. Log it anyway?`, 'Log it', async () => {
      await commitEntry(entry);
    });
    state.confirm.kind = 'shellfish';
    render();
  }

  async function foodAction(action, button) {
    if (action === 'pick-meal') {
      state.foodMeal = Number(button.dataset.meal) || 1;
      render();
      return true;
    }
    if (action === 'set-day-type') {
      const date = state.foodDate || todayISO();
      const day = retargetFoodDay(date, button.dataset.dayType, state.nutritionVersions);
      try {
        await db.putDay(day);
      } catch {
        showError('Could not save the day type');
        return true;
      }
      const index = state.days.findIndex((item) => item.date === date);
      if (index >= 0) state.days[index] = day;
      else state.days.push(day);
      render();
      return true;
    }
    if (action === 'save-nutrition') {
      const draft = state.nutritionDraft;
      if (!draft?.effectiveFrom) return true;
      const version = {
        id: uid('nut'),
        effectiveFrom: draft.effectiveFrom,
        trainingKcal: Number(draft.trainingKcal),
        restKcal: Number(draft.restKcal),
        proteinG: Number(draft.proteinG),
        proteinOnTargetG: Number(draft.proteinOnTargetG),
        fatMinG: Number(draft.fatMinG),
        fatMaxG: Number(draft.fatMaxG),
        fibreMinG: Number(draft.fibreMinG),
        fibreMaxG: Number(draft.fibreMaxG),
        createdAt: new Date().toISOString(),
        source: 'edit',
      };
      const problems = validateNutritionVersion(version);
      if (problems.length) {
        showError(problems.join('\n'));
        return true;
      }
      const nextVersions = [...state.nutritionVersions, version];
      try {
        await db.kvSet('nutrition', { versions: nextVersions });
      } catch {
        showError('Could not save food targets');
        return true;
      }
      state.nutritionVersions = nextVersions;
      state.nutritionDraft = { ...version };
      flash('Targets saved');
      render();
      return true;
    }
    if (action === 'save-food') {
      const draft = ensureFoodDraft();
      if (draft.kcal == null || draft.proteinG == null || !(draft.name || '').trim()) {
        flash('Enter a name, calories, and protein');
        render();
        return true;
      }
      const old = findSavedBarcode(state.foods, draft.barcode);
      const food = {
        id: old?.id || uid('food'),
        name: draft.name.trim(),
        kcal: draft.kcal,
        proteinG: draft.proteinG,
        carbsG: draft.carbsG,
        fatG: draft.fatG,
        fibreG: draft.fibreG,
        shellfish: !!draft.shellfish,
        barcode: normalizeBarcode(draft.barcode),
        basis: draft.basis || old?.basis || null,
      };
      try {
        await db.putFood(food);
      } catch {
        showError('Could not save food');
        return true;
      }
      state.foods = [...state.foods.filter((item) => item.id !== food.id), food];
      state.foodDraft = null;
      location.hash = '#/food/foods';
      flash('Saved');
      return true;
    }
    if (action === 'log-food') {
      const food = state.foods.find((item) => item.id === button.dataset.foodId);
      if (!food) return true;
      const multiplier = Number(button.dataset.multiplier) || 1;
      const entry = entryFromDraft(food, { foodId: food.id, multiplier, quantityG: food.basis === '100g' ? multiplier * 100 : null });
      entry.name = food.name;
      if (food.shellfish) askShellfish(entry);
      else await commitEntry(entry);
      return true;
    }
    if (action === 'log-ingredient') {
      const ingredient = INGREDIENTS.find((item) => item.id === button.dataset.ingredientId);
      if (!ingredient) return true;
      const input = button.closest('.ingredient-card')?.querySelector('input');
      const grams = Number(input?.value);
      if (!Number.isFinite(grams) || grams <= 0 || grams > 10000) {
        input?.reportValidity();
        return true;
      }
      await commitEntry(entryFromDraft(ingredient, { multiplier: grams / 100, quantityG: grams }));
      return true;
    }
    if (action === 'save-quick' || action === 'log-barcode') {
      const draft = ensureFoodDraft();
      if (draft.kcal == null || draft.proteinG == null) {
        flash('Enter calories and protein');
        render();
        return true;
      }
      const prior = action === 'log-barcode' ? findSavedBarcode(state.foods, draft.barcode) : null;
      const grams = draft.basis === '100g' && action === 'log-barcode'
        ? Number(document.querySelector('[data-barcode-grams]')?.value) : null;
      if (grams !== null && (!Number.isFinite(grams) || grams <= 0 || grams > 10000)) {
        document.querySelector('[data-barcode-grams]')?.reportValidity();
        return true;
      }
      const entry = entryFromDraft(draft, {
        foodId: prior?.id || null,
        multiplier: grams === null ? 1 : grams / 100,
        quantityG: grams,
      });
      if (draft.shellfish) askShellfish(entry);
      else await commitEntry(entry);
      return true;
    }
    if (action === 'save-barcode-food') {
      return foodAction('save-food', button);
    }
    if (action === 'remove-saved-food') {
      const food = state.foods.find((item) => item.id === button.dataset.foodId);
      if (!food) return true;
      ask('Remove saved food?', `${food.name} will be removed from My foods. Previously logged meals will stay in your history.`, 'Remove food', async () => {
        try {
          await db.deleteFood(food.id);
        } catch {
          showError('Could not remove the saved food');
          return;
        }
        state.foods = state.foods.filter((item) => item.id !== food.id);
        render();
      });
      return true;
    }
    if (action === 'delete-entry') {
      const id = button.dataset.entryId;
      try {
        await db.deleteFoodEntry(id);
      } catch {
        showError('Could not delete the food');
        return true;
      }
      state.foodEntries = state.foodEntries.filter((entry) => entry.id !== id);
      render();
      return true;
    }
    if (action === 'lookup-barcode') {
      await lookupBarcode(ensureFoodDraft().barcode);
      return true;
    }
    if (action === 'start-scan') {
      await startBarcodeScan();
      return true;
    }
    if (action === 'stop-scan') {
      stopScan();
      render();
      return true;
    }
    return false;
  }


  async function lookupBarcode(code) {
    request?.abort();
    const current = new AbortController();
    request = current;
    const cleaned = normalizeBarcode(code);
    const nextDraft = ensureFoodDraft();
    nextDraft.barcode = cleaned;
    state.barcodeMessage = 'Looking up barcode…';
    renderBackground();
    try {
      const result = await resolveBarcode(cleaned, {
        foods: state.foods, online: navigator.onLine !== false, signal: current.signal,
      });
      if (current.signal.aborted) return;
      const { status, barcode, product } = result;
      if (product) {
        state.foodDraft = { ...blankFoodDraft(), ...product, barcode };
        const source = status === 'saved' ? 'My foods' : 'Open Food Facts';
        const basis = product.basis === '100g' ? 'per 100 g' : product.basis === 'serving' ? 'per serving' : 'saved portion';
        state.barcodeMessage = `${source} · ${basis}. Check against the label before logging.`;
      } else {
        if (/^\d{8}$|^\d{12,14}$/.test(cleaned)) state.foodDraft = { ...blankFoodDraft(), barcode };
        state.barcodeMessage = {
          invalid: 'Enter an 8-, 12-, 13- or 14-digit barcode.',
          offline: 'Not saved on this device. Go online or enter the label values.',
          missing: 'Not in Open Food Facts. Enter the label values once, then save to My foods.',
        }[status];
      }
    } catch {
      if (current.signal.aborted) return;
      state.foodDraft = { ...blankFoodDraft(), barcode: cleaned };
      state.barcodeMessage = 'Lookup unavailable. You can enter the label values and save this barcode.';
    } finally {
      if (request === current) {
        request = null;
        renderBackground();
      }
    }
  }

  async function startBarcodeScan() {
    if (state.scanning) return;
    state.barcodeMessage = 'Opening camera…';
    state.scanning = true;
    render();
    await camera.start({
      mount() {
        state.barcodeMessage = 'Point the rear camera at a barcode.';
        const message = document.querySelector('[data-barcode-message]');
        if (message) message.textContent = state.barcodeMessage;
        return document.querySelector('[data-testid="barcode-video"]');
      },
      onRead(code) {
        state.scanning = false;
        void lookupBarcode(code);
      },
      onError() {
        state.scanning = false;
        state.barcodeMessage = 'Could not scan with the camera. Check camera permission, or use barcode digits.';
        renderBackground();
      },
    });
  }

  return { action: foodAction, edit, leave, stopScan };
}
