import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// Where the site is served from. "/" locally; the GitHub Pages workflow sets BASE_PATH=/<repo>/.
const base = process.env.BASE_PATH || "/";

export default defineConfig({
    root: ".",
    base,
    server: {
        port: 4173,
        strictPort: true,
        open: true,
        proxy: {
            "/api": {
                target: "http://localhost:8080",
                changeOrigin: true,
            },
        },
    },
    // Deliberately different from the dev server's port. `vite preview`
    // registers a real service worker (PWA build); running it on the same
    // origin as `vite dev` lets that service worker intercept and serve
    // stale cached content instead of live dev files on later reloads.
    preview: {
        port: 4174,
        strictPort: true,
        // The installed app (served by preview) talks to the same backend.
        proxy: {
            "/api": {
                target: "http://localhost:8080",
                changeOrigin: true,
            },
        },
    },
    plugins: [
        VitePWA({
            registerType: "autoUpdate",
            includeAssets: ["icons/favicon-32.png", "icons/apple-touch-icon.png"],
            manifest: {
                name: "Voidly",
                short_name: "Voidly",
                description: "Voidly — a dark blue/purple game arcade: Snake, Tetris, 2048, Connect Four, Pong, and more.",
                theme_color: "#120f24",
                background_color: "#0a0817",
                display: "standalone",
                start_url: base,
                scope: base,
                icons: [
                    { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
                    { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
                    { src: "icons/maskable-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
                ],
            },
            workbox: {
                globPatterns: ["**/*.{js,css,html,png,svg,ico,woff2,mp3}"],
                navigateFallback: `${base}index.html`,
                // Never answer API calls with the cached app shell.
                navigateFallbackDenylist: [/\/api\//],
                // The whole arcade is one script (over 2 MiB, the default limit, since
                // the world map arrived); it must still be cached to play offline.
                maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
            },
        }),
    ],
});
