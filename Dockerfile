FROM node:18-alpine

WORKDIR /app

# Copy package.json and install dependencies
COPY package*.json ./
RUN npm install --production

# Copy server and client source code
COPY ./server ./server
COPY ./client ./client

# Expose BabelTower default port
EXPOSE 3000

# Start server
CMD ["node", "server/index.js"]
