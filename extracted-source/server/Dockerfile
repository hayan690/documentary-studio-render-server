FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-noto fonts-liberation fonts-inter && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npx playwright install --with-deps chromium
COPY render-server.mjs ./
COPY public ./public
ENV PORT=8080
EXPOSE 8080
CMD ["node", "render-server.mjs"]
