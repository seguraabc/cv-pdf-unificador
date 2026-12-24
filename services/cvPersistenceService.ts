import { CVEntry } from '../types';
import { EntryEditPatch, EntryEdits } from './administrationService';
import {
  CategoryCreateCommand,
  CategoryOrderCommand,
  CURRICULUM_WRITE_CONTRACT_VERSION,
  EntryUpdateCommand,
  DocumentOrderCommand,
  PersistenceBootstrap,
  PersistentCategory,
  PersistentDocumentOrder,
  PersistentSourceEntry,
} from './persistenceContract';

export interface PersistenceResponse<T = unknown> {
  ok: true;
  data: T;
  warnings?: string[];
}

export class PersistenceRequestError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'PersistenceRequestError';
  }
}

interface RequestOptions {
  idToken?: string;
  fetchImpl?: typeof fetch;
}

async function request<T>(body: unknown, options: RequestOptions = {}): Promise<PersistenceResponse<T>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl('/api/cv', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options.idToken ? { Authorization: `Bearer ${options.idToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as {
    ok?: boolean;
    data?: T;
    error?: string;
    code?: string;
    warnings?: string[];
  } | null;

  if (!response.ok || !payload?.ok) {
    throw new PersistenceRequestError(
      payload?.code ?? 'PERSISTENCE_REQUEST_FAILED',
      payload?.error ?? 'No se pudo completar la operación.',
      response.status,
    );
  }
  return { ok: true, data: payload.data as T, warnings: payload.warnings };
}

export async function loadPersistenceBootstrap(fetchImpl?: typeof fetch): Promise<PersistenceBootstrap> {
  const response = await request<PersistenceBootstrap>({
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'bootstrap.read',
  }, { fetchImpl });
  return response.data;
}

export async function verifyGoogleSession(idToken: string, fetchImpl?: typeof fetch): Promise<{ email: string }> {
  const response = await request<{ email: string }>({
    contractVersion: CURRICULUM_WRITE_CONTRACT_VERSION,
    action: 'session.verify',
  }, { idToken, fetchImpl });
  return response.data;
}

export function sendEntryUpdate(command: EntryUpdateCommand, idToken: string, fetchImpl?: typeof fetch) {
  return request<{ version: number }>(command, { idToken, fetchImpl });
}

export function sendCategoryCreate(command: CategoryCreateCommand, idToken: string, fetchImpl?: typeof fetch) {
  return request<{ category: PersistentCategory; catalogVersion: number }>(command, { idToken, fetchImpl });
}

export function sendCategoryOrder(command: CategoryOrderCommand, idToken: string, fetchImpl?: typeof fetch) {
  return request<{ catalogVersion: number }>(command, { idToken, fetchImpl });
}

export function sendDocumentOrder(command: DocumentOrderCommand, idToken: string, fetchImpl?: typeof fetch) {
  return request<{ categoryUuid: string; version: number }>(command, { idToken, fetchImpl });
}

export interface HydratedPersistenceState {
  entries: CVEntry[];
  edits: EntryEdits;
  categories: PersistentCategory[];
  catalogVersion: number;
  migrationRequired: boolean;
  warnings: string[];
  documentOrders: PersistentDocumentOrder[];
}

export function hydratePersistenceState(
  sourceEntries: readonly CVEntry[],
  bootstrap: PersistenceBootstrap,
): HydratedPersistenceState {
  const uuidBySourceKey = new Map(bootstrap.identities.map(item => [item.sourceKey, item.entryUuid]));
  const editByUuid = new Map(bootstrap.edits.map(item => [item.entryUuid, item]));
  const edits: Record<string, EntryEditPatch> = {};

  const entries = sourceEntries.map(entry => {
    const persistentId = entry.persistentId ?? (entry.sourceKey ? uuidBySourceKey.get(entry.sourceKey) : undefined);
    const persistentEdit = persistentId ? editByUuid.get(persistentId) : undefined;
    if (persistentEdit) {
      edits[entry.id] = {
        title: persistentEdit.title,
        category: persistentEdit.categoryName,
        date: persistentEdit.dateValue,
      };
    }
    return {
      ...entry,
      persistentId,
      version: persistentEdit?.version ?? 0,
      status: persistentEdit?.status ?? entry.status ?? 'ACTIVO',
      categoryUuid: persistentEdit?.categoryUuid
        ?? bootstrap.categories.find(category => category.normalizedName === entry.CATEGORIA.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toUpperCase())?.uuid,
      receiptDocumentId: entry.receiptDocumentId,
      analyticDocumentId: entry.analyticDocumentId,
    };
  });
  const missingDocumentIdentities = entries.some(entry => (
    (Boolean(entry['LINK A COMPROBANTE']) && !entry.receiptDocumentId)
    || (Boolean(entry['LINK ANALITICO']) && !entry.analyticDocumentId)
  ));
  const warnings = missingDocumentIdentities && !bootstrap.warnings.includes('UNMAPPED_DOCUMENTS')
    ? [...bootstrap.warnings, 'UNMAPPED_DOCUMENTS']
    : bootstrap.warnings;

  return {
    entries,
    edits,
    categories: bootstrap.categories.filter(category => category.active),
    catalogVersion: bootstrap.catalogVersion,
    migrationRequired: bootstrap.migrationRequired || missingDocumentIdentities,
    warnings,
    documentOrders: bootstrap.documentOrders ?? [],
  };
}

export function sourceEntriesFromBootstrap(sourceEntries: readonly PersistentSourceEntry[]): CVEntry[] {
  return sourceEntries.map(entry => ({
    id: entry.entryUuid ?? entry.sourceKey,
    persistentId: entry.entryUuid ?? undefined,
    sourceKey: entry.sourceKey,
    status: 'ACTIVO',
    CATEGORIA: entry.category,
    TITULO: entry.title,
    FECHA: entry.dateValue,
    'LINK A COMPROBANTE': entry.receiptUrl,
    'LINK ANALITICO': entry.analyticUrl,
    receiptDocumentId: entry.receiptDocumentUuid,
    analyticDocumentId: entry.analyticDocumentUuid,
  }));
}
