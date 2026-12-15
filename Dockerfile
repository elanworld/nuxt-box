# Production Cloud Run / Docker image for nuxt-box (Nuxt 4 + Nitro Node.js + PostgreSQL)
FROM node:22-bookworm-slim AS build
WORKDIR /app

ARG NUXT_APP_BASE_URL=/apps/nuxt-box/
ENV NUXT_APP_BASE_URL=${NUXT_APP_BASE_URL}

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
RUN npm run build:node

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ARG NUXT_APP_BASE_URL=/apps/nuxt-box/
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV NUXT_APP_BASE_URL=${NUXT_APP_BASE_URL}
ENV APP_ENTRY_URL=https://www.xianneng.top/apps/nuxt-box/
ENV GATEWAY_JWT_ALGORITHMS=EdDSA
ENV GATEWAY_JWT_ISSUER=https://www.xianneng.top
ENV GATEWAY_JWT_AUDIENCE=nuxt-box

COPY --from=build /app/.output ./.output
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/package.json ./package.json

EXPOSE 8080
CMD ["node", ".output/server/index.mjs"]