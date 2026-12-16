FROM node:20-bookworm-slim AS builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --workspace=@boardstack/shared --workspace=board-app-admin --include-workspace-root=false --no-audit --no-fund

COPY packages/shared ./packages/shared
RUN npm run build --workspace=@boardstack/shared

COPY apps/boardAppAdmin/tsconfig*.json ./apps/boardAppAdmin/
COPY apps/boardAppAdmin/vite.config.ts ./apps/boardAppAdmin/
COPY apps/boardAppAdmin/index.html ./apps/boardAppAdmin/
COPY apps/boardAppAdmin/public ./apps/boardAppAdmin/public
COPY apps/boardAppAdmin/client ./apps/boardAppAdmin/client
COPY apps/boardAppAdmin/src ./apps/boardAppAdmin/src

RUN npm run build --workspace=board-app-admin

FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/boardAppTemplate/package.json ./apps/boardAppTemplate/package.json
COPY apps/boardAppAdmin/package.json ./apps/boardAppAdmin/package.json
COPY apps/spriteboard/package.json ./apps/spriteboard/package.json
RUN npm ci --omit=dev --workspace=@boardstack/shared --workspace=board-app-admin --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/apps/boardAppAdmin/dist ./apps/boardAppAdmin/dist
COPY --from=builder /workspace/apps/boardAppAdmin/public ./apps/boardAppAdmin/public

RUN mkdir -p /app/logs && chown -R node:node /app/logs

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

CMD ["node", "apps/boardAppAdmin/dist/server/index.js"]
