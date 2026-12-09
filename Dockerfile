FROM node:24-alpine

ARG NODE_OPTIONS="--max-old-space-size=1536"
ENV NODE_OPTIONS="${NODE_OPTIONS}"
ARG DATABASE_CONFIGURED=true
ENV NEXT_PUBLIC_DATABASE_CHECK=${DATABASE_CONFIGURED}
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /usr/src/app

RUN corepack enable
RUN corepack prepare pnpm@11.22.0 --activate

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node prisma ./prisma/

RUN pnpm install --frozen-lockfile

RUN pnpm exec prisma generate

COPY --chown=node:node . .

ENV SESSION_SECRET="dummy_build_secret_mindestens_32_zeichen_lang_12345"
ENV DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy"
ENV NEXTAUTH_URL="http://localhost:3000"

RUN --mount=type=cache,target=/usr/src/app/.next/cache \
    pnpm run build

RUN chown -R node:node /usr/src/app

COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

USER node

EXPOSE 3000

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["pnpm", "run", "start"]
