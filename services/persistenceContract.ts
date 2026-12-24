import { normalizeCategoryName } from '../config/academicHierarchy';
import { CVEntry, EntryStatus } from '../types';
import { EntryEditPatch } from './administrationService';
import { parseCVDate } from './dateService';

export const CURRICULUM_WRITE_CONTRACT_VERSION = 1 as const;

export interface PersistentCategory {
  uuid: string;
  name: string;
  normalizedName: string;
  academicOrder: number;
  active: boolean;
  version: number;
}

export interface PersistentEntryEdit {
  entryUuid: string;
  title: string;
  categoryUuid: string;
  categoryName: string;
  dateValue: string;
  datePrecision: 'YEAR' | 'MONTH' | 'DAY' | null;
  status: EntryStatus;
  version: number;
}

/**
 * Proyección de solo lectura del Consolidado. Apps Script la entrega junto
 * con el estado persistido para que la aplicación no mezcle una planilla
 * configurada en el servidor con un CSV público fijo del cliente.
 */
export interface PersistentSourceEntry {
  sourceKey: string;
  entryUuid: string | null;
  category: string;
  title: string;
  dateValue: string;
  receiptUrl: string;
  analyticUrl: string;
  receiptDocumentUuid?: string;
  analyticDocumentUuid?: string;
}

export interface PersistentDocumentOrder {
  categoryUuid: string;
  documentUuids: string[];
  version: number;
}

export interface PersistenceBootstrap {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  migrationRequired: boolean;
  identities: Array<{ sourceKey: string; entryUuid: string }>;
  edits: PersistentEntryEdit[];
  categories: PersistentCategory[];
  /** Ausente en despliegues anteriores; el cliente conserva un fallback temporal al CSV. */
  sourceEntries?: PersistentSourceEntry[];
  /** Orden permanente de documentos dentro de cada categoría. */
  documentOrders?: PersistentDocumentOrder[];
  catalogVersion: number;
  warnings: string[];
}

export interface EntryUpdateCommand {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  action: 'entry.update';
  entityUuid: string;
  idempotencyKey: string;
  expectedVersion?: number;
  changes: {
    title: string;
    categoryName: string;
    date: {
      value: string;
      precision: 'YEAR' | 'MONTH' | 'DAY' | null;
    };
    status: EntryStatus;
  };
}

export interface CategoryCreateCommand {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  action: 'category.create';
  entityUuid: string;
  idempotencyKey: string;
  category: {
    name: string;
    normalizedName: string;
    academicOrder: number;
    active: true;
  };
}

export interface FormCategorySyncItem {
  entityUuid: string;
  name: string;
  active: boolean;
  academicOrder: number;
}

export interface FormCategorySyncCommand {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  action: 'form.categories.sync';
  idempotencyKey: string;
  categories: FormCategorySyncItem[];
}

export interface CategoryOrderCommand {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  action: 'category.order';
  idempotencyKey: string;
  expectedCatalogVersion: number;
  categoryUuids: string[];
}

export interface DocumentOrderCommand {
  contractVersion: typeof CURRICULUM_WRITE_CONTRACT_VERSION;
  action: 'document.order';
  idempotencyKey: string;
  categoryUuid: string;
  documentUuids: string[];
  expectedVersion: number;
}

export interface CurriculumPersistencePort {
  updateEntry(command: EntryUpdateCommand): Promise<void>;
  createCategory(command: CategoryCreateCommand): Promise<void>;
  syncFormCategories(command: FormCategorySyncCommand): Promise<void>;
  saveCategoryOrder(command: CategoryOrderCommand): Promise<void>;
  saveDocumentOrder(command: DocumentOrderCommand): Promise<void>;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isPermanentUuid(value?: string): value is string {
  return Boolean(value && UUID_PATTERN.test(value));
}

/**
 * Este constructor es deliberadamente estricto: nunca permite preparar una
 * escritura con el id derivado del CSV ni con un índice de fila.
 */
export function buildEntryUpdateCommand(
  entry: CVEntry,
  patch: EntryEditPatch,
  idempotencyKey: string,
  expectedVersion?: number,
): EntryUpdateCommand {
  if (!isPermanentUuid(entry.persistentId)) {
    throw new Error('PERSISTENT_UUID_REQUIRED');
  }
  if (!isPermanentUuid(idempotencyKey)) {
    throw new Error('IDEMPOTENCY_UUID_REQUIRED');
  }

  const parsedDate = parseCVDate(patch.date);
  if (patch.date && !parsedDate) throw new Error('DATE_INVALID');
  return {
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'entry.update',
    entityUuid: entry.persistentId,
    idempotencyKey,
    expectedVersion,
    changes: {
      title: patch.title,
      categoryName: patch.category,
      date: {
        value: patch.date,
        precision: parsedDate?.precision ?? null,
      },
      status: entry.status ?? 'ACTIVO',
    },
  };
}

export function buildEntryStatusCommand(
  entry: CVEntry,
  status: EntryStatus,
  idempotencyKey: string,
  expectedVersion?: number,
): EntryUpdateCommand {
  if (!isPermanentUuid(entry.persistentId)) throw new Error('PERSISTENT_UUID_REQUIRED');
  if (!isPermanentUuid(idempotencyKey)) throw new Error('IDEMPOTENCY_UUID_REQUIRED');
  const parsedDate = parseCVDate(entry.FECHA ?? '');
  if (entry.FECHA && !parsedDate) throw new Error('DATE_INVALID');
  return {
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'entry.update',
    entityUuid: entry.persistentId,
    idempotencyKey,
    expectedVersion,
    changes: {
      title: entry.TITULO,
      categoryName: entry.CATEGORIA,
      date: { value: entry.FECHA ?? '', precision: parsedDate?.precision ?? null },
      status,
    },
  };
}

export function buildCategoryOrderCommand(
  categoryUuids: readonly string[],
  idempotencyKey: string,
  expectedCatalogVersion: number,
): CategoryOrderCommand {
  if (!isPermanentUuid(idempotencyKey) || !categoryUuids.every(isPermanentUuid)) {
    throw new Error('PERMANENT_UUID_REQUIRED');
  }
  if (new Set(categoryUuids).size !== categoryUuids.length) {
    throw new Error('CATEGORY_ORDER_DUPLICATE');
  }
  return {
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'category.order',
    idempotencyKey,
    expectedCatalogVersion,
    categoryUuids: [...categoryUuids],
  };
}

export function buildCategoryCreateCommand(
  entityUuid: string,
  idempotencyKey: string,
  name: string,
  academicOrder: number,
): CategoryCreateCommand {
  if (!isPermanentUuid(entityUuid) || !isPermanentUuid(idempotencyKey)) {
    throw new Error('PERMANENT_UUID_REQUIRED');
  }

  return {
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'category.create',
    entityUuid,
    idempotencyKey,
    category: {
      name: name.trim().replace(/\s+/g, ' '),
      normalizedName: normalizeCategoryName(name),
      academicOrder,
      active: true,
    },
  };
}

export function buildDocumentOrderCommand(
  categoryUuid: string,
  documentUuids: readonly string[],
  idempotencyKey: string,
  expectedVersion: number,
): DocumentOrderCommand {
  if (!isPermanentUuid(categoryUuid)
    || !isPermanentUuid(idempotencyKey)
    || !documentUuids.every(isPermanentUuid)) {
    throw new Error('PERMANENT_UUID_REQUIRED');
  }
  if (new Set(documentUuids).size !== documentUuids.length) {
    throw new Error('DOCUMENT_ORDER_DUPLICATE');
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
    throw new Error('DOCUMENT_ORDER_VERSION_INVALID');
  }
  return {
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'document.order',
    idempotencyKey,
    categoryUuid,
    documentUuids: [...documentUuids],
    expectedVersion,
  };
}
