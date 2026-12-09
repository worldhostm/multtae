import { Logger } from '@nestjs/common';
import type { SendResult, SmsSender } from './ports';

/**
 * 솔라피 SMS 어댑터 자리. 파일럿 시작 시 대행사 계약 후 HMAC 인증·발송 API를 연결한다 (9장).
 * 계약 전에는 사용하지 않으며 호출 시 명시적으로 실패한다.
 */
export class SolapiSmsAdapter implements SmsSender {
  private readonly log = new Logger('SMS(solapi)');
  constructor(private readonly apiKey: string, private readonly sender: string) {}
  async sendSms(_to: string, _text: string): Promise<SendResult> {
    if (!this.apiKey || !this.sender) return { accepted: false, error: 'solapi not configured' };
    this.log.error('Solapi adapter not implemented: 계약·키 확인 후 구현');
    return { accepted: false, error: 'not implemented' };
  }
}
