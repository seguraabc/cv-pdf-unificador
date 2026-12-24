import Papa, { ParseError } from 'papaparse';
import { CVEntry } from '../types';
import { computeSourceKey } from './identityService';

const BASE_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQs1jUUzou6ABKQkKG92t8yPkNgNk4mDsX6KkWQnWlt_0ooReTz1ZDjXGeJMBgiuRvqfU5V2qIyJE5l/pub?gid=1188406654&single=true&output=csv';

/**
 * Elimina acentos y caracteres especiales de una cadena.
 * Ahora es segura contra valores nulos o columnas vacías.
 */
function normalizeString(str: any): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

export async function fetchCVData(): Promise<CVEntry[]> {
  const urlWithCacheBuster = `${BASE_URL}&t=${Date.now()}`;

  try {
    const response = await fetch(urlWithCacheBuster);

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status}: Google Drive denegó el acceso al CSV.`);
    }

    const csvText = await response.text();

    // Verificamos que Google no nos haya devuelto una página web HTML en lugar de un CSV
    if (csvText.trim().startsWith('<') || csvText.includes('<html')) {
      throw new Error('El enlace devolvió una página web, no un CSV. Revisa en "Publicar en la web" que el formato sea "Valores separados por comas (.csv)".');
    }

    return new Promise((resolve, reject) => {
      Papa.parse<Record<string, string>>(csvText, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (header) => normalizeString(header),
        complete: async (results) => {
          const data = await Promise.all(results.data.map(async (row, index) => {
            const categoria = row['CATEGORIA'] || row['CATEGORÍA'] || 'Sin Categoría';
            const titulo = row['NOMBRE'] || row['TITULO'] || row['TÍTULO'] || 'Sin Nombre';
            const fecha = row['AÑO'] || row['ANO'] || '';
            const comprobante = row['COMPROBANTE'] || row['LINK A COMPROBANTE'] || '';
            const analitico = row['ANALITICO'] || row['ANALÍTICO'] || '';

            return {
              id: `${normalizeString(categoria)}-${normalizeString(titulo)}-${fecha}-${index}`,
              persistentId: row['ID_ANTECEDENTE'] || row['UUID'] || undefined,
              sourceKey: await computeSourceKey({
                category: categoria,
                title: titulo,
                date: fecha,
                receiptUrl: comprobante,
                analyticUrl: analitico,
                auxiliary: row['OTRO1'] || '',
                fullText: row['TEXTOS COMPLETOS'] || '',
              }),
              status: 'ACTIVO' as const,
              CATEGORIA: categoria,
              "LINK A COMPROBANTE": comprobante,
              "LINK ANALITICO": analitico,
              TITULO: titulo,
              FECHA: fecha
            };
          }));
          const filteredData = data.filter(item => item.CATEGORIA !== 'Sin Categoría' || item.TITULO !== 'Sin Nombre');

          if (filteredData.length === 0) {
            reject(new Error('El CSV se leyó bien, pero las columnas no coinciden con "Año", "Nombre", "Categoría" y "Comprobante".'));
            return;
          }

          resolve(filteredData as CVEntry[]);
        },
        error: (error: Error) => {
          reject(new Error(`Error de lectura CSV: ${error.message}`));
        }
      });
    });
  } catch (error) {
    console.error('fetchCVData Error:', error);
    throw error;
  }
}
