
export interface CVEntry {
  id: string;
  CATEGORIA: string;
  "LINK A COMPROBANTE": string;
  "LINK ANALITICO"?: string;
  TITULO: string;
  FECHA?: string;
}

export interface ProcessingStatus {
  url: string;
  titulo: string;
  status: 'pending' | 'downloading' | 'processing' | 'success' | 'error';
  error?: string;
}

export enum AppState {
  IDLE = 'IDLE',
  LOADING_CSV = 'LOADING_CSV',
  READY = 'READY',
  PROCESSING_PDFS = 'PROCESSING_PDFS',
  ERROR = 'ERROR'
}
