# --- Сборка фронтенда ---
FROM node:22-alpine AS build

WORKDIR /app

# Workspaces: корневые манифесты + манифесты обоих приложений
COPY package.json package-lock.json ./
COPY apps/frontend/package.json apps/frontend/
COPY apps/backend/package.json apps/backend/
RUN npm ci

COPY apps/frontend ./apps/frontend
RUN npm run build -w @todo/frontend

# --- Рантайм: backend (API + раздача статики) ---
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# БД внутри контейнера живёт в volume (см. docker-compose.yml)
ENV DB_PATH=/app/apps/backend/data/todos.db
# Куки сессии — только по HTTPS (в проде терминирует nginx-proxy)
ENV COOKIE_SECURE=1

# backend не имеет внешних зависимостей — копируем только исходники
COPY apps/backend ./apps/backend
COPY --from=build /app/apps/frontend/dist ./apps/frontend/dist

EXPOSE 3000

# Health-check: проверяем API, а не только статику
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/backend/src/server.js"]
