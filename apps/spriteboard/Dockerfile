FROM node:20-bookworm-slim AS builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --workspace=@boardstack/shared --workspace=spriteboard --include-workspace-root=false --no-audit --no-fund

COPY packages/shared ./packages/shared
RUN npm run build --workspace=@boardstack/shared

COPY apps/spriteboard/tsconfig*.json ./apps/spriteboard/
COPY apps/spriteboard/vite.config.ts ./apps/spriteboard/
COPY apps/spriteboard/index.html ./apps/spriteboard/
COPY apps/spriteboard/public ./apps/spriteboard/public
COPY apps/spriteboard/client ./apps/spriteboard/client
COPY apps/spriteboard/src ./apps/spriteboard/src

RUN npm run build --workspace=spriteboard

FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3002
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --omit=dev --workspace=@boardstack/shared --workspace=spriteboard --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/apps/spriteboard/dist ./apps/spriteboard/dist
COPY --from=builder /workspace/apps/spriteboard/public ./apps/spriteboard/public

RUN mkdir -p /app/logs && chown -R node:node /app/logs

USER node
EXPOSE 3002

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3002) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

CMD ["node", "apps/spriteboard/dist/server/index.js"]
