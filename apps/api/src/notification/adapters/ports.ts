export interface SendResult {
  accepted: boolean;
  providerMsgId?: string;
  error?: string;
}

export interface SmsSender {
  sendSms(to: string, text: string): Promise<SendResult>;
}
export interface AlimtalkSender {
  sendAlimtalk(to: string, templateCode: string, text: string, vars: Record<string, string>): Promise<SendResult>;
}
export interface PushSender {
  sendWebPush(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: { title: string; body: string; url?: string }): Promise<SendResult & { gone?: boolean }>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
export const ALIMTALK_SENDER = Symbol('ALIMTALK_SENDER');
export const PUSH_SENDER = Symbol('PUSH_SENDER');
