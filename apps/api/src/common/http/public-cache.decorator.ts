import { applyDecorators, Header } from '@nestjs/common';

export const PublicCache = (seconds: number) =>
  applyDecorators(Header('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=30`));
