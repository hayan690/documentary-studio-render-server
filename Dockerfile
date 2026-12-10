FROM node:22-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg unzip fonts-noto fonts-liberation fonts-inter \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY documentary-studio-render-server-fixed.zip /tmp/server.zip
RUN unzip -o /tmp/server.zip -d /app && rm /tmp/server.zip

COPY ["documentary-studio-source (2).zip", "/tmp/app-source.zip"]
RUN mkdir -p /app/appsrc && unzip -o /tmp/app-source.zip -d /app/appsrc && rm /tmp/app-source.zip
COPY patch-app.mjs /app/patch-app.mjs
COPY patch-server.mjs /app/patch-server.mjs
RUN node /app/patch-app.mjs /app/appsrc

RUN npm install --prefix /opt/npm-tools --no-audit --no-fund esbuild tailwindcss@4 react@19 react-dom@19 motion@12
WORKDIR /app/appsrc
RUN node build.mjs

WORKDIR /app
RUN mkdir -p /app/public \
    && cp /app/appsrc/studio.html /app/public/index.html \
    && cp /app/appsrc/server/public/render.js /app/public/render.js \
    && cp /app/appsrc/server/public/render.html /app/public/render.html
RUN node /app/patch-server.mjs /app/render-server.mjs

RUN npm install --omit=dev && npx playwright install --with-deps chromium

ENV PORT=8080
ENV DATA_DIR=/data/jobs
ENV WORKERS=1
EXPOSE 8080

CMD ["node", "render-server.mjs"]
