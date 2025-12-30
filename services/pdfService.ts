
import { PDFDocument } from 'pdf-lib';

/**
 * Merges multiple PDF files into one.
 * All processing is done in-memory.
 */
export async function mergePDFs(pdfBuffers: ArrayBuffer[]): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();

  for (const pdfBuffer of pdfBuffers) {
    try {
      const pdf = await PDFDocument.load(pdfBuffer);
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    } catch (error) {
      console.error("Error processing a specific PDF buffer:", error);
    }
  }

  return await mergedPdf.save();
}

/**
 * Normalizes Google Drive links to direct download links and wraps them in a CORS proxy.
 * This is essential for browser-based fetching from Google Drive.
 */
export function normalizeDownloadUrl(url: string): string {
  if (!url) return '';
  
  let finalUrl = url.trim();
  let isGoogleDrive = false;

  // Extraer ID de Google Drive (soporta /file/d/ID/..., id=ID, etc.)
  const driveMatch = url.match(/(?:\/d\/|id=)([\w-]+)/);
  if (driveMatch && (url.includes('drive.google.com') || url.includes('docs.google.com'))) {
    const fileId = driveMatch[1];
    // Usamos el endpoint de exportación directa
    finalUrl = `https://docs.google.com/uc?export=download&id=${fileId}`;
    isGoogleDrive = true;
  }
  
  // Si es Google Drive o parece un enlace externo propenso a CORS, usamos un proxy.
  // allorigins es un proxy gratuito y fiable para este tipo de herramientas.
  if (isGoogleDrive || finalUrl.startsWith('http')) {
    return `https://api.allorigins.win/raw?url=${encodeURIComponent(finalUrl)}`;
  }
  
  return finalUrl;
}
