# Runs the worker's bundle, which holds everything but Node, as the image's own user rather than root.
# Node as the container's first process ignores the stop signal, so dumb-init starts it and passes the
# signal on.
FROM node:24-alpine
RUN apk add --no-cache dumb-init
COPY main.mjs /app/main.mjs
USER node
CMD ["dumb-init", "node", "/app/main.mjs"]
