# syntax=docker/dockerfile:1
# =============================================================================
# Medora — Backend (Express API + document worker + migration runner)
# Build context: repository root (migrations live in database/migrations, which
# the runner resolves as ../../../database/migrations from Backend/scripts/lib).
#   dockerfile: Backend/Dockerfile
# =============================================================================

FROM node:22-bookworm-slim AS deps
WORKDIR /app/Backend
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# --- development -------------------------------------------------------------
FROM node:22-bookworm-slim AS dev-deps
WORKDIR /app/Backend
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS dev
WORKDIR /app/Backend
ENV NODE_ENV=development \
    PORT=5000

RUN groupadd --gid 1001 medora && useradd --uid 1001 --gid 1001 --create-home medora
COPY --from=dev-deps --chown=medora:medora /app/Backend/node_modules ./node_modules
COPY --chown=medora:medora Backend/package.json Backend/package-lock.json ./
COPY --chown=medora:medora Backend/server.js ./server.js
RUN mkdir -p storage && chown -R medora:medora /app/Backend

USER medora
EXPOSE 5000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "nodemon", "--legacy-watch", "--watch", "server.js", "--watch", "config", "--watch", "controllers", "--watch", "integrations", "--watch", "middleware", "--watch", "routes", "--watch", "scripts", "--watch", "services", "--watch", "utils", "--ext", "js,json", "--ignore", "storage/**", "--ignore", "logs/**", "--ignore", "**/*.log", "--exec", "node server.js"]

FROM node:22-bookworm-slim AS runner
WORKDIR /app/Backend
ENV NODE_ENV=production \
    PORT=5000

# Runtime user (non-root) with a writable storage directory.
RUN groupadd --gid 1001 medora && useradd --uid 1001 --gid 1001 --create-home medora

COPY --from=deps /app/Backend/node_modules ./node_modules
COPY Backend/ ./
COPY database/ /app/database/

RUN mkdir -p /app/Backend/storage && chown -R medora:medora /app/Backend/storage

USER medora
EXPOSE 5000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
