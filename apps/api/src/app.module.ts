import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { IdempotencyModule } from './common/idempotency/idempotency.module';
import { AllExceptionsFilter } from './common/errors/http-exception.filter';
import { NoStoreInterceptor } from './common/http/no-store.interceptor';
import { HealthController } from './health/health.controller';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { BusinessMemberGuard } from './auth/business-member.guard';
import { OutboxModule } from './outbox/outbox.module';
import { NotificationModule } from './notification/notification.module';
import { RealtimeModule } from './realtime/realtime.module';
import { CatalogModule } from './catalog/catalog.module';
import { BookingModule } from './booking/booking.module';
import { PaymentModule } from './payment/payment.module';
import { JobsModule } from './jobs/jobs.module';
import { PublicModule } from './public/public.module';
import { FilesModule } from './files/files.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    IdempotencyModule,
    OutboxModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    NotificationModule,
    AuthModule,
    RealtimeModule,
    CatalogModule,
    PublicModule,
    BookingModule,
    PaymentModule,
    JobsModule,
    FilesModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: NoStoreInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: BusinessMemberGuard },
  ],
})
export class AppModule {}
