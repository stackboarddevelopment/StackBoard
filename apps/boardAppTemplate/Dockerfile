FROM node:20-bookworm-slim AS builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --workspace=@boardstack/shared --workspace=board-app-template --include-workspace-root=false --no-audit --no-fund

COPY packages/shared ./packages/shared
RUN npm run build --workspace=@boardstack/shared

COPY apps/boardAppTemplate/tsconfig*.json ./apps/boardAppTemplate/
COPY apps/boardAppTemplate/vite.config.ts ./apps/boardAppTemplate/
COPY apps/boardAppTemplate/index.html ./apps/boardAppTemplate/
COPY apps/boardAppTemplate/public ./apps/boardAppTemplate/public
COPY apps/boardAppTemplate/client ./apps/boardAppTemplate/client
COPY apps/boardAppTemplate/src ./apps/boardAppTemplate/src

RUN npm run build --workspace=board-app-template

FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --omit=dev --workspace=@boardstack/shared --workspace=board-app-template --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/apps/boardAppTemplate/dist ./apps/boardAppTemplate/dist
COPY --from=builder /workspace/apps/boardAppTemplate/public ./apps/boardAppTemplate/public

RUN mkdir -p /app/logs && chown -R node:node /app/logs

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

CMD ["node", "apps/boardAppTemplate/dist/server/index.js"]
