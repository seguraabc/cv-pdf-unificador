import Papa, { ParseError } from 'papaparse';
import { CVEntry } from '../types';

const BASE_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQs1jUUzou6ABKQkKG92t8yPkNgNk4mDsX6KkWQnWlt_0ooReTz1ZDjXGeJMBgiuRvqfU5V2qIyJE5l/pub?output=csv';

/**
 * Elimina acentos y caracteres especiales de una cadena
 */
function normalizeString(str: string): string {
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
      throw new Error(`Error de red: ${response.status}. Verifique la publicación del CSV.`);
    }

    const csvText = await response.text();

    return new Promise((resolve, reject) => {
      Papa.parse<Record<string, string>>(csvText, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (header) => normalizeString(header),
        complete: (results) => {
          const data = results.data.map((row, index) => {
            const categoria = row['CATEGORIA'] || row['CATEGORÍA'] || 'Sin Categoría';
            const titulo = row['TITULO'] || row['TÍTULO'] || row['NOMBRE'] || 'Sin Título';
            const fecha = row['ANO'] || row['AÑO'] || '';

            return {
              id: `${normalizeString(categoria)}-${normalizeString(titulo)}-${fecha}-${index}`,
              CATEGORIA: categoria,
              "LINK A COMPROBANTE": row['COMPROBANTE'] || row['LINK A COMPROBANTE'] || '',
              "LINK ANALITICO": row['ANALITICO'] || row['ANALÍTICO'] || '',
              TITULO: titulo,
              FECHA: fecha
            };
          }).filter(item => item.CATEGORIA !== 'Sin Categoría' || item.TITULO !== 'Sin Título');

          resolve(data as CVEntry[]);
        },
        error: (error: ParseError) => {
          reject(new Error(`Error al procesar el CSV: ${error.message}`));
        }
      });
    });
  } catch (error) {
    console.error('fetchCVData Error:', error);
    throw error;
  }
}