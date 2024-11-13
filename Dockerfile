FROM node:lts-buster

RUN apt-get update && \
    apt-get install -y \
    git \
    ffmpeg && \
    apt-get upgrade -y && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /qr-pair

COPY . .

RUN yarn install --production

RUN yarn global add pm2

EXPOSE 8000

CMD ["npm", "start"]
