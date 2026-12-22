# Stage 1 installs the libraries. Only the result is copied to stage 2,
# so the install cache never reaches the final image.
FROM node:22.24.0-alpine3.24 AS deps
WORKDIR /app
# These two files first: Docker reuses this step until the libraries change.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22.24.0-alpine3.24
ENV NODE_ENV=production PORT=8080
# Two fixes for the image scan (still as root, before USER 1000):
# 1. apk upgrade installs the Alpine security fixes (busybox, OpenSSL) published after the base image.
#    Docker caches this step, so change the date to pull newer fixes on the next build.
# 2. The app runs with "node" only. npm, npx, corepack and yarn ship with the base image
#    and carry their own vulnerable libraries (tar, cross-spawn...), so they are removed.
RUN echo "alpine fixes as of 2026-12-22" \
 && apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
# 1000 is the user "node" in this image. A number lets Kubernetes check that it is not root.
USER 1000
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
# Start node directly, not through npm, so it receives the stop signal (SIGTERM).
CMD ["node", "src/server.js"]
