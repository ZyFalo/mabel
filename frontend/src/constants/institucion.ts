/**
 * La institución a la que sirve esta instalación, en un solo sitio (cambio
 * `institucion-en-un-sitio`, 2026-10-18).
 *
 * Es el único archivo del cliente que puede escribir el nombre de la
 * universidad: `backend/tests/test_institucion_en_un_sitio.py` falla si «UMB»,
 * «Manuela» o «Beltrán» aparecen en otro código de `frontend/src`, en
 * `index.html` o en `vite.config.js`. Todo lo que necesite decirla se compone
 * con `INSTITUCION` y con las formas de abajo (`conArticulo`, `de`, `en`).
 *
 * Hermano de `backend/app/core/institucion.py`, con los mismos campos en
 * camelCase (menos `nombre_corto_hablado`, que solo usa el servidor) y dos
 * propios del cliente: el escudo y el pie de la portada. Una prueba
 * (`__pruebas__/institucion.test.ts`) lee el archivo del servidor y falla si
 * los campos compartidos divergen, y ata el CSS (`--mabel-600`) al tono de marca.
 *
 * Los dominios son el valor con el que se pinta la primera vez y el que se usa
 * si la API no contesta: el que manda es el del servidor
 * (`GET /system-config/institution`, `stores/institucionStore.ts`), porque
 * `INSTITUTIONAL_EMAIL_DOMAINS` puede cambiar por despliegue.
 *
 * Qué NO está aquí, porque es de Colombia y no de la universidad: las leyes que
 * cita el consentimiento, las líneas nacionales, `es-CO` y la zona horaria.
 * `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` los enumera, y dice paso a paso qué
 * hacer para adaptar la plataforma.
 */

export interface LineaDeCrisis {
  nombre: string
  numero: string
}

export interface Institucion {
  /** La sigla. */
  nombreCorto: string
  nombreLargo: string
  /** El que les corresponde a los dos nombres: «la» (Universidad) o «el» (Instituto, Politécnico…). */
  articulo: 'la' | 'el'
  /** El servicio al que Mabel deriva cuando hace falta apoyo psicológico. */
  oficinaDeBienestar: string
  /** Dominios de correo que pueden registrarse como estudiantes, en minúsculas y sin arroba. */
  dominiosDeCorreo: readonly string[]
  /** El tono de marca, `#rrggbb` en minúsculas: el rojo del escudo. */
  colorDeMarca: string
  /** Lo que se enseña cuando la configuración del panel está vacía: líneas nacionales, no de la universidad. */
  lineasDeRespaldo: readonly LineaDeCrisis[]
  /** Las dos imágenes del escudo, rutas desde `public/`: la de color y la blanca (para fondos de marca). */
  escudo: { color: string; blanco: string }
  /** La línea de créditos de la portada: nombra el programa, la ciudad y el año de la tesis. */
  pieDeLaPortada: string
}

export const INSTITUCION: Institucion = {
  nombreCorto: 'UMB',
  nombreLargo: 'Universidad Manuela Beltrán',
  articulo: 'la',
  oficinaDeBienestar: 'Bienestar UMB',
  dominiosDeCorreo: ['academia.umb.edu.co'],
  colorDeMarca: '#a51916',
  lineasDeRespaldo: [
    { nombre: 'Línea 106 — Apoyo psicológico', numero: '106' },
    { nombre: 'Línea 123 — Emergencias', numero: '123' },
    { nombre: 'Línea 155 — Mujeres víctimas de violencia', numero: '155' },
  ],
  escudo: { color: '/brand/umb-shield.png', blanco: '/brand/umb-shield-white.png' },
  pieDeLaPortada: 'Proyecto de tesis - Ingeniería de Software, UMB, Bogotá, 2026.',
}

// ─────────────────────────────────────────────────────────────────────
// Las formas con artículo: ningún texto tiene que saber gramática
// ─────────────────────────────────────────────────────────────────────

/** «la UMB», «el ITM». */
export function conArticulo(nombre: string, institucion: Institucion = INSTITUCION): string {
  return `${institucion.articulo} ${nombre}`
}

/** «de la UMB», y «del ITM»: «de» + «el» es «del», nunca «de el». */
export function de(nombre: string, institucion: Institucion = INSTITUCION): string {
  return institucion.articulo === 'el' ? `del ${nombre}` : `de la ${nombre}`
}

/** «en la UMB», «en el ITM». */
export function en(nombre: string, institucion: Institucion = INSTITUCION): string {
  return `en ${conArticulo(nombre, institucion)}`
}

// ─────────────────────────────────────────────────────────────────────
// Lo que dos o más sitios necesitan (el escudo, el manifiesto de la PWA y `index.html`)
// ─────────────────────────────────────────────────────────────────────

/** El texto alternativo del escudo: «Escudo Universidad Manuela Beltrán». */
export function textoAlternativoDelEscudo(institucion: Institucion = INSTITUCION): string {
  return `Escudo ${institucion.nombreLargo}`
}

/** El nombre de la app instalada: «Mabel IA — Bienestar UMB». */
export function nombreDeLaApp(institucion: Institucion = INSTITUCION): string {
  return `Mabel IA — ${institucion.oficinaDeBienestar}`
}

/** La descripción de la app, sin el prefijo «Mabel IA — » que escribe `index.html`. */
export function descripcionDeLaApp(institucion: Institucion = INSTITUCION): string {
  return `Asistente conversacional de psicoeducación en salud mental para estudiantes ${de(
    institucion.nombreLargo,
    institucion,
  )}.`
}
