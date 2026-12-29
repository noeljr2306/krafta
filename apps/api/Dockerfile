# The API as a production container. Build it from the repository root:
#   docker build -f apps/api/Dockerfile -t krafta-api .
# Deploying: docs/backend/deploy.md. The files it can copy are listed in .dockerignore.

FROM node:22-bookworm-slim AS base
# Prisma needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/api-client/package.json packages/api-client/
# Installing generates the Prisma client from the schema.
COPY apps/api/prisma apps/api/prisma

FROM base AS build
RUN --mount=type=cache,target=/root/.npm npm ci --workspace api --no-audit --no-fund
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/
COPY apps/api/src apps/api/src
RUN npm run build -w api

FROM base
ENV NODE_ENV=production CHECKPOINT_DISABLE=1 NO_UPDATE_NOTIFIER=1
RUN --mount=type=cache,target=/root/.npm npm ci --workspace api --omit=dev --no-audit --no-fund
COPY --from=build /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
# Render needs this directory to open a shell in the running container.
RUN mkdir -m 0700 /home/node/.ssh
EXPOSE 4000
# Node itself, not npm, so that it receives SIGTERM and can finish what it is doing.
CMD ["node", "dist/main.js"]
