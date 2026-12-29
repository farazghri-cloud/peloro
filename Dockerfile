FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm --prefix server install --no-audit --no-fund && \
    npm --prefix client install --no-audit --no-fund

COPY server ./server
COPY client ./client

RUN npm --prefix client run build && \
    npm --prefix server run build

ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATA_DIR=/app/server/data
ENV UPLOAD_DIR=/app/server/uploads

EXPOSE 3000

CMD ["node", "server/dist/index.js"]
