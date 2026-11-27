# syntax=docker/dockerfile:1

# ---- build stage: compile the SPA ----
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- runtime stage: Express serves dist + /api on a single port ----
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY tsconfig*.json ./
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:8787/api/health || exit 1
# ANTHROPIC_API_KEY is optional — without it the AI feature degrades gracefully.
CMD ["npm", "start"]
