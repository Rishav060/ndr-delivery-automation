FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
# Build the empty database here, where memory is plentiful, so the running app only has to load it.
RUN node --liftoff-only --import tsx src/snapshot.ts pgdata.tgz
ENV HOST=0.0.0.0 NODE_ENV=production PGLITE_SNAPSHOT=/app/pgdata.tgz
RUN mkdir -p data && chown node:node data
USER node
CMD ["npm", "start"]
