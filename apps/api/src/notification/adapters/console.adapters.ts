import { Logger } from '@nestjs/common';
import type { AlimtalkSender, PushSender, SendResult, SmsSender } from './ports';

/** local/test 전용. OTP 코드 등 비밀은 마스킹하지 않고 콘솔에만 남긴다(production 금지, env.ts 검증). */
export class ConsoleSmsAdapter implements SmsSender {
  private readonly log = new Logger('SMS(console)');
  async sendSms(to: string, text: string): Promise<SendResult> {
    this.log.log(`→ ${mask(to)} :: ${text}`);
    return { accepted: true, providerMsgId: `console-${Date.now()}` };
  }
}
export class ConsoleAlimtalkAdapter implements AlimtalkSender {
  private readonly log = new Logger('Alimtalk(console)');
  async sendAlimtalk(to: string, templateCode: string, text: string): Promise<SendResult> {
    this.log.log(`→ ${mask(to)} [${templateCode}] :: ${text}`);
    return { accepted: true, providerMsgId: `console-${Date.now()}` };
  }
}
export class ConsolePushAdapter implements PushSender {
  private readonly log = new Logger('WebPush(console)');
  async sendWebPush(sub: { endpoint: string }, payload: { title: string; body: string }) {
    this.log.log(`→ ${sub.endpoint.slice(0, 32)}… :: ${payload.title} / ${payload.body}`);
    return { accepted: true };
  }
}

export function mask(phone: string): string {
  return phone.length > 6 ? `${phone.slice(0, 5)}****${phone.slice(-2)}` : '***';
}
