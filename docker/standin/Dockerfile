# The only image an experiment runs. Build it ahead of time:
#   docker build -t autopsy-standin:1 docker/standin
FROM node:24-alpine
COPY standin.mjs /standin.mjs
USER node
ENTRYPOINT ["node", "/standin.mjs"]
