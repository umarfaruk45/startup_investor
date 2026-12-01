import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { connect } from 'node:net';
import * as path from 'node:path';
import { AppConfig, CONFIG } from '../config';

/** Upload limits (ADR-007 amendment, D-40). */
export const ALLOWED_MIME_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Checks the file's first bytes, so a renamed .exe cannot pass as a PDF. */
export function sniffMatchesMime(buf: Buffer, mime: string): boolean {
  const starts = (sig: number[]) => sig.every((b, i) => buf[i] === b);
  switch (ALLOWED_MIME_TYPES[mime]) {
    case 'pdf':
      return starts([0x25, 0x50, 0x44, 0x46]); // %PDF
    case 'png':
      return starts([0x89, 0x50, 0x4e, 0x47]);
    case 'jpg':
      return starts([0xff, 0xd8, 0xff]);
    case 'pptx':
    case 'xlsx':
    case 'docx':
      return starts([0x50, 0x4b, 0x03, 0x04]); // zip container
    default:
      return false;
  }
}

/**
 * Private file storage. This implementation writes to local disk; production
 * should use encrypted S3-compatible storage (ADR-007). Same interface.
 */
@Injectable()
export class StorageService {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  private resolve(key: string) {
    if (!/^[a-z0-9/_-]+$/i.test(key)) throw new Error('invalid storage key');
    return path.join(this.config.STORAGE_DIR, key);
  }
  async put(key: string, data: Buffer) {
    const p = this.resolve(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { mode: 0o600 });
  }
  get(key: string) {
    return fs.readFile(this.resolve(key));
  }
  async delete(key: string) {
    await fs.rm(this.resolve(key), { force: true });
  }
}

export type ScanResult = 'clean' | 'infected' | 'failed';

/** Virus scanning before any file can be viewed (D-40). clamav = clamd INSTREAM over TCP. */
@Injectable()
export class VirusScanner {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  async scan(data: Buffer): Promise<ScanResult> {
    if (this.config.VIRUS_SCANNER === 'dev') {
      return data.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? 'infected' : 'clean';
    }
    return this.clamd(data);
  }

  private clamd(data: Buffer): Promise<ScanResult> {
    return new Promise((resolve) => {
      const socket = connect(this.config.CLAMAV_PORT, this.config.CLAMAV_HOST);
      let reply = '';
      socket.setTimeout(60_000, () => {
        socket.destroy();
        resolve('failed');
      });
      socket.on('error', () => resolve('failed'));
      socket.on('data', (d) => (reply += d.toString()));
      socket.on('end', () => resolve(/OK\0?$/.test(reply.trim()) ? 'clean' : /FOUND/.test(reply) ? 'infected' : 'failed'));
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < data.length; i += 64 * 1024) {
          const chunk = data.subarray(i, i + 64 * 1024);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          socket.write(len);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4)); // zero-length chunk ends the stream
      });
    });
  }
}

/** Short-lived signed file URLs (ADR-007: about 5 minutes). */
@Injectable()
export class FileUrlSigner {
  static readonly TTL_SECONDS = 300;
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  sign(documentId: string, viewerUserId: string, now = Date.now()): string {
    const exp = Math.floor(now / 1000) + FileUrlSigner.TTL_SECONDS;
    const body = Buffer.from(JSON.stringify({ d: documentId, v: viewerUserId, exp })).toString('base64url');
    return `${body}.${this.mac(body)}`;
  }

  verify(token: string, now = Date.now()): { documentId: string; viewerUserId: string } | null {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const a = Buffer.from(this.mac(body));
    const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (now / 1000 >= p.exp) return null;
    return { documentId: p.d, viewerUserId: p.v };
  }

  private mac(body: string) {
    return createHmac('sha256', this.config.LINK_SIGNING_SECRET).update(`file:${body}`).digest('base64url');
  }
}

/** Text for the AI pre-check. PDFs via unpdf; other types are left to the reviewer. */
export async function extractText(data: Buffer, mime: string): Promise<string> {
  if (mime !== 'application/pdf') return '';
  // unpdf is ESM-only; load it without TypeScript turning the import into require().
  type Unpdf = {
    getDocumentProxy(data: Uint8Array): Promise<unknown>;
    extractText(pdf: unknown, opts: { mergePages: true }): Promise<{ text: string }>;
  };
  const load = new Function('m', 'return import(m)') as (m: string) => Promise<Unpdf>;
  try {
    const { extractText: pdfText, getDocumentProxy } = await load('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await pdfText(pdf, { mergePages: true });
    return text;
  } catch {
    return ''; // unreadable PDF: the reviewer reads it by hand
  }
}
