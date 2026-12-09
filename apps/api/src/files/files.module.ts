import { Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { FilesController } from './files.controller';
import { R2Storage, StubStorage } from './r2.storage';
import { STORAGE } from './storage.port';

@Module({
  controllers: [FilesController],
  providers: [{
    provide: STORAGE,
    inject: [ENV],
    useFactory: (env: Env) => env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET
      ? new R2Storage({ accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket: env.R2_BUCKET, publicBaseUrl: env.R2_PUBLIC_BASE_URL })
      : new StubStorage(),
  }],
})
export class FilesModule {}
