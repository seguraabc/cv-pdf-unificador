function doPost(event) {
  try {
    const envelope = JSON.parse(event && event.postData && event.postData.contents || '{}');
    verifyEnvelope_(envelope);
    const result = dispatchCommand_(envelope.body);
    return jsonResponse_({ ok: true, data: result.data, warnings: result.warnings || [] });
  } catch (error) {
    const known = error instanceof CvDomainError;
    return jsonResponse_({
      ok: false,
      status: known ? error.status : 500,
      code: known ? error.code : 'APPS_SCRIPT_ERROR',
      error: known ? error.message : 'Error interno de persistencia.',
    });
  }
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function verifyEnvelope_(envelope) {
  if (!envelope || typeof envelope.timestamp !== 'string' || typeof envelope.nonce !== 'string'
      || !envelope.body || typeof envelope.signature !== 'string') {
    throw new CvDomainError('INVALID_ENVELOPE', 'Solicitud incompleta.', 400);
  }
  const timestamp = Date.parse(envelope.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > CV_CONFIG.replayWindowSeconds * 1000) {
    throw new CvDomainError('REQUEST_EXPIRED', 'La solicitud venció.', 401);
  }
  const secret = getRequiredProperty_(CV_CONFIG.properties.hmacSecret);
  const message = `${envelope.timestamp}\n${envelope.nonce}\n${stableStringify_(envelope.body)}`;
  const expected = bytesToHex_(Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8));
  if (!constantTimeEquals_(expected, envelope.signature)) {
    throw new CvDomainError('INVALID_SIGNATURE', 'Firma inválida.', 401);
  }
  const cache = CacheService.getScriptCache();
  const replayKey = `cv_nonce_${envelope.nonce}`;
  if (cache.get(replayKey)) throw new CvDomainError('REPLAY_DETECTED', 'La solicitud ya fue procesada.', 409);
  cache.put(replayKey, '1', CV_CONFIG.replayWindowSeconds * 2);
}

function constantTimeEquals_(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

function dispatchCommand_(command) {
  if (!command || command.contractVersion !== CV_CONFIG.contractVersion) {
    throw new CvDomainError('INVALID_COMMAND', 'Versión de contrato no admitida.', 400);
  }
  if (command.action === 'bootstrap.read') return { data: buildBootstrap_() };
  if (!command.actor) throw new CvDomainError('ACTOR_REQUIRED', 'El servidor no informó una identidad autorizada.', 401);
  if (command.action === 'entry.update') return updateEntry_(command);
  if (command.action === 'category.create') return createCategory_(command);
  if (command.action === 'category.order') return saveCategoryOrder_(command);
  throw new CvDomainError('UNKNOWN_ACTION', 'Acción no admitida.', 400);
}

function readObjects_(sheet, headers) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getDisplayValues()
    .map(row => Object.fromEntries(headers.map((header, index) => [header, row[index]])));
}

function buildBootstrap_() {
  const spreadsheet = getCvSpreadsheet_();
  const sourceSheet = spreadsheet.getSheetByName(CV_CONFIG.sheets.source);
  const identitySheet = spreadsheet.getSheetByName(CV_CONFIG.sheets.identities);
  const editSheet = spreadsheet.getSheetByName(CV_CONFIG.sheets.edits);
  const categorySheet = spreadsheet.getSheetByName(CV_CONFIG.sheets.categories);
  const warnings = [];
  if (!sourceSheet || !identitySheet || !editSheet || !categorySheet) {
    return { contractVersion: 1, migrationRequired: true, identities: [], edits: [], categories: [], catalogVersion: 0, warnings: ['MIGRATION_REQUIRED'] };
  }
  const sourceRecords = sourceRecordsFromValues_(sourceSheet.getDataRange().getDisplayValues());
  try { assertUniqueSourceKeys_(sourceRecords); } catch (error) { warnings.push(error.code); }
  const identities = readObjects_(identitySheet, CV_CONFIG.headers.identities)
    .filter(row => row.status !== 'DISABLED').map(row => ({ sourceKey: row.source_key, entryUuid: row.entry_uuid }));
  const latestEdits = {};
  readObjects_(editSheet, CV_CONFIG.headers.edits).forEach(row => {
    if (!latestEdits[row.entry_uuid] || Number(row.version) > Number(latestEdits[row.entry_uuid].version)) latestEdits[row.entry_uuid] = row;
  });
  const edits = Object.values(latestEdits).map(row => ({
    entryUuid: row.entry_uuid, title: row.title, categoryUuid: row.category_uuid,
    categoryName: row.category_name, dateValue: row.date_value,
    datePrecision: row.date_precision || null, status: row.entry_status || 'ACTIVO', version: Number(row.version),
  }));
  const categories = readObjects_(categorySheet, CV_CONFIG.headers.categories).map(row => ({
    uuid: row.category_uuid, name: row.name, normalizedName: row.normalized_name,
    academicOrder: Number(row.academic_order), active: String(row.active).toUpperCase() === 'TRUE', version: Number(row.version),
  })).sort((a, b) => a.academicOrder - b.academicOrder);
  const knownKeys = new Set(identities.map(item => item.sourceKey));
  const migrationRequired = sourceRecords.some(record => !knownKeys.has(record.sourceKey));
  if (migrationRequired) warnings.push('UNMAPPED_SOURCE_ROWS');
  const uuidBySourceKey = Object.fromEntries(identities.map(item => [item.sourceKey, item.entryUuid]));
  const sourceEntries = sourceRecords.map(record => ({
    sourceKey: record.sourceKey,
    entryUuid: uuidBySourceKey[record.sourceKey] || null,
    category: record.fields.category,
    title: record.fields.title,
    dateValue: record.fields.date,
    receiptUrl: record.fields.receiptUrl,
    analyticUrl: record.fields.analyticUrl,
  }));
  return { contractVersion: 1, migrationRequired, identities, edits, categories, sourceEntries, catalogVersion: getCatalogVersion_(), warnings };
}

function withWriteLock_(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new CvDomainError('LOCK_TIMEOUT', 'Otra escritura está en curso. Reintentá.', 409);
  try { return callback(); } finally { lock.releaseLock(); }
}

function findIdempotentResult_(key) {
  const sheet = getCvSpreadsheet_().getSheetByName(CV_CONFIG.sheets.operations);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const finder = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).createTextFinder(key).matchEntireCell(true).findNext();
  if (!finder) return null;
  return JSON.parse(sheet.getRange(finder.getRow(), 3).getDisplayValue());
}

function recordIdempotentResult_(key, action, result) {
  ensureInternalSheet_(CV_CONFIG.sheets.operations, CV_CONFIG.headers.operations)
    .appendRow([key, action, JSON.stringify(result), new Date().toISOString()]);
  return result;
}

function updateEntry_(command) {
  validateUuid_(command.entityUuid, 'PERSISTENT_UUID_REQUIRED');
  validateUuid_(command.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
  validateDate_(command.changes.date.value, command.changes.date.precision);
  if (!String(command.changes.title || '').trim() || String(command.changes.title).length > 300) {
    throw new CvDomainError('TITLE_INVALID', 'El nombre visible es obligatorio y admite hasta 300 caracteres.', 400);
  }
  if (!normalizeCategoryName_(command.changes.categoryName)) {
    throw new CvDomainError('CATEGORY_EMPTY', 'La categoría es obligatoria.', 400);
  }
  if (!['ACTIVO', 'ARCHIVADO'].includes(command.changes.status)) {
    throw new CvDomainError('ENTRY_STATUS_INVALID', 'El estado del antecedente es inválido.', 400);
  }
  return withWriteLock_(() => {
    const duplicate = findIdempotentResult_(command.idempotencyKey);
    if (duplicate) return { data: duplicate };
    const identities = ensureInternalSheet_(CV_CONFIG.sheets.identities, CV_CONFIG.headers.identities);
    const match = identities.getRange(2, 1, Math.max(identities.getLastRow() - 1, 1), 1)
      .createTextFinder(command.entityUuid).matchEntireCell(true).findNext();
    if (!match) throw new CvDomainError('ENTRY_NOT_FOUND', 'El UUID no corresponde a un antecedente migrado.', 404);
    const edits = ensureInternalSheet_(CV_CONFIG.sheets.edits, CV_CONFIG.headers.edits);
    const rows = readObjects_(edits, CV_CONFIG.headers.edits).filter(row => row.entry_uuid === command.entityUuid);
    const currentVersion = rows.reduce((max, row) => Math.max(max, Number(row.version)), 0);
    if (command.expectedVersion != null && command.expectedVersion !== currentVersion) {
      throw new CvDomainError('VERSION_CONFLICT', 'El antecedente fue modificado desde otro dispositivo.', 409);
    }
    const categories = readObjects_(ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories), CV_CONFIG.headers.categories);
    const category = categories.find(row => row.normalized_name === normalizeCategoryName_(command.changes.categoryName) && String(row.active).toUpperCase() === 'TRUE');
    if (!category) throw new CvDomainError('CATEGORY_NOT_FOUND', 'La categoría no existe o está inactiva.', 400);
    const version = currentVersion + 1;
    edits.appendRow([
      Utilities.getUuid(), command.entityUuid, sanitizeSheetText_(command.changes.title, 300), category.category_uuid,
      sanitizeSheetText_(category.name, 200), command.changes.date.value, command.changes.date.precision || '', command.changes.status, version,
      command.actor, command.idempotencyKey, new Date().toISOString(),
    ]);
    return { data: recordIdempotentResult_(command.idempotencyKey, command.action, { version }) };
  });
}

function createCategory_(command) {
  validateUuid_(command.entityUuid); validateUuid_(command.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
  return withWriteLock_(() => {
    const duplicate = findIdempotentResult_(command.idempotencyKey);
    if (duplicate) return { data: duplicate };
    const sheet = ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories);
    const rows = readObjects_(sheet, CV_CONFIG.headers.categories);
    const normalized = normalizeCategoryName_(command.category.name);
    if (!normalized) throw new CvDomainError('CATEGORY_EMPTY', 'La categoría está vacía.', 400);
    if (rows.some(row => row.normalized_name === normalized)) throw new CvDomainError('CATEGORY_DUPLICATE', 'Ya existe una categoría equivalente.', 409);
    const now = new Date().toISOString();
    const order = rows.reduce((max, row) => Math.max(max, Number(row.academic_order)), -1) + 1;
    sheet.appendRow([command.entityUuid, sanitizeSheetText_(command.category.name, 200), normalized, order, true, 1, now, now]);
    const catalogVersion = getCatalogVersion_() + 1; setCatalogVersion_(catalogVersion);
    const warnings = syncCategoriesWithForm_();
    const data = { category: { uuid: command.entityUuid, name: command.category.name.trim(), normalizedName: normalized, academicOrder: order, active: true, version: 1 }, catalogVersion };
    recordIdempotentResult_(command.idempotencyKey, command.action, data);
    return { data, warnings };
  });
}

function saveCategoryOrder_(command) {
  validateUuid_(command.idempotencyKey, 'IDEMPOTENCY_UUID_REQUIRED');
  return withWriteLock_(() => {
    const duplicate = findIdempotentResult_(command.idempotencyKey);
    if (duplicate) return { data: duplicate };
    const currentVersion = getCatalogVersion_();
    if (command.expectedCatalogVersion !== currentVersion) throw new CvDomainError('VERSION_CONFLICT', 'El catálogo cambió desde otro dispositivo.', 409);
    const sheet = ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories);
    const rows = readObjects_(sheet, CV_CONFIG.headers.categories);
    const active = rows.filter(row => String(row.active).toUpperCase() === 'TRUE');
    if (command.categoryUuids.length !== active.length || new Set(command.categoryUuids).size !== active.length
        || command.categoryUuids.some(uuid => !active.some(row => row.category_uuid === uuid))) {
      throw new CvDomainError('INVALID_CATEGORY_ORDER', 'El orden no contiene exactamente las categorías activas.', 400);
    }
    const position = Object.fromEntries(command.categoryUuids.map((uuid, index) => [uuid, index]));
    rows.forEach((row, index) => {
      if (position[row.category_uuid] != null) sheet.getRange(index + 2, 4).setValue(position[row.category_uuid]);
    });
    const nextVersion = currentVersion + 1; setCatalogVersion_(nextVersion);
    const warnings = syncCategoriesWithForm_();
    const data = { catalogVersion: nextVersion };
    recordIdempotentResult_(command.idempotencyKey, command.action, data);
    return { data, warnings };
  });
}

function syncCategoriesWithForm_() {
  const properties = getScriptProperties_();
  const formId = properties.getProperty(CV_CONFIG.properties.formId);
  const itemId = properties.getProperty(CV_CONFIG.properties.formCategoryItemId);
  if (!formId || !itemId) {
    properties.setProperty(CV_CONFIG.properties.formSyncPending, 'true');
    return ['FORM_SYNC_NOT_CONFIGURED'];
  }
  try {
    const rows = readObjects_(ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories), CV_CONFIG.headers.categories)
      .filter(row => String(row.active).toUpperCase() === 'TRUE').sort((a, b) => Number(a.academic_order) - Number(b.academic_order));
    const item = FormApp.openById(formId).getItemById(Number(itemId));
    const choices = rows.map(row => row.name);
    if (item.getType() === FormApp.ItemType.LIST) item.asListItem().setChoiceValues(choices);
    else if (item.getType() === FormApp.ItemType.MULTIPLE_CHOICE) item.asMultipleChoiceItem().setChoiceValues(choices);
    else throw new CvDomainError('FORM_ITEM_TYPE_INVALID', 'La pregunta configurada no es lista ni opción múltiple.', 500);
    properties.deleteProperty(CV_CONFIG.properties.formSyncPending);
    return [];
  } catch (error) {
    properties.setProperty(CV_CONFIG.properties.formSyncPending, 'true');
    return ['FORM_SYNC_PENDING'];
  }
}

function syncCategoriesWithForm() {
  const warnings = syncCategoriesWithForm_();
  if (warnings.length) throw new Error(warnings.join(', '));
  return 'Categorías sincronizadas sin modificar otras preguntas.';
}
