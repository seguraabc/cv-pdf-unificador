
import React, { useState, useEffect, useMemo } from 'react';
import { fetchCVData } from './services/csvService';
import { mergePDFs, normalizeDownloadUrl } from './services/pdfService';
import { CVEntry, AppState, ProcessingStatus } from './types';
import { 
  FileText, 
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
  BookOpen,
  FileCheck
} from 'lucide-react';

type SortCriteria = 'original' | 'fecha' | 'titulo';
type SortDirection = 'asc' | 'desc';

const SPECIAL_CATEGORIES = ['FORMACION DE POSGRADO', 'FORMACION DE GRADO'];

const App: React.FC = () => {
  const [entries, setEntries] = useState<CVEntry[]>([]);
  const [appState, setAppState] = useState<AppState>(AppState.IDLE);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [processingList, setProcessingList] = useState<ProcessingStatus[]>([]);
  const [mergedPdfUrl, setMergedPdfUrl] = useState<string | null>(null);
  
  const [subSelection, setSubSelection] = useState<Record<string, { titulo: boolean, analitico: boolean }>>({});
  
  const [sortCriteria, setSortCriteria] = useState<SortCriteria>('fecha');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const getDynamicFileName = () => {
    const now = new Date();
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const month = months[now.getMonth()];
    const year = now.getFullYear();
    return `CV-${month}${year}.pdf`;
  };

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
          initialSub[entry.id] = { 
            titulo: !!entry["LINK A COMPROBANTE"], 
            analitico: !!entry["LINK ANALITICO"] 
          };
        }
      });
      setSubSelection(initialSub);
      setAppState(AppState.READY);
    } catch (err: any) {
      setError(err.message || 'Error al conectar con el CSV.');
      setAppState(AppState.ERROR);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const categories = useMemo(() => {
    const cats = entries.map(e => e.CATEGORIA).filter(Boolean);
    return Array.from(new Set(cats)).sort();
  }, [entries]);

  const sortedAndFilteredEntries = useMemo(() => {
    if (selectedCategories.length === 0) return [];
    let result = entries.filter(e => selectedCategories.includes(e.CATEGORIA));

    result.sort((a, b) => {
      let comparison = 0;
      if (sortCriteria === 'fecha') {
        const yearA = parseInt(a.FECHA || '0');
        const yearB = parseInt(b.FECHA || '0');
        comparison = yearA - yearB;
      } else if (sortCriteria === 'titulo') {
        comparison = (a.TITULO || '').localeCompare(b.TITULO || '');
      } else {
        return 0; 
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [selectedCategories, entries, sortCriteria, sortDirection]);

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev => 
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    );
  };

  const toggleSubPart = (entryId: string, part: 'titulo' | 'analitico') => {
    setSubSelection(prev => ({
      ...prev,
      [entryId]: {
        ...prev[entryId],
        [part]: !prev[entryId][part]
      }
    }));
  };

  const selectAll = () => {
    if (selectedCategories.length === categories.length) {
      setSelectedCategories([]);
    } else {
      setSelectedCategories([...categories]);
    }
  };

  const handleMerge = async () => {
    if (sortedAndFilteredEntries.length === 0) return;

    setAppState(AppState.PROCESSING_PDFS);
    setMergedPdfUrl(null);
    setError(null);
    
    const filesToDownload: { url: string, label: string }[] = [];
    
    sortedAndFilteredEntries.forEach(entry => {
      const isSpecial = SPECIAL_CATEGORIES.includes(entry.CATEGORIA.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      if (isSpecial) {
        const selection = subSelection[entry.id];
        if (selection?.titulo && entry["LINK A COMPROBANTE"]) {
          filesToDownload.push({ url: entry["LINK A COMPROBANTE"], label: `${entry.TITULO} (Título)` });
        }
        if (selection?.analitico && entry["LINK ANALITICO"]) {
          filesToDownload.push({ url: entry["LINK ANALITICO"], label: `${entry.TITULO} (Analítico)` });
        }
      } else {
        if (entry["LINK A COMPROBANTE"]) {
          filesToDownload.push({ url: entry["LINK A COMPROBANTE"], label: entry.TITULO });
        }
      }
    });

    if (filesToDownload.length === 0) {
      setError('No has seleccionado ningún documento válido.');
      setAppState(AppState.READY);
      return;
    }

    setProcessingList(filesToDownload.map(f => ({ url: f.url, titulo: f.label, status: 'pending' })));

    const pdfBuffers: ArrayBuffer[] = [];

    for (let i = 0; i < filesToDownload.length; i++) {
      const file = filesToDownload[i];
      const proxiedUrl = normalizeDownloadUrl(file.url);
      
      setProcessingList(prev => prev.map((item, idx) => 
        idx === i ? { ...item, status: 'downloading' } : item
      ));

      try {
        const response = await fetch(proxiedUrl);
        if (!response.ok) throw new Error(`Servidor ocupado (${response.status})`);
        
        const contentType = response.headers.get('content-type');
        const buffer = await response.arrayBuffer();
        
        // Validación básica de PDF (Header %PDF)
        const header = new Uint8Array(buffer.slice(0, 4));
        const isPdf = header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46;
        
        if (!isPdf) {
           throw new Error('El archivo no tiene formato PDF válido o el enlace es privado.');
        }

        pdfBuffers.push(buffer);
        setProcessingList(prev => prev.map((item, idx) => 
          idx === i ? { ...item, status: 'success' } : item
        ));
      } catch (err: any) {
        console.error(`Error descargando ${file.label}:`, err);
        setProcessingList(prev => prev.map((item, idx) => 
          idx === i ? { ...item, status: 'error', error: err.message } : item
        ));
      }
    }

    if (pdfBuffers.length === 0) {
      setError('No se pudo descargar ningún archivo. Verifique que los enlaces sean públicos y el proxy esté disponible.');
      setAppState(AppState.READY);
      return;
    }

    try {
      const mergedUint8Array = await mergePDFs(pdfBuffers);
      const blob = new Blob([mergedUint8Array], { type: 'application/pdf' });
      setMergedPdfUrl(URL.createObjectURL(blob));
      setAppState(AppState.READY);
    } catch (err) {
      setError('Error crítico al procesar la unión de los documentos.');
      setAppState(AppState.READY);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-5xl mx-auto">
        
        <header className="text-center mb-10">
          <div className="inline-flex p-3 bg-indigo-600 rounded-2xl shadow-lg mb-4 text-white">
            <Layers size={32} />
          </div>
          <h1 className="text-4xl font-black text-slate-900 mb-2 tracking-tight">CV PDF Unificador</h1>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          <aside className="lg:col-span-4 space-y-6">
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-bold text-slate-800 flex items-center gap-2">
                  <Database size={18} className="text-indigo-600" />
                  Categorías
                </h2>
                <button 
                  onClick={loadData}
                  disabled={appState === AppState.LOADING_CSV}
                  className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors text-slate-400 disabled:opacity-30"
                >
                  <RefreshCw size={16} className={appState === AppState.LOADING_CSV ? 'animate-spin' : ''} />
                </button>
              </div>

              {appState === AppState.LOADING_CSV ? (
                <div className="py-10 text-center">
                  <Loader2 className="mx-auto animate-spin text-indigo-500 mb-2" />
                  <span className="text-xs font-medium text-slate-400">Actualizando...</span>
                </div>
              ) : (
                <div className="space-y-4">
                  <button 
                    onClick={selectAll}
                    className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 hover:bg-slate-100 rounded-lg text-sm font-semibold text-slate-600 transition-colors border border-slate-200"
                  >
                    <span>{selectedCategories.length === categories.length ? 'Desmarcar Todas' : 'Seleccionar Todas'}</span>
                    {selectedCategories.length === categories.length ? <CheckSquare size={16} className="text-indigo-600"/> : <Square size={16}/>}
                  </button>

                  <div className="max-h-[350px] overflow-y-auto pr-2 custom-scrollbar space-y-1">
                    {categories.map(cat => (
                      <label 
                        key={cat}
                        className={`group flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all border ${
                          selectedCategories.includes(cat) 
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-700 shadow-sm shadow-indigo-100' 
                          : 'bg-white border-transparent text-slate-600 hover:bg-slate-50 hover:border-slate-200'
                        }`}
                      >
                        <input type="checkbox" className="hidden" checked={selectedCategories.includes(cat)} onChange={() => toggleCategory(cat)} />
                        <div className={`w-5 h-5 rounded flex items-center justify-center border transition-all ${
                          selectedCategories.includes(cat) ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-300 group-hover:border-indigo-400'
                        }`}>
                          {selectedCategories.includes(cat) && <CheckSquare size={14} />}
                        </div>
                        <span className="text-sm font-medium truncate">{cat}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {sortedAndFilteredEntries.length > 0 && (
              <section className="bg-slate-900 rounded-2xl p-6 text-white shadow-xl shadow-slate-200 overflow-hidden relative">
                <div className="relative z-10">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="bg-indigo-600 p-2 rounded-lg">
                      <Files size={20} />
                    </div>
                    <div>
                      <h3 className="font-bold leading-tight">Acción</h3>
                      <p className="text-[11px] text-slate-400 uppercase tracking-widest">{sortedAndFilteredEntries.length} Documentos</p>
                    </div>
                  </div>

                  <button
                    onClick={handleMerge}
                    disabled={appState === AppState.PROCESSING_PDFS}
                    className="w-full py-3.5 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-500 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {appState === AppState.PROCESSING_PDFS ? <Loader2 size={18} className="animate-spin" /> : <Layers size={18} />}
                    {appState === AppState.PROCESSING_PDFS ? 'Unificando...' : 'Generar PDF Único'}
                  </button>
                </div>
                <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-indigo-600/20 blur-3xl rounded-full"></div>
              </section>
            )}

            {mergedPdfUrl && (
              <a
                href={mergedPdfUrl}
                download={getDynamicFileName()}
                className="flex items-center justify-center gap-2 w-full py-4 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold rounded-2xl shadow-xl shadow-emerald-100 transition-all border-b-4 border-emerald-800 animate-bounce-subtle"
              >
                <Download size={20} />
                DESCARGAR PDF FINAL
              </a>
            )}
          </aside>

          <main className="lg:col-span-8">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-[600px]">
              
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-4 justify-between items-center">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Ordenar por:</span>
                  <div className="flex bg-white border border-slate-200 rounded-lg p-1 gap-1">
                    <button 
                      onClick={() => setSortCriteria('fecha')}
                      className={`p-1.5 rounded-md transition-all ${sortCriteria === 'fecha' ? 'bg-indigo-100 text-indigo-700 shadow-sm' : 'text-slate-400 hover:bg-slate-50'}`}
                      title="Año"
                    >
                      <Calendar size={16} />
                    </button>
                    <button 
                      onClick={() => setSortCriteria('titulo')}
                      className={`p-1.5 rounded-md transition-all ${sortCriteria === 'titulo' ? 'bg-indigo-100 text-indigo-700 shadow-sm' : 'text-slate-400 hover:bg-slate-50'}`}
                      title="Título"
                    >
                      <TypeIcon size={16} />
                    </button>
                    <button 
                      onClick={() => setSortCriteria('original')}
                      className={`p-1.5 rounded-md transition-all ${sortCriteria === 'original' ? 'bg-indigo-100 text-indigo-700 shadow-sm' : 'text-slate-400 hover:bg-slate-50'}`}
                      title="Original (CSV)"
                    >
                      <ListOrdered size={16} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex bg-white border border-slate-200 rounded-lg p-1 gap-1">
                    <button 
                      onClick={() => setSortDirection('asc')}
                      className={`p-1.5 rounded-md transition-all ${sortDirection === 'asc' ? 'bg-indigo-100 text-indigo-700 shadow-sm' : 'text-slate-400 hover:bg-slate-50'}`}
                    >
                      <SortAsc size={16} />
                    </button>
                    <button 
                      onClick={() => setSortDirection('desc')}
                      className={`p-1.5 rounded-md transition-all ${sortDirection === 'desc' ? 'bg-indigo-100 text-indigo-700 shadow-sm' : 'text-slate-400 hover:bg-slate-50'}`}
                    >
                      <SortDesc size={16} />
                    </button>
                  </div>
                  {selectedCategories.length > 0 && (
                    <span className="px-3 py-1 bg-white border border-slate-200 rounded-full text-[10px] font-bold text-slate-500">
                      {sortedAndFilteredEntries.length} CERTIFICADOS
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 p-6 overflow-y-auto max-h-[600px] custom-scrollbar">
                {error && (
                  <div className="mb-6 p-5 bg-red-50 border border-red-100 rounded-2xl flex gap-4 text-red-800">
                    <AlertCircle size={20} className="text-red-600 flex-shrink-0" />
                    <div className="text-sm">
                      <p className="font-bold text-red-900 mb-1">Error de Proceso</p>
                      <p className="opacity-90">{error}</p>
                    </div>
                  </div>
                )}

                {selectedCategories.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full py-20 text-slate-300">
                    <FileSearch size={80} strokeWidth={1} className="text-slate-200 mb-6" />
                    <p className="text-xl font-bold text-slate-400">Selecciona documentos</p>
                    <p className="text-sm text-slate-400 mt-2">Usa el panel izquierdo para empezar.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {sortedAndFilteredEntries.map((entry) => {
                      const proc = processingList.find(p => p.titulo.includes(entry.TITULO));
                      const status = proc?.status || 'pending';
                      const procError = proc?.error;
                      const isSpecial = SPECIAL_CATEGORIES.includes(entry.CATEGORIA.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
                      
                      return (
                        <div key={entry.id} className={`flex flex-col p-4 rounded-2xl border transition-all ${
                          status === 'success' ? 'bg-emerald-50/50 border-emerald-100 shadow-sm' :
                          status === 'error' ? 'bg-red-50 border-red-200' :
                          status === 'downloading' ? 'bg-indigo-50 border-indigo-200 shadow-md translate-x-1' :
                          'bg-white border-slate-100 hover:border-slate-300'
                        }`}>
                          <div className="flex items-center justify-between w-full">
                            <div className="flex items-center gap-4 overflow-hidden">
                              <div className={`p-3 rounded-xl flex-shrink-0 ${
                                status === 'success' ? 'bg-emerald-100 text-emerald-600' : 
                                status === 'error' ? 'bg-red-100 text-red-500' :
                                status === 'downloading' ? 'bg-indigo-600 text-white' :
                                'bg-slate-100 text-slate-400'
                              }`}>
                                {status === 'downloading' ? <Loader2 size={20} className="animate-spin" /> : <FileText size={20} />}
                              </div>
                              <div className="truncate">
                                <div className="flex items-center gap-2 mb-0.5">
                                  <h4 className="font-bold text-sm truncate text-slate-700">{entry.TITULO}</h4>
                                  <span className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded font-bold">
                                    {entry.FECHA || 'S/A'}
                                  </span>
                                </div>
                                <span className="text-[10px] font-bold text-indigo-500 bg-indigo-50 px-1.5 py-0.5 rounded uppercase tracking-wider">
                                  {entry.CATEGORIA}
                                </span>
                              </div>
                            </div>
                            <div className="flex-shrink-0 ml-4">
                              {status === 'success' && <CheckCircle2 size={16} className="text-emerald-500" />}
                              {status === 'error' && (
                                <div className="flex flex-col items-end">
                                  <AlertCircle size={20} className="text-red-500 mb-1" />
                                  <span className="text-[8px] font-bold text-red-600 bg-red-100 px-1 rounded uppercase">Fallo</span>
                                </div>
                              )}
                            </div>
                          </div>
                          
                          {status === 'error' && procError && (
                            <p className="mt-2 text-[10px] text-red-600 font-medium italic truncate">
                              Motivo: {procError}
                            </p>
                          )}

                          {isSpecial && (
                            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-2">
                              <button
                                onClick={() => toggleSubPart(entry.id, 'titulo')}
                                disabled={!entry["LINK A COMPROBANTE"]}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                                  subSelection[entry.id]?.titulo 
                                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' 
                                  : 'bg-white border-slate-200 text-slate-400 hover:border-indigo-300'
                                } disabled:opacity-30`}
                              >
                                <FileCheck size={14} />
                                TÍTULO
                              </button>
                              <button
                                onClick={() => toggleSubPart(entry.id, 'analitico')}
                                disabled={!entry["LINK ANALITICO"]}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                                  subSelection[entry.id]?.analitico 
                                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' 
                                  : 'bg-white border-slate-200 text-slate-400 hover:border-indigo-300'
                                } disabled:opacity-30`}
                              >
                                <BookOpen size={14} />
                                ANALÍTICO
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </main>
        </div>

        <footer className="mt-16 text-center text-slate-400 text-sm font-medium">
          <div className="h-px bg-gradient-to-r from-transparent via-slate-200 to-transparent mb-6"></div>
          Desarrollado por S.Segura - 2025
        </footer>
      </div>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 5px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 20px; }
        @keyframes bounce-subtle {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-3px); }
        }
        .animate-bounce-subtle {
          animation: bounce-subtle 2s infinite ease-in-out;
        }
      `}</style>
    </div>
  );
};

export default App;
