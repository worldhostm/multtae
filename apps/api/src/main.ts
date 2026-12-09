import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json } from 'express';
import { AppModule } from './app.module';
import { ENV, type Env } from './config/env';
import { requestIdMiddleware } from './common/http/request-id.middleware';

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false, rawBody: true, bodyParser: false });
  const env = app.get<Env>(ENV);
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  // 7.3: 웹훅은 raw body 서명 검증
  app.use(json({ limit: '1mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: [env.WEB_ORIGIN, env.OWNER_ORIGIN].filter(Boolean),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Business-Id', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  });
  app.enableShutdownHooks();

  if (env.APP_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('multtae API').setVersion('v1').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc, { jsonDocumentUrl: 'api/openapi.json' });
  }
  return { app, env };
}

async function bootstrap() {
  const { app, env } = await createApp();
  await app.listen(env.PORT);
  new Logger('Bootstrap').log(`API listening on :${env.PORT} (${env.APP_ENV}, payments=${env.PAYMENT_PROVIDER}, live=${env.PAYMENTS_LIVE_ENABLED})`);
}

if (require.main === module) {
  bootstrap().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
