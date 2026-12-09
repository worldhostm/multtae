import { Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationModule } from '../notification/notification.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { BookingCoreModule } from '../booking/core/booking-core.module';
import { FakeGateway } from './adapters/fake.gateway';
import { PAYMENT_GATEWAY } from './adapters/gateway.port';
import { TossGateway } from './adapters/toss.gateway';
import { PaymentController } from './payment.controller';
import { PaymentLinkService } from './payment-link.service';
import { PaymentService } from './payment.service';
import { RefundService } from './refund.service';

@Module({
  imports: [InventoryModule, NotificationModule, RealtimeModule, BookingCoreModule],
  controllers: [PaymentController],
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [ENV],
      useFactory: (env: Env) => (env.PAYMENT_PROVIDER === 'toss' ? new TossGateway(env.TOSS_SECRET_KEY!, env.TOSS_WEBHOOK_SECRET) : new FakeGateway()),
    },
    PaymentService,
    RefundService,
    PaymentLinkService,
  ],
  exports: [PaymentService, RefundService, PaymentLinkService, PAYMENT_GATEWAY],
})
export class PaymentModule {}
