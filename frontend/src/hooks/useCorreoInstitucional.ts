import { useEffect, useMemo } from 'react'
import { useInstitucionStore } from '../stores/institucionStore'
import {
  ejemploDeCorreo,
  esCorreoInstitucional,
  etiquetaDeDominios,
} from '../utils/correoInstitucional'

/**
 * El correo institucional tal como lo acepta el servidor (cambio
 * `institucion-en-un-sitio`, D4): los dominios de la API —o, mientras no los
 * tenga, los del archivo de la institución— y lo que una pantalla necesita de
 * ellos.
 *
 * `activo` retrasa la petición hasta que haga falta: un diálogo que está
 * montado pero cerrado no tiene por qué pedirlos. Se piden una sola vez por
 * sesión del navegador, esté quien esté mirando (`institucionStore`).
 */
export function useCorreoInstitucional(activo = true) {
  const dominios = useInstitucionStore((s) => s.dominiosDeCorreo)
  const cargar = useInstitucionStore((s) => s.cargar)

  useEffect(() => {
    if (activo) void cargar()
  }, [activo, cargar])

  return useMemo(
    () => ({
      dominios,
      /** ¿Es el correo de alguno de los dominios que acepta el servidor? */
      esInstitucional: (correo: string) => esCorreoInstitucional(correo, dominios),
      /** «@a», «@a o @b»: para nombrar los dominios en un error. */
      etiqueta: etiquetaDeDominios(dominios),
      /** Un correo de ejemplo para un `placeholder`. */
      ejemplo: (usuario: string) => ejemploDeCorreo(usuario, dominios),
    }),
    [dominios],
  )
}
