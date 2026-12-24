export type EntryStatus = 'ACTIVO' | 'ARCHIVADO';

export interface CVEntry {
  id: string;
  /** UUID permanente provisto por Google Sheets cuando esté disponible. */
  persistentId?: string;
  /** Huella SHA-256 de los valores originales; solo vincula la migración inicial. */
  sourceKey?: string;
  /** Versión del último evento persistido, para control de concurrencia. */
  version?: number;
  categoryUuid?: string;
  /** UUID permanente del comprobante principal, distinto del analítico. */
  receiptDocumentId?: string;
  /** UUID permanente del PDF analítico, distinto del comprobante principal. */
  analyticDocumentId?: string;
  /** Estado lógico persistido por UUID; las fuentes existentes son activas por defecto. */
  status?: EntryStatus;
  CATEGORIA: string;
  "LINK A COMPROBANTE": string;
  "LINK ANALITICO"?: string;
  TITULO: string;
  FECHA?: string;
}

export interface DocumentFile {
  url: string;
  label: string;
  id: string;
  originalIndex: number;
  fecha: string;
  categoria: string;
  /** UUID permanente del antecedente propietario del documento. */
  entryUuid?: string;
  /** Identificador de la entrada en memoria, usado para selección y estado. */
  entryId: string;
  /** Tipo estable que distingue los PDF de un mismo antecedente. */
  documentType: 'COMPROBANTE' | 'ANALITICO';
}

export interface ProcessingStatus {
  id: string;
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
