function readSourceRecords_() {
  const sheet = getCvSpreadsheet_().getSheetByName(CV_CONFIG.sheets.source);
  if (!sheet) throw new CvDomainError('SOURCE_SHEET_NOT_FOUND', 'No existe Consolidado.', 404);
  const records = sourceRecordsFromValues_(sheet.getDataRange().getDisplayValues());
  assertUniqueSourceKeys_(records);
  return records;
}

function previewUuidMigration() {
  const records = readSourceRecords_();
  const identitySheet = getCvSpreadsheet_().getSheetByName(CV_CONFIG.sheets.identities);
  const known = new Set(readObjects_(identitySheet, CV_CONFIG.headers.identities).map(row => row.source_key));
  return { sourceRows: records.length, alreadyMapped: records.filter(row => known.has(row.sourceKey)).length, toCreate: records.filter(row => !known.has(row.sourceKey)).length, duplicateSourceKeys: 0 };
}

function createMigrationBackup() {
  const spreadsheet = getCvSpreadsheet_();
  const timestamp = Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd-HHmmss');
  const backup = DriveApp.getFileById(spreadsheet.getId()).makeCopy(`${spreadsheet.getName()}-backup-uuid-${timestamp}`);
  const token = Utilities.getUuid();
  getScriptProperties_().setProperties({
    [CV_CONFIG.properties.migrationBackupId]: backup.getId(),
    [CV_CONFIG.properties.migrationToken]: token,
  });
  return { backupId: backup.getId(), confirmationToken: token, createdAt: new Date().toISOString() };
}

function executeUuidMigration(confirmationToken) {
  const properties = getScriptProperties_();
  const expectedToken = properties.getProperty(CV_CONFIG.properties.migrationToken);
  const backupId = properties.getProperty(CV_CONFIG.properties.migrationBackupId);
  if (!backupId || !expectedToken || confirmationToken !== expectedToken) {
    throw new CvDomainError('MIGRATION_CONFIRMATION_REQUIRED', 'Creá el respaldo y usá su token de confirmación.', 409);
  }
  DriveApp.getFileById(backupId).getName();
  return withWriteLock_(() => {
    const records = readSourceRecords_();
    const identities = ensureInternalSheet_(CV_CONFIG.sheets.identities, CV_CONFIG.headers.identities);
    ensureInternalSheet_(CV_CONFIG.sheets.edits, CV_CONFIG.headers.edits);
    ensureInternalSheet_(CV_CONFIG.sheets.operations, CV_CONFIG.headers.operations);
    const documents = ensureInternalSheet_(CV_CONFIG.sheets.documents, CV_CONFIG.headers.documents);
    ensureInternalSheet_(CV_CONFIG.sheets.documentOrders, CV_CONFIG.headers.documentOrders);
    const categories = ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories);
    const knownKeys = new Set(readObjects_(identities, CV_CONFIG.headers.identities).map(row => row.source_key));
    let identitiesCreated = 0;
    records.forEach(record => {
      if (!knownKeys.has(record.sourceKey)) {
        identities.appendRow([Utilities.getUuid(), record.sourceKey, new Date().toISOString(), 'ACTIVE']);
        knownKeys.add(record.sourceKey); identitiesCreated += 1;
      }
    });
    const createdCategories = ensureCategoriesForRecords_(categories, records, true);
    const documentsCreated = ensureDocumentsForRecords_(documents, identities, records);
    if (getCatalogVersion_() === 0) setCatalogVersion_(1);
    properties.setProperty(CV_CONFIG.properties.migrationCompletedAt, new Date().toISOString());
    properties.deleteProperty(CV_CONFIG.properties.migrationToken);
    return { backupId, identitiesCreated, categoriesCreated: createdCategories, documentsCreated, completedAt: new Date().toISOString() };
  });
}

function ensureCategoriesForRecords_(sheet, records, initialMigration) {
  const existing = readObjects_(sheet, CV_CONFIG.headers.categories);
  const known = new Set(existing.map(row => row.normalized_name));
  const candidates = [];
  records.forEach((record, sourceOrder) => {
    const normalized = normalizeCategoryName_(record.fields.category);
    if (normalized && !known.has(normalized)) {
      known.add(normalized);
      candidates.push({ name: record.fields.category, normalized, sourceOrder });
    }
  });
  if (initialMigration) {
    const rank = new Map(CV_CONFIG.academicHierarchy.map((name, index) => [normalizeCategoryName_(name), index]));
    candidates.sort((left, right) => (rank.get(left.normalized) ?? 100000) - (rank.get(right.normalized) ?? 100000) || left.sourceOrder - right.sourceOrder);
  }
  let nextOrder = existing.reduce((max, row) => Math.max(max, Number(row.academic_order)), -1) + 1;
  candidates.forEach(candidate => {
    const now = new Date().toISOString();
    sheet.appendRow([Utilities.getUuid(), sanitizeSheetText_(candidate.name, 200), candidate.normalized, nextOrder, true, 1, now, now]);
    nextOrder += 1;
  });
  return candidates.length;
}

function synchronizeNewAntecedentUuids() {
  const records = readSourceRecords_();
  return withWriteLock_(() => {
    const identities = ensureInternalSheet_(CV_CONFIG.sheets.identities, CV_CONFIG.headers.identities);
    const categories = ensureInternalSheet_(CV_CONFIG.sheets.categories, CV_CONFIG.headers.categories);
    const documents = ensureInternalSheet_(CV_CONFIG.sheets.documents, CV_CONFIG.headers.documents);
    ensureInternalSheet_(CV_CONFIG.sheets.documentOrders, CV_CONFIG.headers.documentOrders);
    const known = new Set(readObjects_(identities, CV_CONFIG.headers.identities).map(row => row.source_key));
    let created = 0;
    records.forEach(record => {
      if (!known.has(record.sourceKey)) {
        identities.appendRow([Utilities.getUuid(), record.sourceKey, new Date().toISOString(), 'ACTIVE']);
        known.add(record.sourceKey); created += 1;
      }
    });
    const categoriesCreated = ensureCategoriesForRecords_(categories, records, false);
    const documentsCreated = ensureDocumentsForRecords_(documents, identities, records);
    if (categoriesCreated) {
      setCatalogVersion_(getCatalogVersion_() + 1);
      syncCategoriesWithForm_();
    }
    return { created, categoriesCreated, documentsCreated, total: known.size };
  });
}

function ensureDocumentsForRecords_(sheet, identitiesSheet, records) {
  const identities = readObjects_(identitiesSheet, CV_CONFIG.headers.identities);
  const entryUuidBySourceKey = Object.fromEntries(identities.map(row => [row.source_key, row.entry_uuid]));
  const desired = new Map();
  records.forEach(record => {
    const entryUuid = entryUuidBySourceKey[record.sourceKey];
    if (!entryUuid) return;
    if (record.fields.receiptUrl) desired.set(`${entryUuid}|COMPROBANTE`, { entryUuid, type: 'COMPROBANTE', url: record.fields.receiptUrl });
    if (record.fields.analyticUrl) desired.set(`${entryUuid}|ANALITICO`, { entryUuid, type: 'ANALITICO', url: record.fields.analyticUrl });
  });
  const existing = readObjects_(sheet, CV_CONFIG.headers.documents);
  const existingByKey = new Map(existing.map((row, index) => [`${row.entry_uuid}|${row.document_type}`, { row, sheetRow: index + 2 }]));
  let created = 0;
  existingByKey.forEach((item, key) => {
    const next = desired.get(key);
    sheet.getRange(item.sheetRow, 4, 1, 4).setValues([[
      next ? next.url : item.row.source_url,
      Boolean(next),
      item.row.created_at,
      new Date().toISOString(),
    ]]);
  });
  desired.forEach((item, key) => {
    if (existingByKey.has(key)) return;
    const now = new Date().toISOString();
    sheet.appendRow([Utilities.getUuid(), item.entryUuid, item.type, item.url, true, now, now]);
    created += 1;
  });
  return created;
}

function installMaintenanceTriggers() {
  ScriptApp.getProjectTriggers().filter(trigger => ['synchronizeNewAntecedentUuids', 'onAntecedentFormSubmit'].includes(trigger.getHandlerFunction()))
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('synchronizeNewAntecedentUuids').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('onAntecedentFormSubmit').forSpreadsheet(getCvSpreadsheet_()).onFormSubmit().create();
  return 'Triggers de formulario y respaldo horario instalados. No se modificó Google Forms.';
}

function onAntecedentFormSubmit() {
  Utilities.sleep(1500);
  synchronizeNewAntecedentUuids();
}

function inspectConfiguredFormItems() {
  const formId = getRequiredProperty_(CV_CONFIG.properties.formId);
  return FormApp.openById(formId).getItems().map(item => ({ id: item.getId(), title: item.getTitle(), type: String(item.getType()) }));
}
