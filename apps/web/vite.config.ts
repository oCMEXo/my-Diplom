import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Collab",
        short_name: "Collab",
        description: "Edit code, documents and boards together in real time",
        lang: "en",
        display: "standalone",
        start_url: "/",
        theme_color: "#0b0d12",
        background_color: "#0b0d12",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2,ttf}"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: "/index.html",
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith("/language-model.json"),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "language-model", expiration: { maxEntries: 1 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
  },
});
