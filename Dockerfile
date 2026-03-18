FROM node:22-alpine AS builder
WORKDIR /workspace
COPY package.json package-lock.json ./
RUN npm install
COPY tsconfig.json ./
COPY src ./src
COPY sample-bracket.json ./sample-bracket.json
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /workspace
COPY --from=builder /workspace/package.json /workspace/package-lock.json ./
COPY --from=builder /workspace/node_modules ./node_modules
COPY --from=builder /workspace/dist ./dist
COPY --from=builder /workspace/sample-bracket.json ./sample-bracket.json
RUN mkdir -p /workspace/output && chown -R node:node /workspace
USER node
ENV NODE_ENV=production
ENV BRACKET_OUTPUT_DIR=/workspace/output
ENTRYPOINT ["node", "dist/index.js"]
