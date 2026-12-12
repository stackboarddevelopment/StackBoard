FROM rust:1-slim-bookworm AS builder
WORKDIR /workspace

COPY Cargo.toml ./
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim AS runner
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --create-home appuser \
  && mkdir -p /app/data \
  && chown -R appuser:appuser /app/data

COPY --from=builder /workspace/target/release/spriteboard-ws /usr/local/bin/spriteboard-ws

ENV HOST=0.0.0.0
ENV PORT=3003

USER appuser
EXPOSE 3003

CMD ["spriteboard-ws"]
