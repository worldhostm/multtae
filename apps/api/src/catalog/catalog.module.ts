import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { BusinessService } from './business.service';
import { ProductService } from './product.service';
import { AdminBusinessController, OwnerBusinessController } from './owner-business.controller';
import { OwnerProductController } from './owner-product.controller';

@Module({
  imports: [InventoryModule],
  controllers: [OwnerBusinessController, AdminBusinessController, OwnerProductController],
  providers: [BusinessService, ProductService],
  exports: [BusinessService, ProductService],
})
export class CatalogModule {}
