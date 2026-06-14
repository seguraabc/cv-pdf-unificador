import { PDFDocument } from 'pdf-lib';

/**
 * Merges multiple PDF files into one.
 * All processing is done in-memory.
 */
export async function mergePDFs(pdfBuffers: ArrayBuffer[]): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();

  for (const pdfBuffer of pdfBuffers) {
    try {
      // Se añade ignoreEncryption para evitar que falle con PDFs en modo "solo lectura"
      const pdf = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    } catch (error) {
      console.error("Error al procesar un buffer de PDF específico:", error);
      // Falla silenciosa intencional: si un PDF está corrupto, se salta para no arruinar el documento final.
    }
  }

  return await mergedPdf.save();
}

/**
 * Normalizes Google Drive links to direct download links.
 * Returns the raw download URL without proxy (the proxy is added in the App component).
 */
export function getDirectDownloadUrl(url: string): string {
  if (!url) return '';

  let finalUrl = url.trim();

  // Regex para IDs de Google Drive
  const driveIdRegex = /[-\w]{25,}/;
  const match = url.match(driveIdRegex);

  if (match && (url.includes('drive.google.com') || url.includes('docs.google.com'))) {
    const fileId = match[0];
    // Endpoint optimizado para descargas directas
    return `https://drive.google.com/uc?id=${fileId}&export=download&confirm=t`;
  }

  return finalUrl;
}

/**
 * Wraps a URL with a proxy.
 */
export function wrapWithProxy(url: string, proxyType: 'primary' | 'secondary' = 'primary'): string {
  const encodedUrl = encodeURIComponent(url);
  if (proxyType === 'primary') {
    // Proxy estable y rápido
    return `https://corsproxy.io/?${encodedUrl}`;
  } else {
    // Proxy de respaldo (AllOrigins) que maneja mejor redirecciones complejas
    return `https://api.allorigins.win/raw?url=${encodedUrl}`;
  }
}