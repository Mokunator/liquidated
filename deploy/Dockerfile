# The site and the match server in one image. Accounts live in /data, which has
# to be a volume that outlives the container.
FROM node:24-slim AS site
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html play.html ./
COPY public public
COPY src src
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production LIQUIDATED_DATA_DIR=/data
# The server runs the same movement and hit code as the page, straight from source.
COPY package.json ./
COPY server/package.json server/package-lock.json server/
RUN npm --prefix server ci && mkdir /data && chown node /data
COPY src src
COPY server/src server/src
COPY --from=site /app/dist dist
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=15s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "--experimental-strip-types", "server/src/index.ts"]
