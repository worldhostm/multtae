import { PutObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { PresignResult, StoragePort } from './storage.port';

/** Cloudflare R2 (S3 호환). Presigned PUT, Content-Type·Content-Length 고정 */
export class R2Storage implements StoragePort {
  private readonly client: S3Client;
  constructor(private readonly cfg: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string; publicBaseUrl?: string }) {
    this.client = new S3Client({ region: 'auto', endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`, credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } });
  }
  async presignUpload(p: { key: string; contentType: string; maxBytes: number; isPublic: boolean; expiresSec: number }): Promise<PresignResult> {
    const cmd = new PutObjectCommand({ Bucket: this.cfg.bucket, Key: p.key, ContentType: p.contentType });
    const uploadUrl = await getSignedUrl(this.client, cmd, { expiresIn: p.expiresSec });
    return { key: p.key, uploadUrl, method: 'PUT', headers: { 'Content-Type': p.contentType }, expiresAt: new Date(Date.now() + p.expiresSec * 1000), publicUrl: p.isPublic && this.cfg.publicBaseUrl ? `${this.cfg.publicBaseUrl}/${p.key}` : null };
  }
  async presignDownload(key: string, expiresSec: number) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }), { expiresIn: expiresSec });
  }
}

/** local/test: 실제 저장소 없이 흐름만 검증 */
export class StubStorage implements StoragePort {
  async presignUpload(p: { key: string; contentType: string; isPublic: boolean; expiresSec: number }): Promise<PresignResult> {
    return { key: p.key, uploadUrl: `http://localhost:4000/__stub-upload/${encodeURIComponent(p.key)}`, method: 'PUT', headers: { 'Content-Type': p.contentType }, expiresAt: new Date(Date.now() + p.expiresSec * 1000), publicUrl: p.isPublic ? `http://localhost:4000/__stub/${p.key}` : null };
  }
  async presignDownload(key: string) {
    return `http://localhost:4000/__stub-download/${encodeURIComponent(key)}`;
  }
}
