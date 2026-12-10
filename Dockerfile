FROM node:22-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg unzip fonts-noto fonts-liberation fonts-inter \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY documentary-studio-render-server-fixed.zip /tmp/server.zip
RUN unzip -o /tmp/server.zip -d /app && rm /tmp/server.zip
RUN npm install --omit=dev && npx playwright install --with-deps chromium

ENV PORT=8080
ENV DATA_DIR=/data/jobs
ENV WORKERS=1
EXPOSE 8080

CMD ["node", "render-server.mjs"]
