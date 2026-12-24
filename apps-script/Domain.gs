class CvDomainError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'CvDomainError';
    this.code = code;
    this.status = status || 400;
  }
}

function normalizeCategoryName_(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().replace(/\s+/g, ' ').toUpperCase();
}

function canonicalIdentityValue_(value) {
  return String(value || '').normalize('NFC').replace(/\r\n?/g, '\n').trim();
}

function canonicalSourceIdentity_(fields) {
  return JSON.stringify([
    fields.category, fields.title, fields.date, fields.receiptUrl,
    fields.analyticUrl, fields.auxiliary, fields.fullText,
  ].map(canonicalIdentityValue_));
}

function bytesToHex_(bytes) {
  return bytes.map(byte => (`0${(byte & 255).toString(16)}`).slice(-2)).join('');
}

function computeSourceKey_(fields) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    canonicalSourceIdentity_(fields),
    Utilities.Charset.UTF_8,
  );
  return `v1:${bytesToHex_(bytes)}`;
}

function stableStringify_(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify_).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${stableStringify_(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sanitizeSheetText_(value, maxLength) {
  const text = String(value == null ? '' : value).trim().slice(0, maxLength || 500);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function validateUuid_(value, code) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''))) {
    throw new CvDomainError(code || 'INVALID_UUID', 'Se requiere un UUID permanente válido.', 400);
  }
}

function validateDate_(value, precision) {
  if (!value && !precision) return;
  const patterns = { YEAR: /^\d{4}$/, MONTH: /^\d{4}-(0[1-9]|1[0-2])$/, DAY: /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/ };
  if (!patterns[precision] || !patterns[precision].test(value)) {
    throw new CvDomainError('DATE_INVALID', 'La fecha no coincide con su precisión.', 400);
  }
  if (precision === 'DAY') {
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new CvDomainError('DATE_INVALID', 'La fecha no existe.', 400);
    }
  }
}

function headerIndex_(headers, aliases) {
  const normalized = headers.map(normalizeCategoryName_);
  for (const alias of aliases) {
    const index = normalized.indexOf(normalizeCategoryName_(alias));
    if (index >= 0) return index;
  }
  return -1;
}

function sourceRecordsFromValues_(values) {
  if (!values.length) return [];
  const headers = values[0];
  const indexes = {
    category: headerIndex_(headers, ['Categoría', 'Categoria']),
    title: headerIndex_(headers, ['Nombre']),
    date: headerIndex_(headers, ['Año', 'Ano', 'Fecha']),
    receiptUrl: headerIndex_(headers, ['Comprobante']),
    analyticUrl: headerIndex_(headers, ['Analítico', 'Analitico']),
    auxiliary: headerIndex_(headers, ['otro1']),
    fullText: headerIndex_(headers, ['textos completos']),
  };
  if (indexes.category < 0 || indexes.title < 0 || indexes.date < 0) {
    throw new CvDomainError('SOURCE_SCHEMA_INVALID', 'Consolidado no contiene las columnas requeridas.', 500);
  }
  const read = (row, index) => index < 0 ? '' : String(row[index] || '');
  return values.slice(1).filter(row => row.some(value => String(value).trim())).map(row => {
    const fields = {
      category: read(row, indexes.category), title: read(row, indexes.title), date: read(row, indexes.date),
      receiptUrl: read(row, indexes.receiptUrl), analyticUrl: read(row, indexes.analyticUrl),
      auxiliary: read(row, indexes.auxiliary), fullText: read(row, indexes.fullText),
    };
    return { fields, sourceKey: computeSourceKey_(fields) };
  });
}

function assertUniqueSourceKeys_(records) {
  const counts = {};
  records.forEach(record => { counts[record.sourceKey] = (counts[record.sourceKey] || 0) + 1; });
  const duplicates = Object.keys(counts).filter(key => counts[key] > 1);
  if (duplicates.length) {
    throw new CvDomainError('DUPLICATE_SOURCE_IDENTITIES', `Hay ${duplicates.length} huellas duplicadas; la migración se detuvo sin asignar UUID ambiguos.`, 409);
  }
}
