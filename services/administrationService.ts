import { normalizeCategoryName } from '../config/academicHierarchy';
import { CVEntry } from '../types';
import { DatePrecision, parseCVDate } from './dateService';

export interface EntryEditDraft {
  title: string;
  category: string;
  date: string;
  datePrecision: DatePrecision;
}

export interface EntryEditPatch {
  title: string;
  category: string;
  date: string;
}

export type EntryEdits = Readonly<Record<string, EntryEditPatch>>;

export type AdministrationErrorCode =
  | 'CATEGORY_EMPTY'
  | 'CATEGORY_DUPLICATE'
  | 'TITLE_EMPTY'
  | 'CATEGORY_UNKNOWN'
  | 'DATE_INVALID'
  | 'DATE_PRECISION_MISMATCH';

export class AdministrationValidationError extends Error {
  constructor(
    public readonly code: AdministrationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AdministrationValidationError';
  }
}

function uniqueCategories(categories: readonly string[]): string[] {
  const seen = new Set<string>();
  return categories.filter(category => {
    const normalized = normalizeCategoryName(category);
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

/**
 * Agrega una categoría temporal al final del catálogo. La comparación es
 * insensible a espacios, mayúsculas y diacríticos, pero conserva la grafía
 * ingresada para mostrarla en la interfaz.
 */
export function addTemporaryCategory(categories: readonly string[], candidate: string): string[] {
  const name = candidate.trim().replace(/\s+/g, ' ');
  if (!name) {
    throw new AdministrationValidationError('CATEGORY_EMPTY', 'Ingresá un nombre para la categoría.');
  }

  const normalized = normalizeCategoryName(name);
  if (categories.some(category => normalizeCategoryName(category) === normalized)) {
    throw new AdministrationValidationError('CATEGORY_DUPLICATE', 'Ya existe una categoría con ese nombre.');
  }

  return [...uniqueCategories(categories), name];
}

export function createEntryEditDraft(entry: CVEntry): EntryEditDraft {
  const parsedDate = parseCVDate(entry.FECHA);
  return {
    title: entry.TITULO,
    category: entry.CATEGORIA,
    date: parsedDate?.value ?? '',
    datePrecision: parsedDate?.precision ?? 'YEAR',
  };
}

export function changeDraftDatePrecision(
  draft: EntryEditDraft,
  datePrecision: DatePrecision,
): EntryEditDraft {
  const parsedDate = parseCVDate(draft.date);
  let date = '';

  if (parsedDate) {
    if (datePrecision === 'YEAR') date = String(parsedDate.year).padStart(4, '0');
    if (datePrecision === 'MONTH' && parsedDate.month !== null) date = parsedDate.value.slice(0, 7);
    if (datePrecision === 'DAY' && parsedDate.day !== null) date = parsedDate.value;
  }

  return { ...draft, datePrecision, date };
}

export function discardEntryEditDraft(): null {
  return null;
}

export function validateEntryEditDraft(
  draft: EntryEditDraft,
  categories: readonly string[],
): EntryEditPatch {
  const title = draft.title.trim().replace(/\s+/g, ' ');
  if (!title) {
    throw new AdministrationValidationError('TITLE_EMPTY', 'El nombre visible no puede quedar vacío.');
  }

  const category = categories.find(
    item => normalizeCategoryName(item) === normalizeCategoryName(draft.category),
  );
  if (!category) {
    throw new AdministrationValidationError('CATEGORY_UNKNOWN', 'Seleccioná una categoría válida.');
  }

  const date = draft.date.trim();
  if (date) {
    const parsedDate = parseCVDate(date);
    if (!parsedDate) {
      throw new AdministrationValidationError('DATE_INVALID', 'Ingresá una fecha válida.');
    }
    if (parsedDate.precision !== draft.datePrecision) {
      throw new AdministrationValidationError(
        'DATE_PRECISION_MISMATCH',
        'La fecha no coincide con la precisión seleccionada.',
      );
    }
  }

  return { title, category, date };
}

export function commitEntryEdit(
  edits: EntryEdits,
  entryId: string,
  draft: EntryEditDraft,
  categories: readonly string[],
): EntryEdits {
  const patch = validateEntryEditDraft(draft, categories);
  return { ...edits, [entryId]: patch };
}

export function applyEntryEdits(entries: readonly CVEntry[], edits: EntryEdits): CVEntry[] {
  return entries.map(entry => {
    const patch = edits[entry.id];
    if (!patch) return entry;
    return {
      ...entry,
      TITULO: patch.title,
      CATEGORIA: patch.category,
      FECHA: patch.date,
    };
  });
}

export function filterManagedEntries(entries: readonly CVEntry[], query: string): CVEntry[] {
  const normalizedQuery = normalizeCategoryName(query);
  if (!normalizedQuery) return [...entries];

  return entries.filter(entry => [entry.TITULO, entry.CATEGORIA, entry.FECHA ?? '']
    .some(value => normalizeCategoryName(value).includes(normalizedQuery)));
}

export type ManagedEntryFilter = 'TODOS' | 'ACTIVOS' | 'ARCHIVADOS';

export function isEntryActive(entry: CVEntry): boolean {
  return (entry.status ?? 'ACTIVO') === 'ACTIVO';
}

export function filterEntriesByStatus(
  entries: readonly CVEntry[],
  filter: ManagedEntryFilter,
): CVEntry[] {
  if (filter === 'TODOS') return [...entries];
  const expectedActive = filter === 'ACTIVOS';
  return entries.filter(entry => isEntryActive(entry) === expectedActive);
}

export function entryHasPdf(entry: CVEntry): boolean {
  return Boolean(entry['LINK A COMPROBANTE'] || entry['LINK ANALITICO']);
}
