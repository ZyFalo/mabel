/// <reference types="vite/client" />

/** `import x from './y.css?raw'` devuelve el archivo como texto. */
declare module '*.css?raw' {
  const contenido: string
  export default contenido
}

/** La versión de `package.json`, puesta por Vite al compilar (`vite.config.js`). */
declare const __APP_VERSION__: string
