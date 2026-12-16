/**
 * Daizuke Gym → the owner's personal Google Sheet.
 * Deploy as a Web app: Execute as Me, Who has access: Anyone.
 * Set the same random token in Script properties DAIZUKE_TOKEN, or in SYNC_TOKEN below.
 * The sheet is a one-way mirror. Deletes remove the row. Sending the same batch again
 * updates the row with that id and does not add a second copy.
 *
 * Phone posts text/plain JSON so the browser does not send a CORS preflight.
 */
var SYNC_TOKEN = '';

var SHEET_HEADERS = {
  // load_kg is per side when load_basis is per_side (dumbbells), otherwise the total.
  Sets: ['id', 'session_id', 'date', 'plan', 'session_name', 'exercise', 'exercise_id', 'variant', 'set_no', 'load_kg', 'load_basis', 'assist_kg', 'reps', 'seconds', 'rep_min', 'rep_max', 'program_week', 'notes', 'finished'],
  Sessions: ['id', 'date', 'plan', 'session_name', 'finished', 'started_at', 'finished_at', 'programme_week'],
  Body: ['id', 'date', 'body_weight_kg', 'waist_cm', 'chest_cm', 'arm_cm', 'thigh_cm'],
  FoodEntries: ['id', 'date', 'meal', 'food_name', 'portion', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g', 'estimated', 'shellfish_flag'],
  MyFoods: ['id', 'name', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g', 'shellfish_flag', 'barcode'],
  Days: ['id', 'date', 'day_type', 'kcal_target', 'protein_target', 'protein_on_target'],
};

function blank(value) {
  return value == null ? '' : value;
}

function flag(value) {
  return value ? 1 : 0;
}

function recordKey(record) {
  if (record == null) return '';
  if (typeof record === 'string') return record;
  return String(record.id || record.date || '');
}

function sessionRow(session) {
  return {
    id: session.id,
    date: session.date || '',
    plan: session.planName || '',
    session_name: session.sessionName || '',
    finished: session.finished === true ? 1 : 0,
    started_at: session.startedAt || '',
    finished_at: session.finishedAt || '',
    programme_week: session.programmeWeek == null ? '' : session.programmeWeek,
  };
}

function setRows(session) {
  var rows = [];
  (session.exercises || []).forEach(function (exercise) {
    (exercise.sets || []).forEach(function (set) {
      if (!set || set.confirmed !== true) return;
      var reps = Number(set.reps);
      var seconds = Number(set.seconds);
      var hasReps = set.reps != null && set.reps !== '' && reps > 0;
      var hasSeconds = set.seconds != null && set.seconds !== '' && seconds > 0;
      if (!hasReps && !hasSeconds) return;
      var slot = exercise.slotId || exercise.exerciseId || 'set';
      rows.push({
        id: session.id + ':' + slot + ':' + set.setNo,
        session_id: session.id,
        date: session.date || '',
        plan: session.planName || '',
        session_name: session.sessionName || '',
        exercise: exercise.name || '',
        exercise_id: exercise.exerciseId || '',
        variant: set.variantName || exercise.variantName || '',
        set_no: set.setNo,
        load_kg: blank(set.loadKg),
        load_basis: exercise.equipment === 'dumbbell' ? 'per_side' : 'total',
        assist_kg: blank(set.assistKg),
        reps: hasReps ? reps : '',
        seconds: hasSeconds ? seconds : '',
        rep_min: exercise.repsMin == null ? '' : exercise.repsMin,
        rep_max: exercise.repsMax == null ? '' : exercise.repsMax,
        program_week: session.programmeWeek == null ? '' : session.programmeWeek,
        notes: set.notes || '',
        finished: session.finished === true ? 1 : 0,
      });
    });
  });
  return rows;
}

function bodyRow(entry) {
  return {
    id: entry.date,
    date: entry.date,
    body_weight_kg: blank(entry.bodyWeightKg),
    waist_cm: blank(entry.waistCm),
    chest_cm: blank(entry.chestCm),
    arm_cm: blank(entry.armCm),
    thigh_cm: blank(entry.thighCm),
  };
}

function foodEntryRow(entry) {
  return {
    id: entry.id,
    date: entry.date || '',
    meal: entry.meal == null ? '' : entry.meal,
    food_name: entry.name || '',
    portion: entry.multiplier == null || entry.multiplier === '' ? 1 : entry.multiplier,
    kcal: blank(entry.kcal),
    protein_g: blank(entry.proteinG),
    carbs_g: blank(entry.carbsG),
    fat_g: blank(entry.fatG),
    fibre_g: blank(entry.fibreG),
    estimated: flag(entry.estimated),
    shellfish_flag: flag(entry.shellfish),
  };
}

function foodRow(food) {
  return {
    id: food.id,
    name: food.name || '',
    kcal: blank(food.kcal),
    protein_g: blank(food.proteinG),
    carbs_g: blank(food.carbsG),
    fat_g: blank(food.fatG),
    fibre_g: blank(food.fibreG),
    shellfish_flag: flag(food.shellfish),
    barcode: food.barcode || '',
  };
}

function dayRow(day) {
  return {
    id: day.date,
    date: day.date,
    day_type: day.dayType || '',
    kcal_target: blank(day.kcalTarget),
    protein_target: blank(day.proteinTarget),
    protein_on_target: blank(day.proteinOnTargetG),
  };
}

function rowFor(store, record) {
  if (store === 'sessions') return sessionRow(record);
  if (store === 'body') return bodyRow(record);
  if (store === 'foodEntries') return foodEntryRow(record);
  if (store === 'foods') return foodRow(record);
  if (store === 'days') return dayRow(record);
  return null;
}

var STORE_SHEET = {
  sessions: 'Sessions',
  body: 'Body',
  foodEntries: 'FoodEntries',
  foods: 'MyFoods',
  days: 'Days',
};

/**
 * Apply one confirmed batch to a book.
 * book.upsert(name, headers, row)
 * book.remove(name, headers, id)
 * book.replaceBy(name, headers, field, value, rows)
 * book.reset()
 * Re-applying the same items leaves one row per id.
 * A delete removes the row. Deleting a missing id does nothing.
 */
function applyBatch(book, body) {
  var applied = 0;
  if (body && body.reset) book.reset();
  var items = (body && body.items) || [];
  for (var i = 0; i < items.length; i += 1) {
    var item = items[i] || {};
    if (item.op === 'reset' || item.store === '_sync') {
      book.reset();
      applied += 1;
      continue;
    }
    var sheet = STORE_SHEET[item.store];
    if (!sheet) continue;
    var headers = SHEET_HEADERS[sheet];
    if (item.store === 'sessions' && item.op !== 'delete') {
      book.upsert(sheet, headers, sessionRow(item.record || {}));
      book.replaceBy('Sets', SHEET_HEADERS.Sets, 'session_id', (item.record || {}).id, setRows(item.record || {}));
      applied += 1;
      continue;
    }
    if (item.store === 'sessions' && item.op === 'delete') {
      var sessionId = recordKey(item.record);
      book.remove(sheet, headers, sessionId);
      book.replaceBy('Sets', SHEET_HEADERS.Sets, 'session_id', sessionId, []);
      applied += 1;
      continue;
    }
    var key = recordKey(item.record);
    if (item.op === 'delete') book.remove(sheet, headers, key);
    else book.upsert(sheet, headers, rowFor(item.store, item.record || {}));
    applied += 1;
  }
  if (book.flush) book.flush();
  return applied;
}

function expectedToken() {
  var stored = '';
  try {
    stored = PropertiesService.getScriptProperties().getProperty('DAIZUKE_TOKEN') || '';
  } catch (err) {
    stored = '';
  }
  return stored || SYNC_TOKEN;
}

function tokenOk(token) {
  var expected = expectedToken();
  return !!expected && token === expected;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!tokenOk(body.token)) return jsonOut({ ok: false, error: 'unauthorized' });
    if (body.ping) return jsonOut({ ok: true, applied: 0 });
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var book = openSpreadsheetBook(SpreadsheetApp.getActiveSpreadsheet());
      var applied = applyBatch(book, body);
      return jsonOut({ ok: true, applied: applied });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function reconcileHeaders(existing, wanted) {
  var headers = (existing || []).map(function (cell) { return String(cell || ''); }).filter(function (cell) { return cell; });
  if (!headers.length) return wanted.slice();
  var renamed = headers.map(function (name) {
    if (name === 'weight_kg' && headers.indexOf('load_kg') < 0 && wanted.indexOf('load_kg') >= 0) return 'load_kg';
    return name;
  });
  wanted.forEach(function (name) {
    if (renamed.indexOf(name) < 0) renamed.push(name);
  });
  return renamed;
}

function loadTable(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
  }
  var values = sheet.getDataRange().getValues();
  if (!values.length) {
    sheet.appendRow(headers);
    values = [headers];
  }
  var headerRow = reconcileHeaders(values[0], headers);
  var rows = values.slice(1).filter(function (line) { return line.join('') !== ''; }).map(function (line) {
    var row = {};
    headerRow.forEach(function (header, index) { row[header] = line[index] == null ? '' : line[index]; });
    return row;
  });
  return { sheet: sheet, headers: headerRow, rows: rows };
}

function writeTable(table) {
  var width = table.headers.length;
  var height = table.rows.length + 1;
  var values = [table.headers];
  table.rows.forEach(function (row) {
    values.push(table.headers.map(function (header) { return row[header] == null ? '' : row[header]; }));
  });
  table.sheet.clearContents();
  table.sheet.getRange(1, 1, height, width).setValues(values);
}

function openSpreadsheetBook(ss) {
  var cache = {};
  function table(name, headers) {
    if (!cache[name]) cache[name] = loadTable(ss, name, headers);
    return cache[name];
  }
  return {
    reset: function () {
      Object.keys(SHEET_HEADERS).forEach(function (name) {
        var current = table(name, SHEET_HEADERS[name]);
        current.rows = [];
        current.dirty = true;
      });
    },
    upsert: function (name, headers, row) {
      var current = table(name, headers);
      var index = -1;
      for (var i = 0; i < current.rows.length; i += 1) {
        if (String(current.rows[i].id) === String(row.id)) index = i;
      }
      if (index >= 0) current.rows[index] = row;
      else current.rows.push(row);
      current.dirty = true;
    },
    remove: function (name, headers, id) {
      var current = table(name, headers);
      current.rows = current.rows.filter(function (row) { return String(row.id) !== String(id); });
      current.dirty = true;
    },
    replaceBy: function (name, headers, field, value, rows) {
      var current = table(name, headers);
      current.rows = current.rows.filter(function (row) { return String(row[field]) !== String(value); });
      (rows || []).forEach(function (row) { current.rows.push(row); });
      current.dirty = true;
    },
    flush: function () {
      Object.keys(cache).forEach(function (name) {
        if (cache[name].dirty) writeTable(cache[name]);
      });
    },
  };
}
