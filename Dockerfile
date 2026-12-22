# syntax=docker/dockerfile:1
# Stage 1 (optional, on by default): build the self-hosted basemap from Overture Maps.
# Skip it with `--build-arg BASEMAP=0` for a quick build without buildings/streets.
FROM python:3.13-slim AS basemap
ARG BASEMAP=1
WORKDIR /src
RUN mkdir -p data/basemap data/geo
COPY tools/geodata tools/geodata
RUN if [ "$BASEMAP" = "1" ]; then pip install --no-cache-dir -r tools/geodata/requirements.txt && python tools/geodata/build_basemap.py && rm -rf data/raw; fi

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY packages packages
COPY apps apps
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DATA_DIR=/app/data
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/server apps/server
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=basemap --chown=node:node /src/data data
RUN mkdir -p data/static data/history && chown -R node:node data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --start-period=120s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>r.json()).then(j=>process.exit(j.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "npm run data -w @ntl/server; exec node --import tsx apps/server/src/main.ts"]
