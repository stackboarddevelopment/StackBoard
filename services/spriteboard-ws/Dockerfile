FROM rust:1-slim-bookworm AS builder
WORKDIR /usr/src/spriteboard-ws

COPY services/spriteboard-ws/Cargo.toml ./Cargo.toml
COPY services/spriteboard-ws/src ./src

RUN cargo build --release

FROM debian:bookworm-slim AS runner
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY --from=builder /usr/src/spriteboard-ws/target/release/spriteboard-ws /usr/local/bin/spriteboard-ws

USER nobody
EXPOSE 3003

HEALTHCHECK --interval=15s --timeout=3s --retries=3 --start-period=5s \
  CMD curl -fsS http://127.0.0.1:3003/health || exit 1

CMD ["spriteboard-ws"]
