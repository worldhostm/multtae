export type FileKind = 'PRODUCT_IMAGE' | 'BUSINESS_IMAGE' | 'BIZ_REG';

export interface PresignResult {
  key: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: Date;
  /** 공개 파일만. private는 null */
  publicUrl: string | null;
}

export interface StoragePort {
  presignUpload(p: { key: string; contentType: string; maxBytes: number; isPublic: boolean; expiresSec: number }): Promise<PresignResult>;
  presignDownload(key: string, expiresSec: number): Promise<string>;
}
export const STORAGE = Symbol('STORAGE');

/** 11.2: 공개 사진과 증빙은 접두사(버킷 정책)로 분리. MIME·용량·만료 제한 */
export const FILE_RULES: Record<FileKind, { prefix: string; isPublic: boolean; mimes: string[]; maxBytes: number; minRole: 'STAFF' | 'MANAGER' | 'OWNER' }> = {
  PRODUCT_IMAGE: { prefix: 'public/products', isPublic: true, mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 8 * 1024 * 1024, minRole: 'MANAGER' },
  BUSINESS_IMAGE: { prefix: 'public/businesses', isPublic: true, mimes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 8 * 1024 * 1024, minRole: 'MANAGER' },
  BIZ_REG: { prefix: 'private/biz-reg', isPublic: false, mimes: ['image/jpeg', 'image/png', 'application/pdf'], maxBytes: 10 * 1024 * 1024, minRole: 'OWNER' },
};
