# The built page and the server that hands it out. Nothing is installed here.
FROM node:24-slim
WORKDIR /app
COPY serve.mjs ./
COPY dist ./dist
USER node
CMD ["node", "serve.mjs"]
