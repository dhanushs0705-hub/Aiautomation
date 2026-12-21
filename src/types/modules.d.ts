declare module "pdf-parse/lib/pdf-parse.js" {
  interface PdfData {
    numpages: number;
    numrender: number;
    text: string;
  }
  export default function pdfParse(dataBuffer: Buffer): Promise<PdfData>;
}
