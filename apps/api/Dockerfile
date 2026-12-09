# syntax=docker/dockerfile:1
FROM node:22.21.1-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.20.0 --activate
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
RUN pnpm install --frozen-lockfile --filter @multtae/api...

FROM deps AS build
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @multtae/shared build && pnpm --filter @multtae/api prisma:generate && pnpm --filter @multtae/api build

FROM base AS runtime
ENV NODE_ENV=production TZ=UTC
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
EXPOSE 4000
# Railway pre-deploy: pnpm prisma:migrate
CMD ["node", "dist/main.js"]
