# Runs the connector's bundle, which holds everything but Node, as the image's own user rather than root.
# The connector handles the stop signal itself, so Node can be the container's first process.
FROM node:26-alpine
COPY dist/main.mjs /app/main.mjs
USER node
CMD ["node", "/app/main.mjs"]
