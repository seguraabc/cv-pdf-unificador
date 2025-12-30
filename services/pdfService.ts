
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
 * Normalizes Google Drive links to direct download links and wraps them in a reliable CORS proxy.
 */
export function normalizeDownloadUrl(url: string): string {
  if (!url) return '';
  
  let finalUrl = url.trim();
  
  // Soporte para diversos formatos de Google Drive
  const driveMatch = url.match(/(?:\/d\/|id=)([\w-]+)/);
  if (driveMatch && (url.includes('drive.google.com') || url.includes('docs.google.com'))) {
    const fileId = driveMatch[1];
    // Formato de descarga directa de Google Drive
    finalUrl = `https://docs.google.com/uc?export=download&id=${fileId}`;
  }
  
  // Usamos corsproxy.io que es más robusto frente a errores 522
  // No requiere API key y maneja bien los redireccionamientos de Google
  if (finalUrl.startsWith('http')) {
    return `https://corsproxy.io/?${encodeURIComponent(finalUrl)}`;
  }
  
  return finalUrl;
}
