import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { and, eq, isNull, lte } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { REQUIRED_DOCUMENTS } from '@sip/domain';
import { AuthUser } from '../common/auth';
import { DB, Db, schema } from '../db/db.module';
import { JobsService } from '../jobs/jobs.service';
import { AccessService } from '../profiles/access.service';
import {
  ALLOWED_MIME_TYPES,
  extractText,
  FileUrlSigner,
  MAX_UPLOAD_BYTES,
  sniffMatchesMime,
  StorageService,
  VirusScanner,
} from './files';

export const DOCUMENT_TYPES = [...REQUIRED_DOCUMENTS, 'other'] as const;
type ScannedListener = (doc: typeof schema.documents.$inferSelect) => Promise<void>;

@Injectable()
export class DocumentsService implements OnModuleInit {
  private readonly scannedListeners: ScannedListener[] = [];

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: StorageService,
    private readonly scanner: VirusScanner,
    private readonly signer: FileUrlSigner,
    private readonly jobs: JobsService,
    private readonly access: AccessService,
  ) {}

  onModuleInit() {
    this.jobs.register('scan-document', (d) => this.scan(d.documentId));
  }

  /** Readiness listens for scans so a check can move on once every document is clean. */
  onScanned(listener: ScannedListener) {
    this.scannedListeners.push(listener);
  }

  async upload(
    user: AuthUser,
    input: { startupId: string; type: string; readinessCheckId?: string | null; allowDownload?: boolean },
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
  ) {
    await this.access.assertStartupEditor(user, input.startupId);
    if (!file) throw new BadRequestException('file is required');
    if (!(DOCUMENT_TYPES as readonly string[]).includes(input.type)) throw new BadRequestException('unknown document type');
    if (!ALLOWED_MIME_TYPES[file.mimetype]) throw new BadRequestException('only PDF, PPTX, XLSX, DOCX, PNG and JPG files are accepted');
    if (file.size > MAX_UPLOAD_BYTES) throw new BadRequestException('files can be at most 25 MB');
    if (!sniffMatchesMime(file.buffer, file.mimetype)) throw new BadRequestException('file content does not match its type');

    if (input.readinessCheckId) {
      const [check] = await this.db.select().from(schema.readinessChecks).where(eq(schema.readinessChecks.id, input.readinessCheckId));
      if (!check || check.startupId !== input.startupId) throw new NotFoundException('readiness check not found');
      if (!['paid', 'recheck_requested'].includes(check.status)) throw new BadRequestException('this check is not accepting documents');
    }

    const id = randomUUID();
    const storageKey = `startups/${input.startupId}/${id}`;
    await this.storage.put(storageKey, file.buffer);
    const [doc] = await this.db
      .insert(schema.documents)
      .values({
        id,
        startupId: input.startupId,
        readinessCheckId: input.readinessCheckId ?? null,
        type: input.type,
        filename: file.originalname.replace(/[^\w.\- ]/g, '_').slice(0, 200),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey,
        allowDownload: input.allowDownload ?? false,
        uploadedBy: user.id,
      })
      .returning();
    await this.jobs.enqueue('scan-document', { documentId: id });
    const [fresh] = await this.db.select().from(schema.documents).where(eq(schema.documents.id, id));
    return fresh ?? doc!;
  }

  async scan(documentId: string) {
    const [doc] = await this.db.select().from(schema.documents).where(eq(schema.documents.id, documentId));
    if (!doc || doc.scanStatus !== 'scanning') return;
    const result = await this.scanner.scan(await this.storage.get(doc.storageKey));
    const [updated] = await this.db
      .update(schema.documents)
      .set({ scanStatus: result })
      .where(eq(schema.documents.id, documentId))
      .returning();
    if (result === 'infected') await this.storage.delete(doc.storageKey);
    if (result === 'failed') throw new Error(`scan failed for ${documentId}`); // retried by the queue
    for (const l of this.scannedListeners) await l(updated!);
  }

  async listForStartup(user: AuthUser, startupId: string) {
    await this.access.assertStartupViewer(user, startupId);
    return this.db
      .select({
        id: schema.documents.id,
        type: schema.documents.type,
        filename: schema.documents.filename,
        scanStatus: schema.documents.scanStatus,
        readinessCheckId: schema.documents.readinessCheckId,
        createdAt: schema.documents.createdAt,
      })
      .from(schema.documents)
      .where(and(eq(schema.documents.startupId, startupId), isNull(schema.documents.deletedAt)));
  }

  /** Short-lived signed URL, only after the access check and only for clean files. */
  async viewUrl(user: AuthUser, documentId: string) {
    const doc = await this.get(documentId);
    await this.access.assertDocumentViewer(user, doc);
    if (doc.scanStatus !== 'clean') throw new ForbiddenException('this file has not passed the virus scan');
    return { url: `/files/${this.signer.sign(doc.id, user.id)}`, expiresInSeconds: FileUrlSigner.TTL_SECONDS };
  }

  /** Serves a file for a signed URL and records the view (who, which file, when). */
  async openSigned(token: string) {
    const v = this.signer.verify(token);
    if (!v) throw new ForbiddenException('link expired or invalid');
    const doc = await this.get(v.documentId);
    if (doc.scanStatus !== 'clean') throw new ForbiddenException('file not available');
    await this.db.insert(schema.documentViews).values({ documentId: doc.id, viewerUserId: v.viewerUserId });
    return { doc, data: await this.storage.get(doc.storageKey) };
  }

  async textFor(doc: typeof schema.documents.$inferSelect) {
    return extractText(await this.storage.get(doc.storageKey), doc.mimeType);
  }

  /** Retention (D-40): delete readiness documents whose time is up. */
  async deleteExpired(now = new Date()) {
    const due = await this.db
      .select()
      .from(schema.documents)
      .where(and(lte(schema.documents.deleteAfter, now), isNull(schema.documents.deletedAt)));
    for (const d of due) {
      await this.storage.delete(d.storageKey);
      await this.db.update(schema.documents).set({ deletedAt: now }).where(eq(schema.documents.id, d.id));
    }
    return due.length;
  }

  private async get(id: string) {
    const [doc] = await this.db.select().from(schema.documents).where(eq(schema.documents.id, id));
    if (!doc || doc.deletedAt) throw new NotFoundException('document not found');
    return doc;
  }
}
