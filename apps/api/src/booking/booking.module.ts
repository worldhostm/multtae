import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationModule } from '../notification/notification.module';
import { PaymentModule } from '../payment/payment.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { BookingCoreModule } from './core/booking-core.module';
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';
import { DecisionService } from './decision.service';
import { OwnerBookingController } from './owner-booking.controller';
import { OwnerBookingService } from './owner-booking.service';

@Module({
  imports: [InventoryModule, NotificationModule, PaymentModule, RealtimeModule, BookingCoreModule],
  controllers: [BookingController, OwnerBookingController],
  providers: [BookingService, OwnerBookingService, DecisionService],
  exports: [BookingService, OwnerBookingService, DecisionService],
})
export class BookingModule {}
