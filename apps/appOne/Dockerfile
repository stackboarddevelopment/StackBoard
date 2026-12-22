FROM node:20-bookworm-slim AS builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/appOne/package.json ./apps/appOne/package.json
RUN npm ci --workspace=@boardstack/shared --workspace=app-one --include-workspace-root=false --no-audit --no-fund

COPY packages/shared ./packages/shared
RUN npm run build --workspace=@boardstack/shared

COPY apps/appOne/tsconfig*.json ./apps/appOne/
COPY apps/appOne/vite.config.ts ./apps/appOne/
COPY apps/appOne/index.html ./apps/appOne/
COPY apps/appOne/public ./apps/appOne/public
COPY apps/appOne/client ./apps/appOne/client
COPY apps/appOne/src ./apps/appOne/src

RUN npm run build --workspace=app-one

FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/appOne/package.json ./apps/appOne/package.json
RUN npm ci --omit=dev --workspace=@boardstack/shared --workspace=app-one --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/apps/appOne/dist ./apps/appOne/dist
COPY --from=builder /workspace/apps/appOne/public ./apps/appOne/public

RUN mkdir -p /app/logs && chown -R node:node /app/logs

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

CMD ["node", "apps/appOne/dist/server/index.js"]
