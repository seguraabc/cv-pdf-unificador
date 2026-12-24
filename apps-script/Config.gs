const CV_CONFIG = Object.freeze({
  contractVersion: 1,
  sheets: Object.freeze({
    source: 'Consolidado',
    identities: 'Identidades',
    edits: 'Ediciones',
    categories: 'Categorias',
    documents: 'Documentos',
    documentOrders: 'OrdenAntecedentes',
    operations: 'Operaciones',
  }),
  headers: Object.freeze({
    identities: ['entry_uuid', 'source_key', 'created_at', 'status'],
    edits: ['event_uuid', 'entry_uuid', 'title', 'category_uuid', 'category_name', 'date_value', 'date_precision', 'entry_status', 'version', 'actor', 'idempotency_key', 'created_at'],
    categories: ['category_uuid', 'name', 'normalized_name', 'academic_order', 'active', 'version', 'created_at', 'updated_at'],
    documents: ['document_uuid', 'entry_uuid', 'document_type', 'source_url', 'active', 'created_at', 'updated_at'],
    documentOrders: ['event_uuid', 'category_uuid', 'order_json', 'version', 'actor', 'idempotency_key', 'created_at'],
    operations: ['idempotency_key', 'action', 'response_json', 'created_at'],
  }),
  properties: Object.freeze({
    hmacSecret: 'CV_HMAC_SECRET',
    formId: 'CV_FORM_ID',
    formCategoryItemId: 'CV_FORM_CATEGORY_ITEM_ID',
    migrationBackupId: 'CV_MIGRATION_BACKUP_ID',
    migrationToken: 'CV_MIGRATION_CONFIRMATION_TOKEN',
    migrationCompletedAt: 'CV_MIGRATION_COMPLETED_AT',
    catalogVersion: 'CV_CATALOG_VERSION',
    formSyncPending: 'CV_FORM_SYNC_PENDING',
  }),
  replayWindowSeconds: 300,
  academicHierarchy: Object.freeze([
    'Formación de Posgrado', 'Formación de Grado', 'Becas', 'Premios', 'Investigación', 'Artículos', 'Libros',
    'Capítulos de libros', 'Tesis', 'Actas de Congresos', 'Antecedentes en Docencia', 'Jurado de Tesis',
    'Jurado de oposición y antecedentes', 'Evaluación de trabajos en revistas de CYT', 'Comités o Comisiones',
    'Membresías', 'Grupo de Estudio', 'Eventos científicos y técnicos', 'Extensión y Tranferencia - Entrevistas',
    'Seminarios doctorales', 'Seminarios de posgrado', 'Cursos de capacitación', 'Idiomas', 'Otros antecedentes profesionales',
  ]),
});

function getCvSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getScriptProperties_() {
  return PropertiesService.getScriptProperties();
}

function getRequiredProperty_(name) {
  const value = getScriptProperties_().getProperty(name);
  if (!value) throw new CvDomainError('CONFIGURATION_MISSING', `Falta configurar ${name}.`, 503);
  return value;
}

function ensureInternalSheet_(name, headers) {
  const spreadsheet = getCvSpreadsheet_();
  const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  const actual = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
  if (JSON.stringify(actual) !== JSON.stringify(headers)) {
    throw new CvDomainError('INVALID_INTERNAL_SCHEMA', `La cabecera de ${name} no coincide con el contrato.`, 500);
  }
  return sheet;
}

function getCatalogVersion_() {
  return Number(getScriptProperties_().getProperty(CV_CONFIG.properties.catalogVersion) || '0');
}

function setCatalogVersion_(version) {
  getScriptProperties_().setProperty(CV_CONFIG.properties.catalogVersion, String(version));
}
