import { defineConfig } from 'vite';
import { resolve } from 'path';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig({
  root: resolve(__dirname, 'client'),
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    fs: {
      allow: [
        resolve(__dirname, 'client'),
        resolve(__dirname, 'node_modules/cesium/Build/Cesium'),
      ],
    },
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'client'),
    },
  },
  define: {
    // CESIUM_BASE_URL is set on window in globe3d.js before importing Cesium
  },
  plugins: [
    viteStaticCopy({
      targets: [
        {
          src: resolve(__dirname, 'node_modules/cesium/Build/Cesium/Workers'),
          dest: 'cesium',
        },
        {
          src: resolve(__dirname, 'node_modules/cesium/Build/Cesium/ThirdParty'),
          dest: 'cesium',
        },
        {
          src: resolve(__dirname, 'node_modules/cesium/Build/Cesium/Assets'),
          dest: 'cesium',
        },
        {
          src: resolve(__dirname, 'node_modules/cesium/Build/Cesium/Widgets'),
          dest: 'cesium',
        },
      ],
    }),
  ],
});
