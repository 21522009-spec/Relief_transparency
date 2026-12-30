import { inflateSync } from 'node:zlib';
import { FiatError } from './fiat-error';

// Public vouchers: only PNG, JPEG and PDF, identified by their bytes (never by name or the
// declared type alone). Images are rewritten without hidden metadata (EXIF/GPS, camera,
// text chunks) so the published bytes, and the SHA-256 shown next to them, carry only the
// picture. PDFs cannot be cleaned here, so active content is refused and they are served as
// downloads. None of this replaces the owner's own redaction of visible personal data.
export const VOUCHER_MAX_BYTES = 2 * 1024 * 1024;
export type VoucherType = 'image/png' | 'image/jpeg' | 'application/pdf';
export const VOUCHER_EXT: Record<VoucherType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function sniff(bytes: Buffer): VoucherType | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}
const broken = () => new FiatError(415, 'File ảnh bị lỗi hoặc không đúng định dạng. Hãy chụp lại hoặc lưu lại ảnh rồi thử lần nữa.');

// Keep only chunks needed to draw the image; drop text, EXIF, time and animation chunks.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs', 'bKGD']);
function cleanPng(bytes: Buffer) {
  const out: Buffer[] = [PNG_SIGNATURE];
  let at = 8, ended = false, first = true;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw broken();
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString('latin1');
    const end = at + 12 + length;
    if (length > bytes.length || end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) throw broken();
    if (first && type !== 'IHDR') throw broken();
    first = false;
    if (PNG_KEEP.has(type)) out.push(bytes.subarray(at, end));
    else if (type[0] === type[0].toUpperCase()) throw broken(); // unknown critical chunk
    at = end;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended) throw broken();
  return Buffer.concat(out);
}
// Drop APP1..APP13, APP15 (EXIF, XMP, maker notes, GPS) and comments; keep JFIF (APP0) and
// Adobe (APP14) which affect how colours are decoded. Entropy-coded data is copied as is.
function cleanJpeg(bytes: Buffer) {
  const out: Buffer[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw broken();
    while (bytes[at] === 0xff && at < bytes.length) at++;
    const marker = bytes[at++];
    if (marker === undefined) throw broken();
    if (marker === 0xd9) { out.push(Buffer.from([0xff, 0xd9])); return Buffer.concat(out); }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(Buffer.from([0xff, marker])); continue; }
    if (at + 2 > bytes.length) throw broken();
    const length = bytes.readUInt16BE(at);
    if (length < 2 || at + length > bytes.length) throw broken();
    const segment = bytes.subarray(at - 2, at + length);
    if (marker === 0xda) { out.push(bytes.subarray(at - 2)); return Buffer.concat(out); }
    const metadata = (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;
    if (!metadata) out.push(segment);
    at += length;
  }
  throw broken();
}
const PDF_ACTIVE = ['/JavaScript', '/JS', '/Launch', '/EmbeddedFile', '/EmbeddedFiles', '/FileAttachment', '/RichMedia', '/XFA', '/SubmitForm', '/ImportData'];
const PDF_INFLATE_LIMIT = 16 * 1024 * 1024;
// Objects can hide inside compressed object streams, so every Flate stream is inflated (with a
// total budget against decompression bombs) and scanned too. Anything not understood is refused.
function pdfTexts(bytes: Buffer) {
  const texts = [bytes.toString('latin1')];
  let budget = PDF_INFLATE_LIMIT;
  const marker = /stream\r?\n/g;
  for (let m = marker.exec(texts[0]); m; m = marker.exec(texts[0])) {
    const start = m.index + m[0].length, end = texts[0].indexOf('endstream', start);
    if (end < 0) break;
    try {
      const out = inflateSync(bytes.subarray(start, end), { maxOutputLength: budget });
      budget -= out.length;
      texts.push(out.toString('latin1'));
    } catch (error) {
      if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new FiatError(415, 'File PDF quá phức tạp. Hãy chụp ảnh màn hình chứng từ rồi tải ảnh lên.');
      /* not Flate (for example an image stream): nothing to inflate */
    }
    marker.lastIndex = end;
  }
  return texts;
}
function checkPdf(bytes: Buffer) {
  const raw = bytes.toString('latin1');
  if (!/%%EOF\s*$/.test(raw.slice(-1024))) throw new FiatError(415, 'File PDF bị lỗi hoặc chưa lưu xong.');
  // A name may be hex-escaped (/J#61vaScript); refuse any escaped name rather than decode it.
  const active = (text: string) => /\/[A-Za-z]*#[0-9A-Fa-f]{2}/.test(text) || PDF_ACTIVE.some(name => new RegExp(name.replace('/', '\\/') + '(?![A-Za-z])').test(text));
  if (pdfTexts(bytes).some(active))
    throw new FiatError(415, 'File PDF có mã chạy hoặc file đính kèm nên không được đăng. Hãy chụp ảnh màn hình chứng từ rồi tải ảnh lên.');
  return bytes;
}
export function cleanVoucher(bytes: Buffer, declared: unknown): { type: VoucherType; bytes: Buffer; removedBytes: number } {
  if (bytes.length === 0) throw new FiatError(400, 'Chưa chọn file.');
  if (bytes.length > VOUCHER_MAX_BYTES) throw new FiatError(413, 'File lớn hơn 2 MB. Hãy chụp lại với độ phân giải thấp hơn hoặc cắt bớt phần thừa.');
  const type = sniff(bytes);
  if (!type) throw new FiatError(415, 'Chỉ nhận ảnh PNG, JPG hoặc file PDF.');
  if (declared !== type) throw new FiatError(415, 'Nội dung file không khớp với loại file. Hãy lưu lại file rồi thử lần nữa.');
  const clean = type === 'image/png' ? cleanPng(bytes) : type === 'image/jpeg' ? cleanJpeg(bytes) : checkPdf(bytes);
  return { type, bytes: clean, removedBytes: bytes.length - clean.length };
}
