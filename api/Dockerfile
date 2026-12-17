# ==========================================
# STAGE 1: The Builder (Used for Dev & Compiling)
# ==========================================
FROM rust:1.100.1-trixie@sha256:df62ac7989cb1de3fe91497ed50fdb5148534baafcb75bdabef0a5f7b965f7a2 AS builder
WORKDIR /app

# Install cargo-watch so we can use it in development
RUN cargo install cargo-watch

# Copy the source code and build the production release
COPY . .
RUN cargo build --release

# ==========================================
# STAGE 2: The Production Runtime
# ==========================================
# We switch to a microscopic Debian image that ONLY runs the binary
FROM debian:trixie-20261123-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0 AS runner
WORKDIR /app

# Apply Debian's security updates (the base image is only rebuilt every few
# weeks, and the release scan fails on fixable vulnerabilities, #30), then
# install the CA certificates the API needs for TLS.
RUN apt-get update && apt-get upgrade -y \
  && apt-get install -y ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Run as an unprivileged user, not root.
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin app

# Copy ONLY the compiled binary from Stage 1. Leave the source code and compiler behind!
# It stays owned by root, so the app user can run it but not modify it.
COPY --from=builder /app/target/release/bible_api .

USER app

# Docker marks the container unhealthy when the API or its database stops
# answering (#32). The binary checks itself, so the image needs no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["./bible_api", "healthcheck"]

# Run the binary
CMD ["./bible_api"]