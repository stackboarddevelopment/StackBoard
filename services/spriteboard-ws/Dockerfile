FROM rust:1-bookworm AS builder
WORKDIR /app

COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN useradd --system --create-home --shell /usr/sbin/nologin appuser

COPY --from=builder /app/target/release/spriteboard-ws /usr/local/bin/spriteboard-ws

USER appuser
ENV WS_HOST=0.0.0.0
ENV WS_PORT=3003
EXPOSE 3003

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD curl -fsS http://127.0.0.1:${WS_PORT:-3003}/health || exit 1

CMD ["/usr/local/bin/spriteboard-ws"]
