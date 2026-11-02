import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
// La versión de la app, de `package.json` (decisión 26 del PO, cambio
// `repaso-del-panel`): el panel la enseña junto al hash del commit
// («1.0.0 · d0beb8f»). Una sola fuente por lado; la del backend es
// `APP_VERSION`, y `backend/tests/test_version_de_la_app.py` las ata.
// Importada y no leída con `readFileSync`: una prueba importa este archivo
// (`sesion-en-el-dispositivo.test.ts`), y ahí `import.meta.url` no es un
// archivo.
import paquete from './package.json'
// La institución en el build: el complemento que rellena `index.html` y los
// campos del manifiesto que salen de `src/constants/institucion.ts`.
import { activosDelEscudo, institucionPlugin, manifiestoDeLaMarca } from './vite/institucion.js'

const VERSION_DE_LA_APP = paquete.version

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(VERSION_DE_LA_APP),
  },
  build: {
    // El manifiesto dice qué trozo importa a cuál. Lo lee
    // `scripts/comprobar-carga-inicial.mjs` para asegurar que el panel de
    // administración no viaja en la carga inicial del estudiante (E-3a).
    manifest: true,
    rollupOptions: {
      output: {
        // Todo trozo que no es la entrada es del panel de administración: su
        // `React.lazy` (App.tsx) es la única importación dinámica del
        // proyecto, y las rutas del estudiante no se difieren a propósito.
        // Con el prefijo, `workbox.globIgnores` los deja fuera del precache y
        // el móvil del estudiante no los descarga en segundo plano. Si algún
        // día se difiere algo del estudiante, este nombre hay que afinarlo, o
        // su trozo quedará fuera del precache: la comprobación del build avisa.
        chunkFileNames: 'assets/panel-[name]-[hash].js',
        // Sin `manualChunks` para `recharts`, a propósito: Rollup mete en un
        // trozo manual las dependencias que no tienen otro, y el de `recharts`
        // se llevaba React; la entrada lo importaba de ahí y el estudiante
        // descargaba el trozo del panel igual (lo cazó la comprobación del
        // build el 2026-09-26). Sin él, `recharts` queda en los trozos que
        // comparten el Resumen y las Métricas, que también son `panel-`.
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    institucionPlugin(),
    VitePWA({
      // Update flow silencioso: el nuevo SW toma el control sin prompt
      // y la próxima navegación ya ve la versión nueva. Decisión PO
      // 2026-05-25 (PWA scope) — preferimos no interrumpir al usuario
      // con banners "actualizar".
      registerType: 'autoUpdate',
      // Inyecta automáticamente <link rel="manifest"> + el bootstrap
      // del SW en index.html. No requiere `<script>` manual en main.jsx.
      injectRegister: 'auto',
      // Los escudos, el nombre, la descripción y los dos colores del manifiesto
      // son de la institución (`src/constants/institucion.ts`): se construyen
      // en `vite/institucion.js`, no se escriben aquí.
      includeAssets: [...activosDelEscudo(), 'icons/apple-touch-icon.png'],
      manifest: {
        ...manifiestoDeLaMarca(),
        short_name: 'Mabel',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        orientation: 'portrait',
        lang: 'es-CO',
        categories: ['health', 'education', 'lifestyle'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // SPA routing: cualquier navigate sin asset coincidente cae a
        // /index.html para que React Router maneje la ruta offline.
        navigateFallback: '/index.html',
        // No interceptar las llamadas a la API durante el navigate
        // fallback — si el SW responde index.html a un /api/* en flight
        // el frontend se confunde y muestra HTML como JSON.
        navigateFallbackDenylist: [/^\/api\//],
        // Workbox precachea por defecto todos los assets de build
        // (CSS/JS/imágenes con hash). Subimos el límite para que los
        // chunks del frontend grandes (lucide-react) no queden fuera de
        // la lista de precache.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB
        // Los trozos del panel de administración, fuera del precache (E-3a,
        // 2026-09-26): sin esto, cada estudiante los descargaría en segundo
        // plano al instalarse el service worker. Llegan solo a quien abre el
        // panel. `sw.js` y `workbox-*.js` los excluye workbox por su cuenta;
        // `node_modules` es el valor por defecto que esta lista sustituye.
        globIgnores: ['**/node_modules/**/*', '**/panel-*'],
        runtimeCaching: [
          {
            // GET /api/v1/sessions* (listing, detalle y mensajes
            // históricos) → NetworkFirst con fallback cache:
            // online siempre trae fresh; offline muestra la última
            // versión vista (PWA offline scope = leer historial).
            // SSE / POST de mensajes NO entra porque filtramos por
            // request.method === 'GET' — incluir /messages aquí
            // permite que `SessionDetail` renderice el historial
            // cacheado de la última visita cuando se está offline
            // (CR-04 review 2026-05-25: antes excluíamos /messages
            // con un regex demasiado amplio y el detalle quedaba
            // vacío offline a pesar de que el OfflineBanner promete
            // lectura del historial).
            // CR-A8 (review 2026-05-26): regex sin `\?` porque
            // url.pathname NUNCA contiene query string (eso vive en
            // url.search). Simplificado a `/` | end-of-string.
            urlPattern: ({ url, request }) =>
              request.method === 'GET' &&
              /^\/api\/v1\/sessions(\/|$)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'mabel-sessions-history',
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 7, // 7 días
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Fuentes externas (Google Fonts CSS + woff2) — CacheFirst
            // largo; rara vez cambian y son caros de re-bajar.
            urlPattern: ({ url }) =>
              url.origin === 'https://fonts.googleapis.com' ||
              url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'mabel-google-fonts',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 año
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Imágenes y assets estáticos servidos por la misma origin
            // (logo UMB, iconos, futuras imágenes brand). CacheFirst
            // con expiración media; los assets con hash quedan
            // precacheados por workbox separadamente.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\.(png|jpg|jpeg|svg|webp|gif|ico)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'mabel-static-images',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 días
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        // SW deshabilitado en `npm run dev` a propósito: workbox
        // cachea los chunks emitidos por HMR de Vite y ensucia el
        // dev loop (cambios JS no aplican hasta cerrar/limpiar el
        // SW manualmente). Para probar el flujo offline / instalable
        // usar `npm run build && npm run preview` — esa salida sí
        // monta el SW y refleja exactamente lo que ve producción.
        enabled: false,
        type: 'module',
      },
    }),
  ],
})
