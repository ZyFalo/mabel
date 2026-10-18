import { useChatStore } from '../stores/chatStore'

/**
 * Ayudas para comprobar que el almacén del chat se vacía entero, sin que la
 * prueba tenga que conocer sus campos.
 *
 * La lista de campos de `chatStore` crece (la caché de saludos, el aviso de un
 * turno fallido…), y quien vacía el almacén tras «Borrar todas mis
 * conversaciones» no debe tener que acordarse de cada uno. Estas ayudas leen los
 * campos del propio almacén: `ensuciar` llena TODOS los de datos con algo que no
 * es su valor inicial, y `camposConDatos` dice cuáles no volvieron a él. Un
 * campo nuevo queda cubierto sin tocar la prueba.
 */

type Datos = Record<string, unknown>

/** Los campos de datos del almacén (las acciones son funciones y no cuentan). */
function soloDatos(estado: object): Datos {
  return Object.fromEntries(Object.entries(estado).filter(([, v]) => typeof v !== 'function'))
}

/** Algo distinto del valor inicial, del mismo tipo de dato. */
function ensuciado(inicial: unknown): unknown {
  if (Array.isArray(inicial)) return [{ ensuciado: true }]
  if (typeof inicial === 'string') return 'ensuciado'
  if (typeof inicial === 'boolean') return !inicial
  if (typeof inicial === 'number') return inicial + 1
  return { ensuciado: true } // null, undefined u objeto
}

/** Llena de datos todos los campos del almacén. */
export function ensuciar(): void {
  const inicial = soloDatos(useChatStore.getInitialState())
  useChatStore.setState(
    Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, ensuciado(v)])),
  )
}

/**
 * Los campos de datos que no están como al empezar, salvo `conservados`.
 * Vacío cuando el almacén quedó como al entrar sin conversaciones.
 */
export function camposConDatos(conservados: readonly string[] = []): string[] {
  const inicial = soloDatos(useChatStore.getInitialState())
  const actual = soloDatos(useChatStore.getState())
  return Object.keys(actual).filter(
    (k) => !conservados.includes(k) && JSON.stringify(actual[k]) !== JSON.stringify(inicial[k]),
  )
}
