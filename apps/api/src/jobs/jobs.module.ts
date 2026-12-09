import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationModule } from '../notification/notification.module';
import { PaymentModule } from '../payment/payment.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { JobsService } from './jobs.service';

@Module({ imports: [InventoryModule, NotificationModule, PaymentModule, RealtimeModule, CatalogModule], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
