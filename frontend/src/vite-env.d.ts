/// <reference types="vite/client" />

/** `import x from './y.css?raw'` devuelve el archivo como texto. */
declare module '*.css?raw' {
  const contenido: string
  export default contenido
}
