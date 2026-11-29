# VoicePlay: a tiny Node server (no npm dependencies) serves the app on port 3000.
# If SARVAM_API_KEY is set it also proxies Sarvam Bulbul text-to-speech; without it the browser voice is used.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib/ ./lib/
COPY public/ ./public/
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "server.js"]
