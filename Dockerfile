# PulseDeck — one self-hosted process: studio + agent bridge + renderer.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run build:tool

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PULSEDECK_HOST=0.0.0.0 \
    PULSEDECK_PORT=4400 \
    PULSEDECK_HOME=/data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-tool ./dist-tool
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 4400
CMD ["node", "dist-tool/server/standalone.js"]
