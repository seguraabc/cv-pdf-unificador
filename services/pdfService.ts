import { PDFDocument } from 'pdf-lib';

/**
 * Merges multiple PDF files into one.
 * All processing is done in-memory.
 */
export async function mergePDFs(pdfBuffers: ArrayBuffer[]): Promise<Uint8Array> {
  const mergedPdf = await PDFDocument.create();

  for (const pdfBuffer of pdfBuffers) {
    try {
      const pdf = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
      const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
    } catch (error) {
      console.error("Error al procesar un buffer de PDF específico:", error);
    }
  }

  return await mergedPdf.save();
}

/**
 * Normalizes Google Drive links to direct download links.
 */
export function getDirectDownloadUrl(url: string): string {
  if (!url) return '';

  let finalUrl = url.trim();

  const driveIdRegex = /[-\w]{25,}/;
  const match = url.match(driveIdRegex);

  if (match && (url.includes('drive.google.com') || url.includes('docs.google.com'))) {
    const fileId = match[0];
    return `https://drive.google.com/uc?id=${fileId}&export=download&confirm=t`;
  }

  return finalUrl;
}

/**
 * Wraps a URL with our own Vercel API Proxy.
 */
export function wrapWithProxy(url: string): string {
  return `/api/proxy?url=${encodeURIComponent(url)}`;
}