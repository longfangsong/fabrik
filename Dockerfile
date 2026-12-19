FROM node:24-bookworm-slim AS base

# gh is installed from its official .deb (the apt repo only publishes for some distro versions).
ARG GH_VERSION=2.107.0
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl \
 && GH_ARCH=$(dpkg --print-architecture) \
 && curl -fsSL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_${GH_ARCH}.deb" -o /tmp/gh.deb \
 && apt-get install -y /tmp/gh.deb \
 && rm /tmp/gh.deb \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

# pi is the coding agent runtime; pinned so image rebuilds are reproducible.
RUN npm install -g @earendil-works/pi-coding-agent@1.10.0

ENV PI_CODING_AGENT_DIR=/pi-config

VOLUME ["/app/.fabrik"]

ENTRYPOINT ["node", "src/main.ts"]