FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
ENV HOST=0.0.0.0 NODE_ENV=production
RUN mkdir -p data && chown node:node data
USER node
CMD ["npm", "start"]
