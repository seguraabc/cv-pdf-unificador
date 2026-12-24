import React, { useState, useEffect, useMemo, useRef } from 'react';
import { fetchCVData } from './services/csvService';
import { mergePDFs, getDirectDownloadUrl, wrapWithProxy } from './services/pdfService';
import { clearCategoryOrder, loadCategoryOrder, saveCategoryOrder } from './services/categoryOrderService';
import { getMergeBuffersInOrder, sortDocumentFiles, SortCriteria, SortDirection } from './services/orderingService';
import { chronologicalDocumentIds, DocumentOrderByCategory, moveVisibleDocument, orderKey } from './services/documentOrderService';
import { addTemporaryCategory, applyEntryEdits, commitEntryEdit, EntryEditDraft, EntryEdits, isEntryActive } from './services/administrationService';
import { ACADEMIC_CATEGORY_HIERARCHY, moveCategoryInOrder, normalizeCategoryName, orderCategories } from './config/academicHierarchy';
import { CVEntry, AppState, DocumentFile, EntryStatus, ProcessingStatus } from './types';
import { AdministrationPanel } from './components/AdministrationPanel';
import { SaveFeedback, PersistenceUiMode } from './components/AdministrationPanel';
import {
  hydratePersistenceState,
  loadPersistenceBootstrap,
  sourceEntriesFromBootstrap,
  sendCategoryCreate,
  sendCategoryOrder,
  sendDocumentOrder,
  sendEntryUpdate,
  verifyGoogleSession,
} from './services/cvPersistenceService';
import {
  buildCategoryCreateCommand,
  buildCategoryOrderCommand,
  buildEntryUpdateCommand,
  buildEntryStatusCommand,
  buildDocumentOrderCommand,
  isPermanentUuid,
  PersistentCategory,
} from './services/persistenceContract';
import {
  Download,
  Layers,
  AlertCircle,
  CheckCircle2,
  Loader2,
  FileSearch,
  Database,
  RefreshCw,
  CheckSquare,
  Square,
  Files,
  SortAsc,
  SortDesc,
  Calendar,
  Type as TypeIcon,
  ListOrdered,
  RotateCcw,
  ShieldAlert,
  Check,
  ArrowUp,
  ArrowDown,
  XCircle,
  Edit2,
  PlusCircle,
  Table,
  Settings2,
} from 'lucide-react';

const SPECIAL_CATEGORIES = ['FORMACION DE POSGRADO', 'FORMACION DE GRADO'];

function entryDocuments(entry: CVEntry, entryIndex: number): DocumentFile[] {
  const documents: DocumentFile[] = [];
  if (entry['LINK A COMPROBANTE']) {
    documents.push({
      url: entry['LINK A COMPROBANTE'],
      label: SPECIAL_CATEGORIES.includes(normalizeCategoryName(entry.CATEGORIA)) ? `${entry.TITULO} (Tít.)` : entry.TITULO,
      id: entry.receiptDocumentId ?? `${entry.id}-tit`,
      originalIndex: entryIndex * 2,
      fecha: entry.FECHA || '',
      categoria: entry.CATEGORIA,
      entryUuid: entry.persistentId,
      entryId: entry.id,
      documentType: 'COMPROBANTE',
    });
  }
  if (SPECIAL_CATEGORIES.includes(normalizeCategoryName(entry.CATEGORIA)) && entry['LINK ANALITICO']) {
    documents.push({
      url: entry['LINK ANALITICO'],
      label: `${entry.TITULO} (Analit.)`,
      id: entry.analyticDocumentId ?? `${entry.id}-ana`,
      originalIndex: entryIndex * 2 + 1,
      fecha: entry.FECHA || '',
      categoria: entry.CATEGORIA,
      entryUuid: entry.persistentId,
      entryId: entry.id,
      documentType: 'ANALITICO',
    });
  }
  return documents;
}

const App: React.FC = () => {
  const [entries, setEntries] = useState<CVEntry[]>([]);
  const [appState, setAppState] = useState<AppState>(AppState.IDLE);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [processingList, setProcessingList] = useState<ProcessingStatus[]>([]);
  const [mergedPdfUrl, setMergedPdfUrl] = useState<string | null>(null);
  const [customFileName, setCustomFileName] = useState<string>('Mi_CV_Unificado');

  const [downloadedBuffers, setDownloadedBuffers] = useState<Record<string, ArrayBuffer>>({});
  const [subSelection, setSubSelection] = useState<Record<string, { titulo: boolean, analitico: boolean }>>({});
  const [excludedFileIds, setExcludedFileIds] = useState<Set<string>>(new Set());

  const [sortCriteria, setSortCriteria] = useState<SortCriteria>('academico');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [manualOrderIdsByCategory, setManualOrderIdsByCategory] = useState<DocumentOrderByCategory>({});
  const [documentOrderVersions, setDocumentOrderVersions] = useState<Record<string, number>>({});
  const [orderSaveFeedback, setOrderSaveFeedback] = useState<SaveFeedback>({ state: 'idle' });
  const [customCategoryOrder, setCustomCategoryOrder] = useState<string[] | null>(() => loadCategoryOrder());
  const [isReorderingCategories, setIsReorderingCategories] = useState(false);
  const [categoryOrderDraft, setCategoryOrderDraft] = useState<string[]>([]);
  const [entryEdits, setEntryEdits] = useState<EntryEdits>({});
  const [temporaryCategories, setTemporaryCategories] = useState<string[]>([]);
  const [isAdministrationOpen, setIsAdministrationOpen] = useState(false);
  const [persistentCategories, setPersistentCategories] = useState<PersistentCategory[]>([]);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [persistenceMode, setPersistenceMode] = useState<PersistenceUiMode>('loading');
  const [googleIdToken, setGoogleIdToken] = useState<string | null>(null);
  const [authEmail, setAuthEmail] = useState<string | undefined>();
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedback>({ state: 'idle' });

  const abortControllerRef = useRef<AbortController | null>(null);
  const isCancelledRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (mergedPdfUrl) URL.revokeObjectURL(mergedPdfUrl);
    };
  }, [mergedPdfUrl]);

  useEffect(() => {
    if (orderSaveFeedback.state !== 'saved') return;
    const timeout = window.setTimeout(() => setOrderSaveFeedback({ state: 'idle' }), 2500);
    return () => window.clearTimeout(timeout);
  }, [orderSaveFeedback]);

  const loadData = async () => {
    setAppState(AppState.LOADING_CSV);
    setError(null);
    try {
      let loadedEntries: CVEntry[];
      let loadedEdits: EntryEdits = {};
      try {
        const bootstrap = await loadPersistenceBootstrap();
        const sourceEntries = bootstrap.sourceEntries
          ? sourceEntriesFromBootstrap(bootstrap.sourceEntries)
          : await fetchCVData();
        const hydrated = hydratePersistenceState(sourceEntries, bootstrap);
        loadedEntries = hydrated.entries;
        loadedEdits = hydrated.edits;
        setPersistentCategories(hydrated.categories);
        setCatalogVersion(hydrated.catalogVersion);
        const categoryNameByUuid = new Map(hydrated.categories.map(category => [category.uuid, category.normalizedName]));
        const hydratedOrders: DocumentOrderByCategory = {};
        const hydratedVersions: Record<string, number> = {};
        (hydrated.documentOrders ?? []).forEach(order => {
          const categoryName = categoryNameByUuid.get(order.categoryUuid);
          if (categoryName) hydratedOrders[categoryName] = [...order.documentUuids];
          hydratedVersions[order.categoryUuid] = order.version;
        });
        setManualOrderIdsByCategory(hydratedOrders);
        setDocumentOrderVersions(hydratedVersions);
        setSortCriteria('academico');
        const persistedOrder = hydrated.categories
          .slice().sort((left, right) => left.academicOrder - right.academicOrder)
          .map(category => category.normalizedName);
        setCustomCategoryOrder(persistedOrder.length ? persistedOrder : loadCategoryOrder());
        setPersistenceMode(hydrated.migrationRequired ? 'migration-required' : 'ready');
        if (hydrated.warnings.length) console.warn('Avisos de persistencia:', hydrated.warnings.join(', '));
      } catch (persistenceError) {
        console.warn('Persistencia no disponible:', persistenceError instanceof Error ? persistenceError.message : 'Error desconocido');
        loadedEntries = await fetchCVData();
        setPersistentCategories([]);
        setCatalogVersion(0);
        setManualOrderIdsByCategory({});
        setDocumentOrderVersions({});
        setSortCriteria('academico');
        setCustomCategoryOrder(loadCategoryOrder());
        setPersistenceMode('unavailable');
      }
      setEntries(loadedEntries);
      setEntryEdits(loadedEdits);
      setTemporaryCategories([]);
      setIsAdministrationOpen(false);
      const initialSub: Record<string, { titulo: boolean, analitico: boolean }> = {};
      loadedEntries.forEach(entry => {
        const isSpecial = SPECIAL_CATEGORIES.includes(normalizeCategoryName(entry.CATEGORIA));
        if (isSpecial) {
          initialSub[entry.id] = { titulo: !!entry["LINK A COMPROBANTE"], analitico: !!entry["LINK ANALITICO"] };
        }
      });
      setSubSelection(initialSub);
      setAppState(AppState.READY);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al conectar con el CSV.');
      setAppState(AppState.ERROR);
    }
  };

  useEffect(() => { loadData(); }, []);

  const effectiveEntries = useMemo(
    () => applyEntryEdits(entries, entryEdits),
    [entries, entryEdits],
  );

  const sourceCategories = useMemo(() => {
    const seen = new Set<string>();
    return entries
      .map(entry => entry.CATEGORIA)
      .filter(category => {
        const normalized = normalizeCategoryName(category);
        if (!normalized || seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
  }, [entries]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    return [...sourceCategories, ...effectiveEntries.map(entry => entry.CATEGORIA), ...persistentCategories.map(category => category.name), ...temporaryCategories]
      .filter(category => {
        const normalized = normalizeCategoryName(category);
        if (!normalized || seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
  }, [sourceCategories, effectiveEntries, persistentCategories, temporaryCategories]);

  const orderedCategories = useMemo(
    () => orderCategories(categories, customCategoryOrder ?? ACADEMIC_CATEGORY_HIERARCHY),
    [categories, customCategoryOrder],
  );

  const invalidateMergedPdf = () => {
    if (mergedPdfUrl) {
      URL.revokeObjectURL(mergedPdfUrl);
      setMergedPdfUrl(null);
    }
  };

  const startCategoryReorder = () => {
    setCategoryOrderDraft(orderedCategories);
    setIsReorderingCategories(true);
  };

  const cancelCategoryReorder = () => {
    setCategoryOrderDraft([]);
    setIsReorderingCategories(false);
  };

  const requireAuthorizedPersistence = () => {
    if (persistenceMode !== 'ready') throw new Error('La persistencia no está lista o la migración de UUID está pendiente.');
    if (!googleIdToken || !authEmail) throw new Error('Iniciá sesión con una cuenta de Google autorizada.');
    return googleIdToken;
  };

  const persistCategoryOrder = async (order: readonly string[]) => {
    const token = requireAuthorizedPersistence();
    const uuidByName = new Map(persistentCategories.map(category => [category.normalizedName, category.uuid]));
    const categoryUuids = order.map(category => uuidByName.get(normalizeCategoryName(category)));
    if (categoryUuids.some(uuid => !uuid)) throw new Error('El catálogo contiene una categoría sin UUID permanente. Recargá los datos.');
    setSaveFeedback({ state: 'saving' });
    try {
      const command = buildCategoryOrderCommand(categoryUuids as string[], crypto.randomUUID(), catalogVersion);
      const response = await sendCategoryOrder(command, token);
      setCatalogVersion(response.data.catalogVersion);
      setSaveFeedback({ state: 'saved', message: 'Orden académico guardado para todos los dispositivos.' });
    } catch (reason) {
      setSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo guardar el orden.' });
      throw reason;
    }
  };

  const confirmCategoryOrder = async () => {
    const normalizedOrder = categoryOrderDraft.map(normalizeCategoryName);
    try {
      await persistCategoryOrder(categoryOrderDraft);
      saveCategoryOrder(categoryOrderDraft);
      setCustomCategoryOrder(normalizedOrder);
      setPersistentCategories(current => current.map(category => ({ ...category, academicOrder: normalizedOrder.indexOf(category.normalizedName) })));
      setIsReorderingCategories(false);
      if (sortCriteria === 'academico') invalidateMergedPdf();
    } catch { /* El mensaje queda visible y el borrador se conserva. */ }
  };

  const resetCategoryOrder = async () => {
    const resetOrder = orderCategories(categories);
    try {
      await persistCategoryOrder(resetOrder);
      clearCategoryOrder();
      setCustomCategoryOrder(resetOrder.map(normalizeCategoryName));
      setCategoryOrderDraft(resetOrder);
      setPersistentCategories(current => current.map(category => ({ ...category, academicOrder: resetOrder.findIndex(name => normalizeCategoryName(name) === category.normalizedName) })));
      setIsReorderingCategories(false);
      if (sortCriteria === 'academico') invalidateMergedPdf();
    } catch { /* El mensaje queda visible y no se aplica un orden parcial. */ }
  };

  const changeSortCriteria = (criteria: SortCriteria) => {
    if (appState === AppState.PROCESSING_PDFS) return;
    setSortCriteria(criteria);
    invalidateMergedPdf();
  };

  const changeSortDirection = (direction: SortDirection) => {
    if (appState === AppState.PROCESSING_PDFS || sortCriteria === 'academico' || sortCriteria === 'manual') return;
    setSortDirection(direction);
    invalidateMergedPdf();
  };

  const selectAllCategories = () => {
    if (selectedCategories.length === orderedCategories.length) {
      setSelectedCategories([]);
    } else {
      setSelectedCategories([...orderedCategories]);
    }
    setDownloadedBuffers({});
    setProcessingList([]);
    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
    setExcludedFileIds(new Set());
  };

  const createPersistentCategory = async (name: string) => {
    const token = requireAuthorizedPersistence();
    const catalog = addTemporaryCategory(categories, name);
    const createdCategory = catalog[catalog.length - 1];
    const entityUuid = crypto.randomUUID();
    setSaveFeedback({ state: 'saving' });
    try {
      const command = buildCategoryCreateCommand(entityUuid, crypto.randomUUID(), createdCategory, categories.length);
      const response = await sendCategoryCreate(command, token);
      setPersistentCategories(current => [...current, response.data.category]);
      setCatalogVersion(response.data.catalogVersion);
      setCustomCategoryOrder(current => [...(current ?? orderedCategories.map(normalizeCategoryName)), response.data.category.normalizedName]);
      setSaveFeedback({ state: 'saved', message: 'Categoría guardada y sincronización con Google Forms solicitada.' });
    } catch (reason) {
      setSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo guardar la categoría.' });
      throw reason;
    }
  };

  const savePersistentEntryEdit = async (entryId: string, draft: EntryEditDraft) => {
    const token = requireAuthorizedPersistence();
    const entry = entries.find(item => item.id === entryId);
    if (!entry) throw new Error('No se encontró el antecedente.');
    const nextEdits = commitEntryEdit(entryEdits, entryId, draft, categories);
    const patch = nextEdits[entryId];
    setSaveFeedback({ state: 'saving' });
    try {
      const command = buildEntryUpdateCommand(entry, patch, crypto.randomUUID(), entry.version ?? 0);
      const response = await sendEntryUpdate(command, token);
      setEntryEdits(nextEdits);
      setEntries(current => current.map(item => item.id === entryId ? { ...item, version: response.data.version } : item));
      setSaveFeedback({ state: 'saved', message: 'Antecedente guardado en el historial de Ediciones.' });
      invalidateMergedPdf();
    } catch (reason) {
      setSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo guardar el antecedente.' });
      throw reason;
    }
  };

  const setPersistentEntryStatus = async (entryId: string, status: EntryStatus) => {
    const token = requireAuthorizedPersistence();
    const entry = effectiveEntries.find(item => item.id === entryId);
    if (!entry) throw new Error('No se encontró el antecedente.');
    setSaveFeedback({ state: 'saving' });
    try {
      const command = buildEntryStatusCommand(entry, status, crypto.randomUUID(), entry.version ?? 0);
      const response = await sendEntryUpdate(command, token);
      setEntries(current => current.map(item => item.id === entryId
        ? { ...item, status, version: response.data.version }
        : item));
      setSaveFeedback({
        state: 'saved',
        message: status === 'ARCHIVADO'
          ? 'Antecedente archivado y excluido de la unificación.'
          : 'Antecedente restaurado y disponible para la unificación.',
      });
      invalidateMergedPdf();
    } catch (reason) {
      setSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo cambiar el estado.' });
      throw reason;
    }
  };

  const handleGoogleCredential = async (credential: string) => {
    setSaveFeedback({ state: 'saving' });
    try {
      const session = await verifyGoogleSession(credential);
      setGoogleIdToken(credential);
      setAuthEmail(session.email);
      setSaveFeedback({ state: 'saved', message: 'Sesión autorizada. El token se conserva solo en memoria.' });
    } catch (reason) {
      setGoogleIdToken(null); setAuthEmail(undefined);
      setSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'La cuenta no está autorizada.' });
      throw reason;
    }
  };

  const allDocumentFiles = useMemo(
    () => effectiveEntries.flatMap((entry, entryIndex) => entryDocuments(entry, entryIndex)),
    [effectiveEntries],
  );

  const rawFiles = useMemo(() => {
    if (selectedCategories.length === 0) return [];
    const activeEntryIds = new Set(effectiveEntries.filter(isEntryActive).map(entry => entry.id));
    return allDocumentFiles.filter(file => {
      if (!activeEntryIds.has(file.entryId)) return false;
      if (!selectedCategories.includes(file.categoria)) return false;
      if (!SPECIAL_CATEGORIES.includes(normalizeCategoryName(file.categoria))) return true;
      const entry = effectiveEntries.find(item => item.id === file.entryId);
      const selection = entry ? subSelection[entry.id] : undefined;
      return file.documentType === 'COMPROBANTE' ? Boolean(selection?.titulo) : Boolean(selection?.analitico);
    });
  }, [allDocumentFiles, effectiveEntries, selectedCategories, subSelection]);

  const filesToDownload = useMemo(() => {
    return sortDocumentFiles({
      files: rawFiles,
      criteria: sortCriteria,
      direction: sortDirection,
      categoryOrder: orderedCategories,
      manualOrderIdsByCategory,
    });
  }, [rawFiles, sortCriteria, sortDirection, orderedCategories, manualOrderIdsByCategory]);

  const persistDocumentOrder = async (category: string, documentUuids: readonly string[]) => {
    const token = requireAuthorizedPersistence();
    const normalizedCategory = orderKey(category);
    const persistentCategory = persistentCategories.find(item => item.normalizedName === normalizedCategory);
    if (!persistentCategory) throw new Error('La categoría no tiene un UUID permanente. Actualizá los datos.');
    if (!documentUuids.every(isPermanentUuid)) throw new Error('Hay PDF sin UUID permanente. Ejecutá la sincronización de Apps Script y actualizá los datos.');
    const command = buildDocumentOrderCommand(
      persistentCategory.uuid,
      documentUuids,
      crypto.randomUUID(),
      documentOrderVersions[persistentCategory.uuid] ?? 0,
    );
    const response = await sendDocumentOrder(command, token);
    setDocumentOrderVersions(current => ({ ...current, [persistentCategory.uuid]: response.data.version }));
  };

  const moveFile = async (id: string, direction: 'up' | 'down') => {
    if (orderSaveFeedback.state === 'saving') return;
    const file = filesToDownload.find(item => item.id === id);
    if (!file) return;
    const category = orderKey(file.categoria);
    const visibleOrderIds = filesToDownload.filter(item => orderKey(item.categoria) === category).map(item => item.id);
    const allDocumentIds = chronologicalDocumentIds(allDocumentFiles.filter(item => orderKey(item.categoria) === category));
    const previousOrder = manualOrderIdsByCategory[category] ?? [];
    const nextOrder = moveVisibleDocument({
      savedOrderIds: previousOrder,
      visibleOrderIds,
      allDocumentIds,
      documentId: id,
      direction,
    });
    if (!nextOrder) return;

    setManualOrderIdsByCategory(current => ({ ...current, [category]: nextOrder }));
    setSortCriteria('academico');
    setOrderSaveFeedback({ state: 'saving' });
    invalidateMergedPdf();
    try {
      await persistDocumentOrder(file.categoria, nextOrder);
      setOrderSaveFeedback({ state: 'saved', message: `Orden de ${file.categoria} guardado.` });
    } catch (reason) {
      setManualOrderIdsByCategory(current => ({ ...current, [category]: [...previousOrder] }));
      setOrderSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo guardar el orden.' });
    }
  };

  const resetSelectedCategoryOrders = async () => {
    if (orderSaveFeedback.state === 'saving') return;
    const categoriesToReset = selectedCategories.filter(category => (
      allDocumentFiles.some(file => orderKey(file.categoria) === orderKey(category))
    ));
    if (!categoriesToReset.length) return;
    const previousOrders = manualOrderIdsByCategory;
    const nextOrders = { ...previousOrders };
    categoriesToReset.forEach(category => {
      nextOrders[orderKey(category)] = chronologicalDocumentIds(
        allDocumentFiles.filter(file => orderKey(file.categoria) === orderKey(category)),
      );
    });
    setManualOrderIdsByCategory(nextOrders);
    setSortCriteria('academico');
    setOrderSaveFeedback({ state: 'saving' });
    invalidateMergedPdf();
    let savedCategories = 0;
    try {
      for (const category of categoriesToReset) {
        await persistDocumentOrder(category, nextOrders[orderKey(category)]);
        savedCategories += 1;
      }
      setOrderSaveFeedback({ state: 'saved', message: categoriesToReset.length === 1
        ? `Orden cronológico de ${categoriesToReset[0]} restaurado.`
        : 'Órdenes cronológicos restaurados.' });
    } catch (reason) {
      if (savedCategories > 0) await loadData();
      else setManualOrderIdsByCategory(previousOrders);
      setOrderSaveFeedback({ state: 'error', message: reason instanceof Error ? reason.message : 'No se pudo restablecer el orden.' });
    }
  };

  const toggleFileSelection = (id: string) => {
    setExcludedFileIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
  };

  const selectAllFiles = () => {
    if (excludedFileIds.size > 0) {
      setExcludedFileIds(new Set());
    } else {
      const allIds = filesToDownload.map(f => f.id);
      setExcludedFileIds(new Set(allIds));
    }
    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
  };

  const downloadSingleFile = async (file: DocumentFile) => {
    const directUrl = getDirectDownloadUrl(file.url);
    const proxiedUrl = wrapWithProxy(directUrl);

    setProcessingList(prev => {
      return prev.map(item => item.id === file.id ? { ...item, status: 'downloading' } : item);
    });

    try {
      abortControllerRef.current = new AbortController();
      const response = await fetch(proxiedUrl, { signal: abortControllerRef.current.signal });

      if (!response.ok) throw new Error(`Error HTTP: ${response.status}`);

      const buffer = await response.arrayBuffer();
      const header = new Uint8Array(buffer.slice(0, 4));
      const isPdf = header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46;

      if (!isPdf) throw new Error('El archivo no es un PDF válido.');

      setDownloadedBuffers(prev => ({ ...prev, [file.id]: buffer }));
      setProcessingList(prev => {
        return prev.map(item => item.id === file.id ? { ...item, status: 'success', error: undefined } : item);
      });
      return true;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        setProcessingList(prev => {
          return prev.map(item => item.id === file.id ? { ...item, status: 'pending', error: undefined } : item);
        });
        return false;
      }

      let msg = err instanceof Error ? err.message : String(err);
      setProcessingList(prev => {
        return prev.map(item => item.id === file.id ? { ...item, status: 'error', error: msg } : item);
      });
      return false;
    }
  };

  const cancelProcess = () => {
    isCancelledRef.current = true;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setAppState(AppState.READY);
  };

  const handleProcessAll = async (onlyFailed = false) => {
    setAppState(AppState.PROCESSING_PDFS);
    isCancelledRef.current = false;

    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
    setError(null);

    const previousStatus = new Map(processingList.map(item => [item.id, item]));
    const currentList: ProcessingStatus[] = filesToDownload.map(file => {
      const previous = previousStatus.get(file.id);
      return {
        id: file.id,
        url: file.url,
        titulo: file.label,
        status: downloadedBuffers[file.id] ? 'success' : (onlyFailed && previous ? previous.status : 'pending'),
        error: onlyFailed ? previous?.error : undefined,
      };
    });

    setProcessingList(currentList);

    for (let i = 0; i < filesToDownload.length; i++) {
      if (isCancelledRef.current) break;

      const file = filesToDownload[i];
      if (excludedFileIds.has(file.id)) continue;

      const status = currentList.find(item => item.id === file.id)?.status ?? 'pending';
      if (status === 'success') continue;
      if (onlyFailed && status !== 'error' && status !== 'pending') continue;

      await downloadSingleFile(file);

      if (!isCancelledRef.current) {
        await new Promise(r => setTimeout(r, 800));
      }
    }

    if (!isCancelledRef.current) {
      setAppState(AppState.READY);
    }
  };

  const handleFinalMerge = async () => {
    setAppState(AppState.PROCESSING_PDFS);
    try {
      const pdfBuffers = getMergeBuffersInOrder(filesToDownload, excludedFileIds, downloadedBuffers);

      if (pdfBuffers.length === 0) throw new Error('No hay archivos para unir.');
      const merged = await mergePDFs(pdfBuffers);

      if (mergedPdfUrl) URL.revokeObjectURL(mergedPdfUrl);
      setMergedPdfUrl(URL.createObjectURL(new Blob([merged as any], { type: 'application/pdf' })));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error desconocido al unir PDFs');
    } finally {
      setAppState(AppState.READY);
    }
  };

  const selectedFilesCount = filesToDownload.filter(f => !excludedFileIds.has(f.id)).length;
  const hasErrors = processingList.some(p => p.status === 'error' && !excludedFileIds.has(p.id));
  const allSelectedSuccess = filesToDownload.length > 0 &&
    filesToDownload.every(f => excludedFileIds.has(f.id) || downloadedBuffers[f.id]);

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 font-sans text-slate-900 flex flex-col">
      <div className="max-w-5xl mx-auto flex-grow w-full">
        <header className="text-center mb-10">
          <div className="inline-flex p-3 bg-indigo-600 rounded-2xl shadow-lg mb-4 text-white">
            <Layers size={32} />
          </div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight">CV PDF Unificador</h1>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <aside className="lg:col-span-4 space-y-6">

            {/* BOTONES DE ADMINISTRACIÓN EXTERNA */}
            <div className="space-y-3">
              <a
                href="https://docs.google.com/forms/d/e/1FAIpQLSciM5uuLsWSopMHthPrkrJoTzy_1Ti9R9c1eUScbAfIVVwaWQ/viewform?usp=header"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-4 bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold rounded-2xl hover:from-violet-500 hover:to-fuchsia-500 shadow-md flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <PlusCircle size={20} /> AGREGAR COMPROBANTE
              </a>

              <a
                href="https://docs.google.com/spreadsheets/d/1CdTQcmBTTBqGKp2xLrW_1Lub8z7Jimu88kvXwbRuOCs/edit?gid=1188406654#gid=1188406654"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 shadow-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Table size={18} className="text-blue-600" /> EDITAR BASE DE DATOS
              </a>

              <button
                type="button"
                onClick={() => setIsAdministrationOpen(true)}
                disabled={appState === AppState.LOADING_CSV || appState === AppState.PROCESSING_PDFS || entries.length === 0}
                className="w-full py-3 bg-white border border-indigo-200 text-indigo-700 font-bold rounded-xl hover:bg-indigo-50 shadow-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Settings2 size={18} /> ADMINISTRAR ANTECEDENTES
              </button>
            </div>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-bold text-slate-800 flex items-center gap-2 text-sm uppercase tracking-wider">
                  <Database size={16} className="text-indigo-600" /> Categorías
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={isReorderingCategories ? cancelCategoryReorder : startCategoryReorder}
                    disabled={appState === AppState.LOADING_CSV || appState === AppState.PROCESSING_PDFS || categories.length === 0}
                    aria-pressed={isReorderingCategories}
                    aria-label={isReorderingCategories ? 'Cancelar reorganización de categorías' : 'Reorganizar categorías'}
                    title={isReorderingCategories ? 'Cancelar reorganización' : 'Reorganizar categorías'}
                    className={`p-1.5 rounded-lg transition-colors ${isReorderingCategories ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:bg-slate-100'} disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    <ListOrdered size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={loadData}
                    disabled={appState === AppState.LOADING_CSV || appState === AppState.PROCESSING_PDFS}
                    aria-label="Actualizar datos"
                    title="Actualizar datos"
                    className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RefreshCw size={16} className={appState === AppState.LOADING_CSV ? 'animate-spin' : ''} />
                  </button>
                </div>
              </div>

              {appState === AppState.LOADING_CSV ? (
                <div className="py-10 text-center"><Loader2 className="mx-auto animate-spin text-indigo-500 mb-2" /></div>
              ) : appState === AppState.ERROR ? (
                <div className="p-4 bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs font-bold text-center">
                  <AlertCircle size={24} className="mx-auto mb-2 text-red-500" />
                  {error}
                </div>
              ) : (
                <div className="space-y-3">
                  {!isReorderingCategories && (
                    <button
                      type="button"
                      onClick={selectAllCategories}
                      disabled={appState === AppState.PROCESSING_PDFS}
                      className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-600 transition-all border border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <span>{selectedCategories.length === orderedCategories.length ? 'DESMARCAR TODAS' : 'SELECCIONAR TODAS'}</span>
                      {selectedCategories.length === orderedCategories.length ? <CheckSquare size={16} className="text-indigo-600" /> : <Square size={16} className="text-slate-400" />}
                    </button>
                  )}

                  <div className="max-h-[350px] overflow-y-auto pr-2 custom-scrollbar space-y-1">
                    {(isReorderingCategories ? categoryOrderDraft : orderedCategories).map((cat, index, visibleCategories) => (
                      isReorderingCategories ? (
                        <div key={cat} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                          <span className="w-5 text-center text-[10px] font-bold text-slate-400">{index + 1}</span>
                          <span className="text-sm font-medium text-slate-700 truncate flex-1">{cat}</span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setCategoryOrderDraft(current => moveCategoryInOrder(current, cat, 'up'))}
                              disabled={index === 0 || appState === AppState.PROCESSING_PDFS}
                              aria-label={`Subir ${cat}`}
                              title={`Subir ${cat}`}
                              className="p-1 rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:text-slate-200 disabled:cursor-not-allowed"
                            >
                              <ArrowUp size={14} strokeWidth={3} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setCategoryOrderDraft(current => moveCategoryInOrder(current, cat, 'down'))}
                              disabled={index === visibleCategories.length - 1 || appState === AppState.PROCESSING_PDFS}
                              aria-label={`Bajar ${cat}`}
                              title={`Bajar ${cat}`}
                              className="p-1 rounded text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:text-slate-200 disabled:cursor-not-allowed"
                            >
                              <ArrowDown size={14} strokeWidth={3} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label key={cat} className={`flex items-center gap-3 p-2.5 rounded-xl transition-all border ${appState === AppState.PROCESSING_PDFS ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${selectedCategories.includes(cat) ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-transparent hover:bg-slate-50'}`}>
                          <input type="checkbox" className="sr-only" disabled={appState === AppState.PROCESSING_PDFS} checked={selectedCategories.includes(cat)} onChange={() => {
                            setSelectedCategories(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]);
                            setDownloadedBuffers({}); setProcessingList([]);
                            invalidateMergedPdf();
                            setExcludedFileIds(new Set());
                          }} />
                          <div className={`w-5 h-5 rounded flex items-center justify-center border transition-all ${selectedCategories.includes(cat) ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>
                            {selectedCategories.includes(cat) && <CheckSquare size={14} />}
                          </div>
                          <span className="text-sm font-medium truncate">{cat}</span>
                        </label>
                      )
                    ))}
                  </div>

                  {isReorderingCategories && (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <p className="text-[10px] leading-relaxed text-slate-400">
                        {temporaryCategories.length > 0
                          ? 'Las categorías nuevas y su ubicación duran solo esta sesión.'
                          : 'Orden guardado provisionalmente en este navegador.'}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => { void confirmCategoryOrder(); }}
                          disabled={appState === AppState.PROCESSING_PDFS}
                          className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-500 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Check size={14} /> CONFIRMAR
                        </button>
                        <button
                          type="button"
                          onClick={() => { void resetCategoryOrder(); }}
                          disabled={appState === AppState.PROCESSING_PDFS}
                          className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw size={14} /> RESTABLECER
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {selectedFilesCount > 0 && (
              <div className="space-y-3">
                {appState === AppState.PROCESSING_PDFS ? (
                  <button onClick={cancelProcess} className="w-full py-4 bg-red-600 text-white font-bold rounded-2xl hover:bg-red-500 shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                    <XCircle size={20} /> CANCELAR DESCARGA
                  </button>
                ) : (
                  <button onClick={() => handleProcessAll(hasErrors)} className="w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-500 shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                    {hasErrors ? <RotateCcw size={20} /> : <Download size={20} />}
                    {hasErrors ? 'Reintentar Fallidos' : `Descargar ${selectedFilesCount} archivos`}
                  </button>
                )}

                {allSelectedSuccess && selectedFilesCount > 0 && appState !== AppState.PROCESSING_PDFS && (
                  <button onClick={handleFinalMerge} className="w-full py-4 bg-slate-900 text-white font-bold rounded-2xl hover:bg-slate-800 shadow-lg flex items-center justify-center gap-2 transition-all active:scale-[0.98]">
                    <Layers size={20} /> Generar PDF Final
                  </button>
                )}

                {mergedPdfUrl && appState !== AppState.PROCESSING_PDFS && (
                  <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 shadow-sm space-y-3 animate-bounce-subtle">
                    <div>
                      <label className="text-xs font-bold text-emerald-800 flex items-center gap-1 mb-1">
                        <Edit2 size={12} /> NOMBRE DEL ARCHIVO
                      </label>
                      <input
                        type="text"
                        value={customFileName}
                        onChange={(e) => setCustomFileName(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 text-emerald-900"
                        placeholder="Ej: CV_Juan_Perez"
                      />
                    </div>
                    <a href={mergedPdfUrl} download={customFileName.endsWith('.pdf') ? customFileName : `${customFileName}.pdf`} className="w-full py-3 bg-emerald-600 text-white font-bold rounded-xl hover:bg-emerald-500 flex items-center justify-center gap-2 transition-all">
                      <Download size={20} /> GUARDAR PDF
                    </a>
                  </div>
                )}
              </div>
            )}
          </aside>

          <main className="lg:col-span-8">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm min-h-[500px] flex flex-col overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-4 justify-between items-center">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => changeSortCriteria('academico')}
                    aria-pressed={sortCriteria === 'academico'}
                    disabled={appState === AppState.PROCESSING_PDFS}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${sortCriteria === 'academico' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <Layers size={14} /> ACADÉMICO
                  </button>
                  <button
                    type="button"
                    onClick={() => { void resetSelectedCategoryOrders(); }}
                    disabled={appState === AppState.PROCESSING_PDFS || orderSaveFeedback.state === 'saving' || selectedCategories.length === 0}
                    title="Restablecer el orden cronológico dentro de las categorías seleccionadas"
                    className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 bg-white text-slate-500 border border-slate-200 hover:border-indigo-300 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw size={14} /> RESTABLECER
                  </button>
                  <button
                    type="button"
                    onClick={() => changeSortCriteria('original')}
                    aria-pressed={sortCriteria === 'original'}
                    disabled={appState === AppState.PROCESSING_PDFS}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${sortCriteria === 'original' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <ListOrdered size={14} /> ORDEN CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => changeSortCriteria('fecha')}
                    aria-pressed={sortCriteria === 'fecha'}
                    disabled={appState === AppState.PROCESSING_PDFS}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${sortCriteria === 'fecha' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <Calendar size={14} /> FECHA
                  </button>
                  <button
                    type="button"
                    onClick={() => changeSortCriteria('titulo')}
                    aria-pressed={sortCriteria === 'titulo'}
                    disabled={appState === AppState.PROCESSING_PDFS}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${sortCriteria === 'titulo' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <TypeIcon size={14} /> TÍTULO
                  </button>
                </div>

                <div className="flex gap-2 items-center">
                  <button
                    onClick={selectAllFiles}
                    title={excludedFileIds.size > 0 ? "Seleccionar todos los archivos" : "Desmarcar todos los archivos"}
                    className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-indigo-600 hover:border-indigo-300 transition-all shadow-sm"
                  >
                    {excludedFileIds.size > 0 ? <Square size={16} /> : <CheckSquare size={16} className="text-indigo-600" />}
                  </button>
                  <div className="w-px h-6 bg-slate-200 mx-1"></div>
                  <div className="flex bg-white rounded-lg border border-slate-200 p-1 shadow-sm">
                    <button
                      type="button"
                      onClick={() => changeSortDirection('asc')}
                      disabled={sortCriteria === 'academico' || sortCriteria === 'manual' || appState === AppState.PROCESSING_PDFS}
                      aria-label="Orden ascendente"
                      title={sortCriteria === 'academico' ? 'El orden académico prioriza el orden personalizado y usa la fecha para documentos nuevos' : 'Orden ascendente'}
                      className={`p-1.5 rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${sortDirection === 'asc' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                      <SortAsc size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => changeSortDirection('desc')}
                      disabled={sortCriteria === 'academico' || sortCriteria === 'manual' || appState === AppState.PROCESSING_PDFS}
                      aria-label="Orden descendente"
                      title={sortCriteria === 'academico' ? 'El orden académico prioriza el orden personalizado y usa la fecha para documentos nuevos' : 'Orden descendente'}
                      className={`p-1.5 rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${sortDirection === 'desc' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                      <SortDesc size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {orderSaveFeedback.state !== 'idle' && (
                <div
                  role={orderSaveFeedback.state === 'error' ? 'alert' : 'status'}
                  aria-live={orderSaveFeedback.state === 'error' ? 'assertive' : 'polite'}
                  className={`px-6 py-2 border-b text-xs font-bold ${orderSaveFeedback.state === 'error'
                    ? 'bg-red-50 text-red-700 border-red-100'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}
                >
                  {orderSaveFeedback.state === 'saving' ? 'Guardando orden…' : orderSaveFeedback.message}
                </div>
              )}

              <div className="p-6 flex-1 overflow-y-auto custom-scrollbar">
                {filesToDownload.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-300 py-20">
                    <FileSearch size={64} strokeWidth={1} className="mb-4 text-slate-200" />
                    <p className="font-medium">Selecciona categorías para ver los archivos</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filesToDownload.map((file, idx) => {
                      const proc = processingList.find(p => p.id === file.id);
                      const isDownloaded = !!downloadedBuffers[file.id];
                      const status = isDownloaded ? 'success' : (proc?.status || 'pending');
                      const isExcluded = excludedFileIds.has(file.id);
                      const categoryFiles = filesToDownload.filter(item => orderKey(item.categoria) === orderKey(file.categoria));
                      const categoryIndex = categoryFiles.findIndex(item => item.id === file.id);
                      const orderIsSaving = orderSaveFeedback.state === 'saving';

                      return (
                        <div
                          key={file.id}
                          onClick={() => appState !== AppState.PROCESSING_PDFS && toggleFileSelection(file.id)}
                          className={`p-3 rounded-xl border flex items-center justify-between transition-all group ${isExcluded
                            ? 'opacity-40 grayscale-[0.5] border-slate-200 bg-slate-50'
                            : status === 'success'
                              ? 'bg-emerald-50/50 border-emerald-100'
                              : status === 'error'
                                ? 'bg-red-50 border-red-100'
                                : 'bg-white border-slate-100 shadow-sm hover:border-indigo-200'
                            } ${appState !== AppState.PROCESSING_PDFS ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <div className="flex items-center gap-3 overflow-hidden flex-grow">
                            <div className="flex flex-col gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); void moveFile(file.id, 'up'); }}
                                disabled={categoryIndex === 0 || appState === AppState.PROCESSING_PDFS || orderIsSaving}
                                aria-label={`Subir ${file.label} dentro de ${file.categoria}`}
                                title={`Subir dentro de ${file.categoria}`}
                                className={`p-1 min-w-6 min-h-6 rounded transition-colors ${categoryIndex === 0 || appState === AppState.PROCESSING_PDFS || orderIsSaving ? 'text-slate-200 cursor-not-allowed' : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'}`}
                              >
                                <ArrowUp size={14} strokeWidth={3} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); void moveFile(file.id, 'down'); }}
                                disabled={categoryIndex === categoryFiles.length - 1 || appState === AppState.PROCESSING_PDFS || orderIsSaving}
                                aria-label={`Bajar ${file.label} dentro de ${file.categoria}`}
                                title={`Bajar dentro de ${file.categoria}`}
                                className={`p-1 min-w-6 min-h-6 rounded transition-colors ${categoryIndex === categoryFiles.length - 1 || appState === AppState.PROCESSING_PDFS || orderIsSaving ? 'text-slate-200 cursor-not-allowed' : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'}`}
                              >
                                <ArrowDown size={14} strokeWidth={3} />
                              </button>
                            </div>

                            <div className={`w-5 h-5 rounded border flex items-center justify-center transition-all shrink-0 ${isExcluded ? 'border-slate-300 bg-white' : 'bg-indigo-600 border-indigo-600 text-white'}`}>
                              {!isExcluded && <Check size={14} strokeWidth={3} />}
                            </div>

                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${isExcluded ? 'bg-slate-200 text-slate-400' : status === 'success' ? 'bg-emerald-600 text-white' : status === 'error' ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                              {idx + 1}
                            </div>

                            <div className="truncate pl-1">
                              <p className={`text-sm font-bold truncate transition-colors ${isExcluded ? 'text-slate-400' : 'text-slate-700'}`}>{file.label}</p>

                              <p className={`text-[10px] font-medium truncate mb-0.5 ${isExcluded ? 'text-slate-400' : 'text-slate-500'}`}>
                                {file.fecha || 'S/F'} • {file.categoria}
                              </p>

                              <p className={`text-[10px] font-bold uppercase ${isExcluded ? 'text-slate-400' : status === 'success' ? 'text-emerald-600' : status === 'error' ? 'text-red-600' : 'text-slate-400'}`}>
                                {isExcluded ? 'Excluido' : status === 'downloading' ? 'Descargando...' : status === 'success' ? 'Listo' : status === 'error' ? proc?.error : 'Pendiente'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pl-2">
                            {status === 'error' && !isExcluded && (
                              <button
                                onClick={(e) => { e.stopPropagation(); downloadSingleFile(file); }}
                                aria-label={`Reintentar ${file.label}`}
                                title={`Reintentar ${file.label}`}
                                className="p-2 text-red-600 hover:bg-red-100 rounded-lg transition-colors"
                              >
                                <RotateCcw size={16} />
                              </button>
                            )}
                            {status === 'success' && !isExcluded && <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {hasErrors && (
              <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl flex gap-3 text-amber-800 text-xs shadow-sm">
                <ShieldAlert size={18} className="shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">¿Problemas con los archivos marcados?</p>
                  <p className="mt-1">Asegúrate de que en Google Drive el archivo esté configurado como <strong>"Cualquier persona con el enlace"</strong>. Si es privado, el sistema no puede acceder.</p>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      <footer className="mt-12 mb-6 text-center">
        <p className="text-slate-400 text-sm font-medium">
          Desarrollado por <span className="text-indigo-600 font-bold">S.Segura-2026</span> con ❤️ para <span className="text-indigo-600 font-bold">Cintia</span>
        </p>
      </footer>

      <AdministrationPanel
        open={isAdministrationOpen}
        entries={effectiveEntries}
        categories={orderedCategories}
        editedEntryIds={new Set(Object.keys(entryEdits))}
        persistenceMode={persistenceMode}
        authEmail={authEmail}
        googleClientId={import.meta.env.VITE_GOOGLE_CLIENT_ID}
        saveFeedback={saveFeedback}
        onGoogleCredential={handleGoogleCredential}
        onSignOut={() => { setGoogleIdToken(null); setAuthEmail(undefined); setSaveFeedback({ state: 'idle' }); }}
        onClose={() => setIsAdministrationOpen(false)}
        onCreateCategory={createPersistentCategory}
        onSaveEntry={savePersistentEntryEdit}
        onSetEntryStatus={setPersistentEntryStatus}
      />

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 10px; }
        @keyframes bounce-subtle { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
        .animate-bounce-subtle { animation: bounce-subtle 2s infinite ease-in-out; }
      `}</style>
    </div>
  );
};

export default App;
