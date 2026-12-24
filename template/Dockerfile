# Runs the worker's bundle, which holds everything but Node, as the image's own user rather than root
FROM node:24-alpine
COPY main.mjs /app/main.mjs
USER node
CMD ["node", "/app/main.mjs"]
