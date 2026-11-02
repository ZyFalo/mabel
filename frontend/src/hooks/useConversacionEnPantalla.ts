import { useEffect, useRef } from 'react'

/**
 * La conversación que esta pantalla muestra ahora, legible desde una promesa de
 * antes: `undefined` si la pantalla ya no está montada.
 *
 * Un turno tarda, y el estudiante puede irse mientras tanto. Su aviso vive en el
 * estado de la pantalla (`AvisoDeTurno`), que sin pantalla no se ve, y en otra
 * conversación de la misma pantalla se vería donde no toca. Quien recibe el fallo
 * pregunta aquí si sigue siendo el suyo y, si no, avisa con un aviso global.
 */
export function useConversacionEnPantalla(id: string | undefined) {
  const enPantalla = useRef(id)
  useEffect(() => {
    enPantalla.current = id
    return () => {
      enPantalla.current = undefined
    }
  }, [id])
  return enPantalla
}
