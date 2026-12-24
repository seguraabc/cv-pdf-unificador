import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Calendar,
  Check,
  Edit2,
  FileCheck2,
  FileX2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { CVEntry, EntryStatus } from '../types';
import {
  AdministrationValidationError,
  changeDraftDatePrecision,
  createEntryEditDraft,
  discardEntryEditDraft,
  EntryEditDraft,
  entryHasPdf,
  filterEntriesByStatus,
  filterManagedEntries,
  ManagedEntryFilter,
} from '../services/administrationService';
import { DatePrecision } from '../services/dateService';
import { GoogleAuthControl } from './GoogleAuthControl';

export type PersistenceUiMode = 'loading' | 'ready' | 'migration-required' | 'unavailable';
export interface SaveFeedback { state: 'idle' | 'saving' | 'saved' | 'error'; message?: string }

interface AdministrationPanelProps {
  open: boolean;
  entries: readonly CVEntry[];
  categories: readonly string[];
  editedEntryIds: ReadonlySet<string>;
  onClose: () => void;
  persistenceMode: PersistenceUiMode;
  authEmail?: string;
  googleClientId?: string;
  saveFeedback: SaveFeedback;
  onGoogleCredential: (credential: string) => Promise<void>;
  onSignOut: () => void;
  onCreateCategory: (name: string) => Promise<void>;
  onSaveEntry: (entryId: string, draft: EntryEditDraft) => Promise<void>;
  onSetEntryStatus: (entryId: string, status: EntryStatus) => Promise<void>;
}

const PRECISION_LABELS: Record<DatePrecision, string> = {
  YEAR: 'Año',
  MONTH: 'Mes y año',
  DAY: 'Fecha completa',
};

function DateField({
  draft,
  onChange,
}: {
  draft: EntryEditDraft;
  onChange: (draft: EntryEditDraft) => void;
}) {
  const inputType = draft.datePrecision === 'YEAR'
    ? 'number'
    : draft.datePrecision === 'MONTH'
      ? 'month'
      : 'date';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block">
        <span className="block text-xs font-bold text-slate-600 mb-1">Precisión temporal</span>
        <select
          value={draft.datePrecision}
          onChange={event => onChange(changeDraftDatePrecision(draft, event.target.value as DatePrecision))}
          className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {(Object.keys(PRECISION_LABELS) as DatePrecision[]).map(precision => (
            <option key={precision} value={precision}>{PRECISION_LABELS[precision]}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="block text-xs font-bold text-slate-600 mb-1">Fecha de realización</span>
        <input
          type={inputType}
          min={draft.datePrecision === 'YEAR' ? 1000 : undefined}
          max={draft.datePrecision === 'YEAR' ? 9999 : undefined}
          step={draft.datePrecision === 'YEAR' ? 1 : undefined}
          value={draft.date}
          onChange={event => onChange({ ...draft, date: event.target.value })}
          className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>
    </div>
  );
}

export const AdministrationPanel: React.FC<AdministrationPanelProps> = ({
  open,
  entries,
  categories,
  editedEntryIds,
  persistenceMode,
  authEmail,
  googleClientId,
  saveFeedback,
  onGoogleCredential,
  onSignOut,
  onClose,
  onCreateCategory,
  onSaveEntry,
  onSetEntryStatus,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EntryEditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ManagedEntryFilter>('ACTIVOS');
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const visibleEntries = useMemo(
    () => filterEntriesByStatus(filterManagedEntries(entries, query), statusFilter),
    [entries, query, statusFilter],
  );

  const changeStatus = async (entry: CVEntry) => {
    const current = entry.status ?? 'ACTIVO';
    const target: EntryStatus = current === 'ARCHIVADO' ? 'ACTIVO' : 'ARCHIVADO';
    if (target === 'ARCHIVADO' && !window.confirm(`¿Archivar “${entry.TITULO}”? Dejará de aparecer en la unificación y en el PDF final.`)) return;
    setStatusError(null);
    setSubmitting(true);
    try {
      await onSetEntryStatus(entry.id, target);
      if (editingId === entry.id) cancelEdit();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'No se pudo cambiar el estado.');
    } finally { setSubmitting(false); }
  };

  const beginEdit = (entry: CVEntry) => {
    setEditingId(entry.id);
    setDraft(createEntryEditDraft(entry));
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(discardEntryEditDraft());
    setEditError(null);
  };

  const submitCategory = async (event: FormEvent) => {
    event.preventDefault();
    setCategoryError(null);
    try {
      setSubmitting(true);
      await onCreateCategory(newCategory);
      setNewCategory('');
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : 'No se pudo crear la categoría.');
    } finally { setSubmitting(false); }
  };

  const submitEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingId || !draft) return;
    setEditError(null);
    try {
      setSubmitting(true);
      await onSaveEntry(editingId, draft);
      cancelEdit();
    } catch (error) {
      setEditError(error instanceof AdministrationValidationError || error instanceof Error
        ? error.message
        : 'No se pudo aplicar el cambio.');
    } finally { setSubmitting(false); }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={event => {
        event.preventDefault();
        cancelEdit();
        onClose();
      }}
      onClose={() => {
        cancelEdit();
        if (open) onClose();
      }}
      aria-labelledby="administration-title"
      className="m-auto w-[min(1120px,calc(100%-2rem))] max-h-[calc(100vh-2rem)] p-0 rounded-2xl border border-slate-200 shadow-2xl backdrop:bg-slate-900/50"
    >
      <div className="bg-white text-slate-900 flex flex-col max-h-[calc(100vh-2rem)]">
        <header className="px-5 sm:px-7 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Administración segura</p>
            <h2 id="administration-title" className="text-2xl font-black text-slate-900">Administrar antecedentes</h2>
            <p className="text-sm text-slate-500 mt-1">{entries.length} antecedentes, incluidos los que no tienen comprobante.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelEdit();
              onClose();
            }}
            aria-label="Cerrar administración de antecedentes"
            className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={22} />
          </button>
        </header>

        <div className={`px-5 sm:px-7 py-4 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${persistenceMode === 'ready' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
          <div className="flex gap-3">
          <AlertTriangle size={20} className="shrink-0 mt-0.5" />
          <p className="text-sm">
            {persistenceMode === 'ready' && <><strong>Persistencia disponible.</strong> Iniciá sesión con una cuenta autorizada para guardar.</>}
            {persistenceMode === 'loading' && <><strong>Comprobando persistencia…</strong></>}
            {persistenceMode === 'migration-required' && <><strong>Migración pendiente.</strong> No se habilitan escrituras hasta asignar los UUID permanentes.</>}
            {persistenceMode === 'unavailable' && <><strong>Modo de solo lectura.</strong> La persistencia no está configurada o no responde; no se aplicarán cambios temporales engañosos.</>}
          </p>
          </div>
          <GoogleAuthControl clientId={googleClientId} email={authEmail} disabled={persistenceMode !== 'ready'} onCredential={credential => { void onGoogleCredential(credential).catch(() => undefined); }} onSignOut={onSignOut} />
        </div>

        {saveFeedback.state !== 'idle' && (
          <div role="status" className={`px-5 sm:px-7 py-2 text-xs font-bold border-b ${saveFeedback.state === 'error' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}>
            {saveFeedback.state === 'saving' ? 'Guardando…' : saveFeedback.message}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] min-h-0 flex-1">
          <section className="min-h-0 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="p-5 border-b border-slate-100">
              <label className="relative block">
                <span className="sr-only">Buscar por nombre, categoría o fecha</span>
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Buscar por nombre, categoría o fecha"
                  className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrar antecedentes por estado">
                {(['ACTIVOS', 'ARCHIVADOS', 'TODOS'] as ManagedEntryFilter[]).map(filter => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={statusFilter === filter}
                    onClick={() => setStatusFilter(filter)}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors ${statusFilter === filter ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-300'}`}
                  >
                    {filter === 'ACTIVOS' ? 'Activos' : filter === 'ARCHIVADOS' ? 'Archivados' : 'Todos'}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-400">{visibleEntries.length} resultados</p>
              {statusError && <p role="alert" className="mt-2 text-xs font-bold text-red-600">{statusError}</p>}
            </div>

            <div className="overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-2 min-h-[280px]">
              {visibleEntries.length === 0 ? (
                <p className="py-16 text-center text-sm text-slate-400">No hay antecedentes que coincidan con la búsqueda.</p>
              ) : visibleEntries.map(entry => {
                const hasPdf = entryHasPdf(entry);
                const isEditing = editingId === entry.id;
                const isArchived = (entry.status ?? 'ACTIVO') === 'ARCHIVADO';
                return (
                  <article
                    key={entry.id}
                    className={`p-4 rounded-xl border transition-colors ${isArchived ? 'bg-slate-50 border-slate-200' : isEditing ? 'border-indigo-300 bg-indigo-50/50' : 'border-slate-200 bg-white hover:border-indigo-200'}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 p-2 rounded-lg ${hasPdf ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                        {hasPdf ? <FileCheck2 size={17} /> : <FileX2 size={17} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-800 break-words">{entry.TITULO}</h3>
                          {editedEntryIds.has(entry.id) && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold uppercase">Editado</span>
                          )}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isArchived ? 'bg-slate-200 text-slate-600' : 'bg-emerald-100 text-emerald-700'}`}>
                            {isArchived ? 'Archivado' : 'Activo'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{entry.CATEGORIA} • {entry.FECHA || 'Sin fecha'}</p>
                        <p className={`mt-1 text-[10px] font-bold uppercase ${hasPdf ? 'text-emerald-600' : 'text-slate-400'}`}>
                          {hasPdf ? 'Con PDF' : 'Sin PDF'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => beginEdit(entry)}
                          disabled={submitting || isArchived}
                          aria-label={`Editar ${entry.TITULO}`}
                          className="p-2 rounded-lg text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <Edit2 size={17} />
                        </button>
                        <button
                          type="button"
                          onClick={() => { void changeStatus(entry); }}
                          disabled={submitting || persistenceMode !== 'ready' || !authEmail}
                          aria-label={`${isArchived ? 'Restaurar' : 'Archivar'} ${entry.TITULO}`}
                          title={isArchived ? 'Restaurar antecedente' : 'Archivar antecedente'}
                          className={`p-2 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed ${isArchived ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-400 hover:bg-amber-50 hover:text-amber-700'}`}
                        >
                          {isArchived ? <ArchiveRestore size={17} /> : <Archive size={17} />}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <aside className="p-5 sm:p-6 overflow-y-auto custom-scrollbar bg-slate-50">
            {draft && editingId ? (
              <form onSubmit={submitEdit} className="space-y-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Editar antecedente</p>
                  <h3 className="font-bold text-slate-800 mt-1">Cambios de esta sesión</h3>
                </div>

                <label className="block">
                  <span className="block text-xs font-bold text-slate-600 mb-1">Nombre visible</span>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={event => setDraft({ ...draft, title: event.target.value })}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </label>

                <label className="block">
                  <span className="block text-xs font-bold text-slate-600 mb-1">Categoría</span>
                  <select
                    value={draft.category}
                    onChange={event => setDraft({ ...draft, category: event.target.value })}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  >
                    {categories.map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>

                <DateField draft={draft} onChange={setDraft} />

                {editError && <p role="alert" className="text-xs font-bold text-red-600">{editError}</p>}

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={submitting || persistenceMode !== 'ready' || !authEmail}
                    className="px-3 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-500 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Check size={15} /> APLICAR
                  </button>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    className="px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-100"
                  >
                    CANCELAR
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Categorías</p>
                  <h3 className="font-bold text-slate-800 mt-1">Crear una categoría</h3>
                  <p className="text-xs text-slate-500 mt-1">Se agregará al final del orden académico y podrá reubicarse con los controles existentes.</p>
                </div>

                <form onSubmit={submitCategory} className="space-y-3">
                  <label className="block">
                    <span className="block text-xs font-bold text-slate-600 mb-1">Nombre de la categoría</span>
                    <input
                      type="text"
                      value={newCategory}
                      onChange={event => setNewCategory(event.target.value)}
                      placeholder="Ej.: Gestión académica"
                      className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>
                  {categoryError && <p role="alert" className="text-xs font-bold text-red-600">{categoryError}</p>}
                  <button
                    type="submit"
                    disabled={submitting || persistenceMode !== 'ready' || !authEmail}
                    className="w-full px-3 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-500 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus size={15} /> CREAR CATEGORÍA
                  </button>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <Calendar size={20} className="text-indigo-500 mb-2" />
                  <p className="text-xs font-bold text-slate-700">Edición con control de versión</p>
                  <p className="text-xs text-slate-500 mt-1">Elegí un antecedente de la lista para editarlo. Cancelar descarta el formulario; guardar requiere UUID permanente y una cuenta autorizada.</p>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </dialog>
  );
};
