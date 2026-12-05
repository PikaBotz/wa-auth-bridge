FROM node:22-slim

ENV NODE_ENV=production
ENV PORT=8000
ENV NODE_OPTIONS="--max-old-space-size=320 --dns-result-order=ipv4first"

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY . .

EXPOSE 8000

CMD ["node", "index.js"]
