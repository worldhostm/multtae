import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { z } from 'zod';
import { bulkScheduleSchema, generateSchedulesSchema, productSchema, productUpdateSchema, recurrenceSchema, vesselSchema, type BulkScheduleInput, type ProductInput, type RecurrenceInput, type VesselInput } from '@multtae/shared';
import { Auth } from '../auth/auth.guard';
import { BusinessMember } from '../auth/business-member.guard';
import { CurrentMember } from '../auth/decorators';
import type { MemberContext } from '../auth/principal';
import { ProductService } from './product.service';

@Auth('user')
@BusinessMember('STAFF')
@Controller('owner')
export class OwnerProductController {
  constructor(private readonly products: ProductService) {}

  @Get('vessels') vessels(@CurrentMember() m: MemberContext) { return this.products.listVessels(m.businessId); }
  @Post('vessels') @BusinessMember('MANAGER')
  createVessel(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(vesselSchema)) b: VesselInput) { return this.products.createVessel(m, b); }
  @Patch('vessels/:id') @BusinessMember('MANAGER')
  updateVessel(@CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(vesselSchema.partial())) b: Partial<VesselInput>) { return this.products.updateVessel(m, id, b); }
  @Delete('vessels/:id') @BusinessMember('MANAGER') @HttpCode(204)
  async deleteVessel(@CurrentMember() m: MemberContext, @Param('id') id: string) { await this.products.deleteVessel(m, id); }

  @Get('products') list(@CurrentMember() m: MemberContext) { return this.products.listProducts(m.businessId); }
  @Get('products/:id') get(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.products.getProduct(m.businessId, id); }
  @Post('products') @BusinessMember('MANAGER')
  create(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(productSchema)) b: ProductInput) { return this.products.createProduct(m, b); }
  @Patch('products/:id') @BusinessMember('MANAGER')
  update(@CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(productUpdateSchema)) b: z.infer<typeof productUpdateSchema>) { return this.products.updateProduct(m, id, b); }
  @Post('products/:id/duplicate') @BusinessMember('MANAGER')
  duplicate(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.products.duplicateProduct(m, id); }
  @Delete('products/:id') @BusinessMember('MANAGER') @HttpCode(204)
  async remove(@CurrentMember() m: MemberContext, @Param('id') id: string) { await this.products.deleteProduct(m, id); }

  @Get('products/:id/recurrences') recurrences(@CurrentMember() m: MemberContext, @Param('id') id: string) { return this.products.listRecurrences(m.businessId, id); }
  @Post('products/:id/recurrences') @BusinessMember('MANAGER')
  createRecurrence(@CurrentMember() m: MemberContext, @Param('id') id: string, @Body(new ZodValidationPipe(recurrenceSchema)) b: RecurrenceInput) { return this.products.createRecurrence(m, id, b); }
  @Delete('products/:id/recurrences/:rid') @BusinessMember('MANAGER') @HttpCode(204)
  async deleteRecurrence(@CurrentMember() m: MemberContext, @Param('id') id: string, @Param('rid') rid: string) { await this.products.deleteRecurrence(m, id, rid); }

  @Post('schedules/generate') @BusinessMember('MANAGER')
  generate(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(generateSchedulesSchema)) b: z.infer<typeof generateSchedulesSchema>) {
    return this.products.generateSchedules(m.businessId, b.daysAhead, b.productId);
  }
  @Post('schedules/bulk') @BusinessMember('MANAGER')
  bulk(@CurrentMember() m: MemberContext, @Body(new ZodValidationPipe(bulkScheduleSchema)) b: BulkScheduleInput) { return this.products.bulk(m, b); }

  @Get('calendar') calendar(@CurrentMember() m: MemberContext, @Query('month') month: string) { return this.products.calendar(m.businessId, month); }
}
