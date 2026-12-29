FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 DATA_DIR=/data
RUN mkdir /data && chown node /data
VOLUME /data
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/skill ./skill
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
USER node
EXPOSE 8787
HEALTHCHECK CMD wget -qO- "http://127.0.0.1:${PORT:-8787}/healthz" || exit 1
CMD ["node", "server/index.ts"]
