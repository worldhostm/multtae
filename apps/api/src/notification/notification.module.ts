import { Module } from '@nestjs/common';
import { ConsoleAlimtalkAdapter, ConsolePushAdapter, ConsoleSmsAdapter } from './adapters/console.adapters';
import { ALIMTALK_SENDER, PUSH_SENDER, SMS_SENDER } from './adapters/ports';
import { NotificationService } from './notification.service';
import { ENV, type Env } from '../config/env';
import { SolapiSmsAdapter } from './adapters/solapi.adapter';

@Module({
  providers: [
    {
      provide: SMS_SENDER,
      inject: [ENV],
      useFactory: (env: Env) => (env.SMS_PROVIDER === 'solapi' ? new SolapiSmsAdapter(env.SMS_API_KEY ?? '', env.SMS_SENDER ?? '') : new ConsoleSmsAdapter()),
    },
    { provide: ALIMTALK_SENDER, inject: [ENV], useFactory: (_env: Env) => new ConsoleAlimtalkAdapter() },
    { provide: PUSH_SENDER, inject: [ENV], useFactory: (_env: Env) => new ConsolePushAdapter() },
    NotificationService,
  ],
  exports: [SMS_SENDER, ALIMTALK_SENDER, PUSH_SENDER, NotificationService],
})
export class NotificationModule {}
