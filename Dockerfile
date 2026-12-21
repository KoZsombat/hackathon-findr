FROM oven/bun:1.4.2-slim AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
RUN bun run build

FROM oven/bun:1.4.2-slim
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/sources/sites.json ./dist/sites.json
COPY --from=build /app/public ./public
RUN mkdir -p data/cache
EXPOSE 3000
CMD ["bun", "dist/server.js"]
