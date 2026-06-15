import React, { useState, useEffect, useMemo, useRef } from 'react';
import { fetchCVData } from './services/csvService';
import { mergePDFs, getDirectDownloadUrl, wrapWithProxy } from './services/pdfService';
import { CVEntry, AppState, ProcessingStatus } from './types';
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
  Table
} from 'lucide-react';

type SortCriteria = 'original' | 'fecha' | 'titulo' | 'manual';
type SortDirection = 'asc' | 'desc';

const SPECIAL_CATEGORIES = ['FORMACION DE POSGRADO', 'FORMACION DE GRADO'];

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

  const [sortCriteria, setSortCriteria] = useState<SortCriteria>('original');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [manualOrderIds, setManualOrderIds] = useState<string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const isCancelledRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (mergedPdfUrl) URL.revokeObjectURL(mergedPdfUrl);
    };
  }, [mergedPdfUrl]);

  const loadData = async () => {
    setAppState(AppState.LOADING_CSV);
    setError(null);
    try {
      const data = await fetchCVData();
      setEntries(data);
      const initialSub: Record<string, { titulo: boolean, analitico: boolean }> = {};
      data.forEach(entry => {
        const isSpecial = SPECIAL_CATEGORIES.includes(entry.CATEGORIA.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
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

  const categories = useMemo(() => {
    const cats = entries.map(e => e.CATEGORIA).filter(Boolean);
    return Array.from(new Set(cats)).sort();
  }, [entries]);

  const selectAllCategories = () => {
    if (selectedCategories.length === categories.length) {
      setSelectedCategories([]);
    } else {
      setSelectedCategories([...categories]);
    }
    setDownloadedBuffers({});
    setProcessingList([]);
    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
    setExcludedFileIds(new Set());
  };

  const rawFiles = useMemo(() => {
    const list: { url: string, label: string, id: string, originalIndex: number, fecha: string, categoria: string }[] = [];
    if (selectedCategories.length === 0) return list;

    const filteredEntries = entries.filter(e => selectedCategories.includes(e.CATEGORIA));

    filteredEntries.forEach((entry, idx) => {
      const isSpecial = SPECIAL_CATEGORIES.includes(entry.CATEGORIA.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      if (isSpecial) {
        const selection = subSelection[entry.id];
        if (selection?.titulo && entry["LINK A COMPROBANTE"]) {
          list.push({ url: entry["LINK A COMPROBANTE"], label: `${entry.TITULO} (Tít.)`, id: `${entry.id}-tit`, originalIndex: idx, fecha: entry.FECHA || '0', categoria: entry.CATEGORIA });
        }
        if (selection?.analitico && entry["LINK ANALITICO"]) {
          list.push({ url: entry["LINK ANALITICO"], label: `${entry.TITULO} (Analit.)`, id: `${entry.id}-ana`, originalIndex: idx, fecha: entry.FECHA || '0', categoria: entry.CATEGORIA });
        }
      } else if (entry["LINK A COMPROBANTE"]) {
        list.push({ url: entry["LINK A COMPROBANTE"], label: entry.TITULO, id: entry.id, originalIndex: idx, fecha: entry.FECHA || '0', categoria: entry.CATEGORIA });
      }
    });
    return list;
  }, [entries, selectedCategories, subSelection]);

  const filesToDownload = useMemo(() => {
    let sorted = [...rawFiles];

    if (sortCriteria === 'manual' && manualOrderIds.length > 0) {
      sorted.sort((a, b) => {
        const idxA = manualOrderIds.indexOf(a.id);
        const idxB = manualOrderIds.indexOf(b.id);
        return (idxA !== -1 ? idxA : Infinity) - (idxB !== -1 ? idxB : Infinity);
      });
      return sorted;
    }

    sorted.sort((a, b) => {
      let comparison = 0;
      if (sortCriteria === 'fecha') {
        comparison = parseInt(a.fecha) - parseInt(b.fecha);
      } else if (sortCriteria === 'titulo') {
        comparison = a.label.localeCompare(b.label);
      } else if (sortCriteria === 'original') {
        comparison = a.originalIndex - b.originalIndex;
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return sorted;
  }, [rawFiles, sortCriteria, sortDirection, manualOrderIds]);

  const moveFile = (id: string, direction: 'up' | 'down') => {
    const currentOrder = filesToDownload.map(f => f.id);
    const index = currentOrder.indexOf(id);
    const swapIndex = direction === 'up' ? index - 1 : index + 1;

    if (swapIndex < 0 || swapIndex >= currentOrder.length) return;

    [currentOrder[index], currentOrder[swapIndex]] = [currentOrder[swapIndex], currentOrder[index]];
    setManualOrderIds(currentOrder);
    setSortCriteria('manual');
    if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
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

  const downloadSingleFile = async (file: { url: string, label: string, id: string }, index: number) => {
    const directUrl = getDirectDownloadUrl(file.url);
    const proxiedUrl = wrapWithProxy(directUrl);

    setProcessingList(prev => {
      const newList = [...prev];
      if (newList[index]) newList[index].status = 'downloading';
      return newList;
    });

    try {
      abortControllerRef.current = new AbortController();
      const response = await fetch(proxiedUrl, { signal: abortControllerRef.current.signal });

      if (!response.ok) throw new Error(`Error HTTP: ${response.status}`);

      const buffer = await response.arrayBuffer();
      const header = new Uint8Array(buffer.slice(0, 4));
      const isPdf = header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46;

      if (!isPdf) throw new Error('El archivo no es un PDF válido.');

      setDownloadedBuffers(prev => ({ ...prev, [file.url]: buffer }));
      setProcessingList(prev => {
        const newList = [...prev];
        if (newList[index]) { newList[index].status = 'success'; newList[index].error = undefined; }
        return newList;
      });
      return true;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        setProcessingList(prev => {
          const newList = [...prev];
          if (newList[index]) { newList[index].status = 'pending'; newList[index].error = undefined; }
          return newList;
        });
        return false;
      }

      let msg = err instanceof Error ? err.message : String(err);
      setProcessingList(prev => {
        const newList = [...prev];
        if (newList[index]) { newList[index].status = 'error'; newList[index].error = msg; }
        return newList;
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

    const currentList = onlyFailed && processingList.length > 0 ? processingList : filesToDownload.map(f => ({
      url: f.url, titulo: f.label, status: downloadedBuffers[f.url] ? 'success' as const : 'pending' as const
    }));

    setProcessingList(currentList);

    for (let i = 0; i < filesToDownload.length; i++) {
      if (isCancelledRef.current) break;

      const file = filesToDownload[i];
      if (excludedFileIds.has(file.id)) continue;

      const status = currentList[i].status;
      if (status === 'success') continue;
      if (onlyFailed && status !== 'error' && status !== 'pending') continue;

      await downloadSingleFile(file, i);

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
      const pdfBuffers = filesToDownload
        .filter(f => !excludedFileIds.has(f.id))
        .map(f => downloadedBuffers[f.url])
        .filter(Boolean) as ArrayBuffer[];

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
  const hasErrors = processingList.some((p, i) => p.status === 'error' && !excludedFileIds.has(filesToDownload[i].id));
  const allSelectedSuccess = filesToDownload.length > 0 &&
    filesToDownload.every(f => excludedFileIds.has(f.id) || downloadedBuffers[f.url]);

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
            </div>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-bold text-slate-800 flex items-center gap-2 text-sm uppercase tracking-wider">
                  <Database size={16} className="text-indigo-600" /> Categorías
                </h2>
                <button onClick={loadData} disabled={appState === AppState.LOADING_CSV} className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-400 transition-colors">
                  <RefreshCw size={16} className={appState === AppState.LOADING_CSV ? 'animate-spin' : ''} />
                </button>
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
                  <button
                    onClick={selectAllCategories}
                    className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-600 transition-all border border-slate-200"
                  >
                    <span>{selectedCategories.length === categories.length ? 'DESMARCAR TODAS' : 'SELECCIONAR TODAS'}</span>
                    {selectedCategories.length === categories.length ? <CheckSquare size={16} className="text-indigo-600" /> : <Square size={16} className="text-slate-400" />}
                  </button>

                  <div className="max-h-[350px] overflow-y-auto pr-2 custom-scrollbar space-y-1">
                    {categories.map(cat => (
                      <label key={cat} className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all border ${selectedCategories.includes(cat) ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-transparent hover:bg-slate-50'}`}>
                        <input type="checkbox" className="hidden" checked={selectedCategories.includes(cat)} onChange={() => {
                          setSelectedCategories(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]);
                          setDownloadedBuffers({}); setProcessingList([]);
                          if (mergedPdfUrl) { URL.revokeObjectURL(mergedPdfUrl); setMergedPdfUrl(null); }
                          setExcludedFileIds(new Set());
                        }} />
                        <div className={`w-5 h-5 rounded flex items-center justify-center border transition-all ${selectedCategories.includes(cat) ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>
                          {selectedCategories.includes(cat) && <CheckSquare size={14} />}
                        </div>
                        <span className="text-sm font-medium truncate">{cat}</span>
                      </label>
                    ))}
                  </div>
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
                <div className="flex gap-2">
                  <button
                    onClick={() => setSortCriteria('original')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${sortCriteria === 'original' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <ListOrdered size={14} /> ORDEN CSV
                  </button>
                  <button
                    onClick={() => setSortCriteria('fecha')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${sortCriteria === 'fecha' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <Calendar size={14} /> AÑO
                  </button>
                  <button
                    onClick={() => setSortCriteria('titulo')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${sortCriteria === 'titulo' ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-slate-500 border border-slate-200 hover:border-indigo-300'}`}
                  >
                    <TypeIcon size={14} /> TÍTULO
                  </button>
                  {sortCriteria === 'manual' && (
                    <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-100 text-amber-700 border border-amber-200 flex items-center gap-1.5">
                      <ArrowUp size={14} /> MANUAL
                    </span>
                  )}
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
                      onClick={() => setSortDirection('asc')}
                      className={`p-1.5 rounded transition-colors ${sortDirection === 'asc' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                      <SortAsc size={16} />
                    </button>
                    <button
                      onClick={() => setSortDirection('desc')}
                      className={`p-1.5 rounded transition-colors ${sortDirection === 'desc' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                      <SortDesc size={16} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-6 flex-1 overflow-y-auto custom-scrollbar">
                {filesToDownload.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-300 py-20">
                    <FileSearch size={64} strokeWidth={1} className="mb-4 text-slate-200" />
                    <p className="font-medium">Selecciona categorías para ver los archivos</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filesToDownload.map((file, idx) => {
                      const proc = processingList.find(p => p.url === file.url);
                      const isDownloaded = !!downloadedBuffers[file.url];
                      const status = isDownloaded ? 'success' : (proc?.status || 'pending');
                      const isExcluded = excludedFileIds.has(file.id);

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
                                onClick={(e) => { e.stopPropagation(); moveFile(file.id, 'up'); }}
                                disabled={idx === 0 || appState === AppState.PROCESSING_PDFS}
                                className={`p-0.5 rounded transition-colors ${idx === 0 || appState === AppState.PROCESSING_PDFS ? 'text-slate-200 cursor-not-allowed' : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'}`}
                              >
                                <ArrowUp size={14} strokeWidth={3} />
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); moveFile(file.id, 'down'); }}
                                disabled={idx === filesToDownload.length - 1 || appState === AppState.PROCESSING_PDFS}
                                className={`p-0.5 rounded transition-colors ${idx === filesToDownload.length - 1 || appState === AppState.PROCESSING_PDFS ? 'text-slate-200 cursor-not-allowed' : 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'}`}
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
                                {file.fecha && file.fecha !== '0' ? file.fecha : 'S/F'} • {file.categoria}
                              </p>

                              <p className={`text-[10px] font-bold uppercase ${isExcluded ? 'text-slate-400' : status === 'success' ? 'text-emerald-600' : status === 'error' ? 'text-red-600' : 'text-slate-400'}`}>
                                {isExcluded ? 'Excluido' : status === 'downloading' ? 'Descargando...' : status === 'success' ? 'Listo' : status === 'error' ? proc?.error : 'Pendiente'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pl-2">
                            {status === 'error' && !isExcluded && (
                              <button
                                onClick={(e) => { e.stopPropagation(); downloadSingleFile(file, idx); }}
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