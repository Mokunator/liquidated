import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function playRoute(): Plugin {
  return {
    name: 'play-route',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/play' || req.url?.startsWith('/play?')) req.url = '/play.html';
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/play' || req.url?.startsWith('/play?')) req.url = '/play.html';
        next();
      });
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [playRoute()],
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        play: resolve(import.meta.dirname, 'play.html'),
      },
    },
  },
});
