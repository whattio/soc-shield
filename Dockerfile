FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    SOC_DB_PATH=/app/data/soc_database.sqlite

WORKDIR /app

# Install curl for container healthcheck and build tools fallback for native SQLite builds
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public
COPY ontology ./ontology
COPY scripts ./scripts
COPY samples ./samples
COPY docs ./docs
COPY asgaard.app.json LICENSE COMMERCIAL-LICENSE.md NOTICE ./

RUN mkdir -p /app/data && chown -R node:node /app/data

USER node

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD curl -fsS http://localhost:8080/health || exit 1

CMD ["node", "src/api/server.js"]
