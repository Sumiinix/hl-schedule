FROM node:26-slim

WORKDIR /app

COPY package.json package-lock.json .
RUN npm ci

COPY src src
COPY config/default.yaml config/default.yaml

CMD ["node", "src/server.js"]
