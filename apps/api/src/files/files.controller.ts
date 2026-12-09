import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ZodValidationPipe } from 'nestjs-zod';
import { Auth } from '../auth/auth.guard';
import { BusinessMember } from '../auth/business-member.guard';
import { CurrentMember } from '../auth/decorators';
import { ROLE_RANK, type MemberContext } from '../auth/principal';
import { DomainError, forbidden } from '../common/errors/domain.error';
import { PrismaService } from '../prisma/prisma.service';
import { FILE_RULES, STORAGE, type FileKind, type StoragePort } from './storage.port';

const presignSchema = z.object({
  kind: z.enum(['PRODUCT_IMAGE', 'BUSINESS_IMAGE', 'BIZ_REG']),
  contentType: z.string().max(100),
  sizeBytes: z.number().int().positive(),
  ext: z.string().regex(/^[a-z0-9]{2,5}$/),
});

/** 7.1 POST /files/presign — 권한 검증 후 서버가 키를 생성. 업로드 완료 검증 전 공개하지 않는다(클라이언트는 key만 저장). */
@Auth('user')
@BusinessMember('STAFF')
@Controller('files')
export class FilesController {
  constructor(@Inject(STORAGE) private readonly storage: StoragePort, private readonly prisma: PrismaService) {}

  @Post('presign')
  async presign(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(presignSchema)) body: z.infer<typeof presignSchema>) {
    const rule = FILE_RULES[body.kind as FileKind];
    if (ROLE_RANK[m.role] < ROLE_RANK[rule.minRole]) throw forbidden(`${rule.minRole} 이상 권한이 필요해요`);
    if (!rule.mimes.includes(body.contentType)) throw new DomainError('VALIDATION', '허용되지 않는 파일 형식이에요', { allowed: rule.mimes });
    if (body.sizeBytes > rule.maxBytes) throw new DomainError('VALIDATION', `파일은 ${Math.floor(rule.maxBytes / 1024 / 1024)}MB 이하여야 해요`);
    const key = `${rule.prefix}/${m.businessId}/${randomUUID()}.${body.ext}`;
    const r = await this.storage.presignUpload({ key, contentType: body.contentType, maxBytes: rule.maxBytes, isPublic: rule.isPublic, expiresSec: 300 });
    if (!rule.isPublic) await this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'file', targetId: key, action: 'FILE_PRESIGN_PRIVATE' } });
    return r;
  }

  /** private 파일 단기 서명 URL + 조회 감사 (11.2) */
  @Get('download-url')
  @BusinessMember('OWNER')
  async download(@CurrentMember() m: MemberContext, @Query('key') key: string) {
    if (!key?.startsWith(`private/biz-reg/${m.businessId}/`)) throw forbidden('이 파일에 접근할 수 없어요');
    await this.prisma.auditLog.create({ data: { actorId: m.userId, actorType: m.role, businessId: m.businessId, targetType: 'file', targetId: key, action: 'FILE_DOWNLOAD_PRIVATE' } });
    return { url: await this.storage.presignDownload(key, 60) };
  }
}
