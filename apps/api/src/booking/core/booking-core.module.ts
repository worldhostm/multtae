import { Global, Module } from '@nestjs/common';
import { BookingTransitionService } from './transition.service';

@Global()
@Module({ providers: [BookingTransitionService], exports: [BookingTransitionService] })
export class BookingCoreModule {}
