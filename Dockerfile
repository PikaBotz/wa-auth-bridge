FROM node:lts-buster

# Install required packages
RUN apt-get update && \
    apt-get install -y \
    git \
    ffmpeg \
    aria2 && \ 
    apt-get upgrade -y && \
    rm -rf /var/lib/apt/lists/* && \
    aria2c --version 


# Set the working directory
WORKDIR /qr-pair

# Copy the project files
COPY . .

# Install project dependencies
RUN yarn install --production

# Install PM2 globally
RUN yarn global add pm2

# Expose the necessary port
EXPOSE 8000

# Start the application
CMD ["npm", "start"]
