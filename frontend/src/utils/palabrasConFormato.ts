/**
 * Parte un texto con markdown en palabras, conservando su formato.
 *
 * Existe por un defecto visible: mientras Mabel habla, el hilo resalta
 * palabra a palabra, y para eso hay que partir el texto por espacios. Se
 * partía el texto CRUDO, así que durante la lectura aparecían los
 * símbolos —`**así**`, `_así_`— que el resto del tiempo el renderizador
 * de markdown convierte en negrita y cursiva. El mismo mensaje se veía
 * de dos formas según Mabel estuviera hablando o no.
 *
 * La restricción que manda aquí: **el número de palabras devuelto debe
 * ser exactamente `texto.split(/\s+/).length`**. El índice que resalta
 * `useSubtitles` se calcula contra esa partición, así que cambiar el
 * recuento movería el resaltado a la palabra equivocada. Por eso se
 * parte primero por espacios y solo después se limpia cada trozo: nunca
 * al revés.
 *
 * No pretende ser un analizador de markdown. Cubre énfasis y código en
 * línea, que es lo que el prompt de Mabel permite («puede usar negrita y
 * cursiva para énfasis, sin encabezados ni listas»). Lo demás se deja
 * intacto antes que arriesgar un recuento distinto.
 */
export interface PalabraConFormato {
  texto: string
  negrita: boolean
  cursiva: boolean
  codigo: boolean
}

/** Delimitadores, de más largo a más corto: `**` debe ganarle a `*`. */
const MARCAS = [
  { marca: '**', campo: 'negrita' },
  { marca: '__', campo: 'negrita' },
  { marca: '*', campo: 'cursiva' },
  { marca: '_', campo: 'cursiva' },
  { marca: '`', campo: 'codigo' },
] as const

export function palabrasConFormato(texto: string): PalabraConFormato[] {
  const crudas = texto.split(/(\s+)/).filter((t) => t !== '')
  const salida: PalabraConFormato[] = []
  const abierto = { negrita: false, cursiva: false, codigo: false }

  for (const cruda of crudas) {
    if (/^\s+$/.test(cruda)) continue

    let resto = cruda
    let limpio = ''
    // Se anota el formato CARÁCTER A CARÁCTER, no al entrar y salir de la
    // palabra. Mirar solo los extremos falla en el caso más común de
    // todos —`**fuerte**`, que abre y cierra dentro de la misma palabra—:
    // el estado antes y después es idéntico, así que la negrita se
    // perdía. Lo detectaron las propias pruebas de este archivo.
    const tocado = { negrita: false, cursiva: false, codigo: false }

    while (resto.length > 0) {
      const encontrada = MARCAS.find((m) => resto.startsWith(m.marca))
      if (encontrada) {
        abierto[encontrada.campo] = !abierto[encontrada.campo]
        resto = resto.slice(encontrada.marca.length)
        continue
      }
      // Este carácter se queda: hereda el formato vigente ahora mismo.
      if (abierto.negrita) tocado.negrita = true
      if (abierto.cursiva) tocado.cursiva = true
      if (abierto.codigo) tocado.codigo = true
      limpio += resto[0]
      resto = resto.slice(1)
    }

    salida.push({
      texto: limpio,
      negrita: tocado.negrita,
      cursiva: tocado.cursiva,
      codigo: tocado.codigo,
    })
  }

  return salida
}
