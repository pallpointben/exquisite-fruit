FROM node:22-slim AS base
WORKDIR /app
RUN npm install -g pnpm@10.18.1
COPY . .

FROM base AS build
ARG BASE_PATH=/
ENV BASE_PATH=$BASE_PATH
RUN pnpm install --frozen-lockfile && pnpm build

FROM base
# Keeps the heap well inside the 256 MB Machine.
ENV NODE_ENV=production PORT=8080 NODE_OPTIONS=--max-old-space-size=160
RUN pnpm install --frozen-lockfile --prod
COPY --from=build /app/packages/web/dist packages/web/dist
EXPOSE 8080
CMD ["node", "packages/adapter-node/src/main.ts"]
