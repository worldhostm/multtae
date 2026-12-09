import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PublicController } from './public.controller';

@Module({ imports: [InventoryModule], controllers: [PublicController] })
export class PublicModule {}
