import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService, isUniqueViolation } from '../../prisma/prisma.service';
import { DomainError } from '../errors/domain.error';

export interface IdemScope {
  principalScope: string; // user:<id> | guest:<phone> | business:<id>:user:<id>
  route: string;
  key: string;
}

export interface StoredResponse {
  statusCode: number;
  body: unknown;
  resourceId?: string | null;
}

/**
 * 7.3: 같은 키·같은 본문은 원결과, 다른 본문은 409, 실행 중은 409(재조회 경로 포함).
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  hashBody(body: unknown): string {
    return createHash('sha256').update(JSON.stringify(body ?? null)).digest('hex');
  }

  /** 시작: 새 레코드 생성 또는 기존 결과 반환 */
  async begin(scope: IdemScope, requestHash: string, ttlHours = 24): Promise<{ replay?: StoredResponse }> {
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
    try {
      await this.prisma.idempotencyRequest.create({
        data: { ...scope, requestHash, expiresAt, status: 'IN_PROGRESS' },
      });
      return {};
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
    const existing = await this.prisma.idempotencyRequest.findUnique({
      where: { principalScope_route_key: scope },
    });
    if (!existing) return {};
    if (existing.requestHash !== requestHash) {
      throw new DomainError('IDEMPOTENCY_CONFLICT', '같은 Idempotency-Key로 다른 요청이 이미 처리되었어요');
    }
    if (existing.status === 'IN_PROGRESS') {
      // 15초 넘게 진행 중이면 프로세스 사망 가능 → 재시도 허용
      if (Date.now() - existing.createdAt.getTime() > 15_000) {
        await this.prisma.idempotencyRequest.update({ where: { id: existing.id }, data: { createdAt: new Date() } });
        return {};
      }
      throw new DomainError('IDEMPOTENCY_IN_PROGRESS', '같은 요청이 처리 중이에요. 잠시 후 결과를 다시 조회해 주세요', { resourceId: existing.resourceId }, true);
    }
    return { replay: { statusCode: existing.statusCode ?? 200, body: existing.response, resourceId: existing.resourceId } };
  }

  async complete(scope: IdemScope, result: StoredResponse) {
    await this.prisma.idempotencyRequest.update({
      where: { principalScope_route_key: scope },
      data: { status: 'COMPLETED', statusCode: result.statusCode, response: (result.body ?? null) as any, resourceId: result.resourceId ?? null },
    });
  }

  async abort(scope: IdemScope) {
    await this.prisma.idempotencyRequest.deleteMany({ where: { ...scope, status: 'IN_PROGRESS' } });
  }

  /** 컨트롤러용 헬퍼: 키 필수, 실행, 저장 */
  async run<T>(scope: IdemScope, body: unknown, fn: () => Promise<T>, statusCode = 201): Promise<{ statusCode: number; body: T }> {
    if (!scope.key) throw new DomainError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key 헤더가 필요해요');
    if (scope.key.length > 128) throw new DomainError('VALIDATION', 'Idempotency-Key가 너무 길어요');
    const hash = this.hashBody(body);
    const { replay } = await this.begin(scope, hash);
    if (replay) return { statusCode: replay.statusCode, body: replay.body as T };
    try {
      const result = await fn();
      await this.complete(scope, { statusCode, body: result, resourceId: (result as any)?.id ?? (result as any)?.operationId ?? null });
      return { statusCode, body: result };
    } catch (e) {
      await this.abort(scope).catch(() => undefined);
      throw e;
    }
  }
}
