# Stage 1 installs the libraries. Only the result is copied to stage 2,
# so the install cache never reaches the final image.
FROM node:22.24.0-alpine3.24 AS deps
WORKDIR /app
# These two files first: Docker reuses this step until the libraries change.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22.24.0-alpine3.24
ENV NODE_ENV=production PORT=8080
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
