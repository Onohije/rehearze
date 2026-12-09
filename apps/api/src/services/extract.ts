import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
  'text/markdown': 'txt',
};

export const MAX_CV_CHARS = 20000;

// Turns an uploaded CV into plain text. Runs in the worker, not in the web request,
// because parsing a large PDF can take a while.
export async function extractCvText(buf: Buffer, mime: string): Promise<string> {
  const kind = ALLOWED_MIME[mime];
  let text: string;
  if (kind === 'pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const out = await extractText(pdf, { mergePages: true });
    text = out.text;
  } else if (kind === 'docx') {
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else if (kind === 'txt') {
    text = buf.toString('utf8');
  } else {
    throw new Error(`Unsupported file type: ${mime}`);
  }
  text = text.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 50) throw new Error('Could not read enough text from this file. If it is a scan, paste the text instead.');
  return text.slice(0, MAX_CV_CHARS);
}
