# ==========================================
# STAGE 1: Base (Used for Dev)
# ==========================================
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
WORKDIR /app
# Install all dependencies (including devDependencies)
COPY package.json package-lock.json ./
RUN npm install
# Copy the source code
COPY . .

# ==========================================
# STAGE 2: The Builder
# ==========================================
FROM base AS builder
# Compile the React code into static HTML/JS and generate the standalone server
RUN npm run build

# ==========================================
# STAGE 3: The Production Runner
# ==========================================
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
WORKDIR /app
ENV NODE_ENV=production

# Copy ONLY the necessary standalone files from the builder stage
# No public/ folder currently; re-enable this if static assets are added.
#COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Run as the image's unprivileged `node` user, not root. App files stay
# root-owned (read-only for node); only Next.js's cache directory is writable.
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node

# Run the lightweight Node server instead of the heavy 'npm run start'
CMD ["node", "server.js"]