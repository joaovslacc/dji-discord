# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
# ffmpeg is required at runtime to transcode audio for Discord voice.
# python3/ca-certificates are required by yt-dlp (downloaded by youtube-dl-exec).
# build-essential (gcc/g++/make) + python3 are required to compile
# better-sqlite3's native addon from source whenever no prebuilt binary
# matches this exact base image/architecture — bookworm-slim has neither
# by default, which otherwise makes `npm install` fail during the image
# build with a node-gyp/compiler error.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    python3 \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --include=dev

FROM deps AS build
WORKDIR /app
COPY . .
RUN npm run build

FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
VOLUME ["/app/data"]
ENV DATABASE_PATH=/app/data/djidji.db
CMD ["node", "dist/src/index.js"]
