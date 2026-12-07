# --- build ---
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

# --- runtime ---
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    PDV_DATA_DIR=/app/data/pglite \
    BACKUP_DIR=/app/data/backups
COPY package.json bun.lock* package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund && npm install tsx --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY server.ts ./server.ts
COPY server ./server
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node_modules/.bin/tsx", "server.ts"]
