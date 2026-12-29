FROM node:20-bookworm-slim AS builder
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY templates/boardAppTemplate/package.json ./templates/boardAppTemplate/package.json
RUN npm ci --workspace=@boardstack/shared --workspace=board-app-template --include-workspace-root=false --no-audit --no-fund

COPY packages/shared ./packages/shared
RUN npm run build --workspace=@boardstack/shared

COPY templates/boardAppTemplate/tsconfig*.json ./templates/boardAppTemplate/
COPY templates/boardAppTemplate/vite.config.ts ./templates/boardAppTemplate/
COPY templates/boardAppTemplate/index.html ./templates/boardAppTemplate/
COPY templates/boardAppTemplate/public ./templates/boardAppTemplate/public
COPY templates/boardAppTemplate/client ./templates/boardAppTemplate/client
COPY templates/boardAppTemplate/src ./templates/boardAppTemplate/src

RUN npm run build --workspace=board-app-template

FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY templates/boardAppTemplate/package.json ./templates/boardAppTemplate/package.json
RUN npm ci --omit=dev --workspace=@boardstack/shared --workspace=board-app-template --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/templates/boardAppTemplate/dist ./templates/boardAppTemplate/dist
COPY --from=builder /workspace/templates/boardAppTemplate/public ./templates/boardAppTemplate/public

RUN mkdir -p /app/logs && chown -R node:node /app/logs

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

CMD ["node", "templates/boardAppTemplate/dist/server/index.js"]
