import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

function playRoute(): Plugin {
  return {
    name: 'play-route',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/play' || req.url?.startsWith('/play?')) req.url = '/play.html';
        if (req.url === '/live' || req.url?.startsWith('/live?')) req.url = '/live.html';
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/play' || req.url?.startsWith('/play?')) req.url = '/play.html';
        if (req.url === '/live' || req.url?.startsWith('/live?')) req.url = '/live.html';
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
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        play: resolve(import.meta.dirname, 'play.html'),
        live: resolve(import.meta.dirname, 'live.html'),
      },
      // Keep the stable engine downloads cacheable across game/UI releases.
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'three-core', test: /\/three\/build\/three\.core\.js$/ },
            { name: 'three-webgl', test: /\/three\/build\/three\.module\.js$/ },
          ],
        },
      },
    },
  },
});
