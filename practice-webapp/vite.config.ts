import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { LAUNCH_BACKGROUND } from "./shared/pwa-brand.ts";
export default defineConfig(({ mode }) => ({
  // In the native apps the API and questions live on this device.
  define: mode === "native" ? { "navigator.onLine": "true" } : {},
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      disable: mode === "native",
      registerType: "prompt",
      // The protected manifest needs the same site session as the page.
      useCredentials: true,
      includeAssets: ["grid-logo.svg", "chatgpt-logo-white.svg", "launch.css", "icons/grid-*.png"],
      manifest: {
        id: "/",
        name: "SGCC Entry Exam 学习平台",
        short_name: "SGCC Entry Exam",
        description: "国家电网招聘考试 · 按题库、科目与章节练习",
        lang: "zh-CN",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: LAUNCH_BACKGROUND,
        background_color: LAUNCH_BACKGROUND,
        icons: [
          {
            src: "/icons/grid-icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/grid-icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/grid-icon-1024.png",
            sizes: "1024x1024",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/grid-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,woff,woff2,ttf,png,svg}"],
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/auth\//, /^\/content\//],
        runtimeCaching: [
          {
            // Only an anonymous local server opts into offline reading.
            // Authenticated sites cache the application shell, never user data.
            urlPattern:
              /\/api\/(?:settings\/study-plan|catalog|collections|wrong-questions\/overview|questions(?:\/(?!count(?:[/?]|$))[^/?]+(?:\/revisions\/[^/?]+)?)?|practice\/(?:queue|rounds(?:\/[^/?]+)?))(?:\?.*)?$/,
            handler: "NetworkFirst",
            method: "GET",
            options: {
              cacheName: "sgcc-reading-local-v3",
              networkTimeoutSeconds: 8,
              cacheableResponse: {
                statuses: [200],
                headers: { "X-SGCC-Offline": "1" },
              },
              expiration: { maxEntries: 180, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
          {
            urlPattern:
              /\/content\/questions\/[^/]+\/assets\/.*\.(?:jpg|png|svg|webp)$/,
            handler: "NetworkFirst",
            method: "GET",
            options: {
              cacheName: "sgcc-figures-local-v2",
              cacheableResponse: {
                statuses: [200],
                headers: { "X-SGCC-Offline": "1" },
              },
              expiration: { maxEntries: 35, maxAgeSeconds: 7 * 24 * 60 * 60 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:4318", xfwd: true },
      "/content": "http://127.0.0.1:4318",
    },
  },
  build: { outDir: "dist" },
}));
