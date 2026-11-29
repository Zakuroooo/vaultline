FROM node:22-alpine
WORKDIR /svc
COPY csv.mjs server.mjs ./
USER node
EXPOSE 4001
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:4001/health || exit 1
CMD ["node", "server.mjs"]
