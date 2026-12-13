FROM rust:1-bookworm AS builder
WORKDIR /app

COPY Cargo.toml ./
RUN mkdir -p src && printf 'fn main() {}\n' > src/main.rs && cargo build --release && rm -rf src

COPY src ./src
RUN touch src/main.rs && cargo build --release

FROM debian:bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 10001 appuser

COPY --from=builder /app/target/release/spriteboard-ws /usr/local/bin/spriteboard-ws

USER appuser
EXPOSE 3003

HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=15s \
  CMD curl -fsS http://127.0.0.1:3003/health >/dev/null || exit 1

CMD ["spriteboard-ws"]
