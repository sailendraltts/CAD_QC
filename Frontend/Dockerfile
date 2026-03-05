# ── STAGE 1: BUILD ──────────────────────────────────────────────
# Node.js installs packages and runs "npm run build"
# This creates the /app/dist folder inside the container
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files first (better layer caching)
COPY package*.json ./

# Install all dependencies
RUN npm ci

# Copy all source code
COPY . .

# Build-time env variables (pass via --build-arg or docker-compose)
ARG VITE_BACKEND_BASE_URL=http://localhost:8080
ARG VITE_LOG_API_URL=http://localhost:8081
ARG VITE_APP_TITLE="LTTS QC Agent for CAD Drawings"
ARG VITE_APP_VERSION=1.0.0

ENV VITE_BACKEND_BASE_URL=$VITE_BACKEND_BASE_URL
ENV VITE_LOG_API_URL=$VITE_LOG_API_URL
ENV VITE_APP_TITLE=$VITE_APP_TITLE
ENV VITE_APP_VERSION=$VITE_APP_VERSION

# Vite builds everything → output goes to /app/dist
RUN npm run build

# ── STAGE 2: SERVE ──────────────────────────────────────────────
# Nginx serves the built /dist files
# Final image is only ~25MB (no node_modules)
FROM nginx:1.25-alpine

# Copy built files from Stage 1 into Nginx
COPY --from=builder /app/dist /usr/share/nginx/html

# Use our custom Nginx config
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
