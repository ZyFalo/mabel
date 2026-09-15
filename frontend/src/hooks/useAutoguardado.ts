import { useCallback, useEffect, useRef, useState } from 'react'

export type EstadoAutoguardado = 'quieto' | 'pendiente' | 'guardando'

interface Opciones<P> {
  /** Envía al servidor los campos que cambiaron. */
  persistir: (parche: P) => Promise<void>
  alGuardar?: () => void
  alFallar?: (error: unknown) => void
  /** Cuánto se espera a que el estudiante deje de tocar controles. */
  esperaMs?: number
}

/**
 * Guarda una preferencia en cuanto se toca, sin botón de por medio.
 *
 * Nace de algo que se ve en cuanto alguien usa Ajustes: se cambia un
 * interruptor, se cierra el panel y el cambio no estaba guardado, porque
 * faltaba pulsar «Guardar cambios». La persona no vuelve a intentarlo —
 * concluye que la opción no funciona.
 *
 * Quitar el botón parece cosa de mover una llamada al `onChange`, pero
 * hay cuatro cosas que se rompen si se hace así de directo, y son las
 * que este hook resuelve:
 *
 *  1. **Estado obsoleto.** Llamar a guardar justo después de `setX(v)`
 *     envía el valor ANTERIOR: React no ha re-renderizado todavía. Por
 *     eso aquí se programa un *parche* con el valor nuevo explícito, en
 *     lugar de leerlo del estado.
 *
 *  2. **Carreras.** Cuatro interruptores seguidos son cuatro peticiones,
 *     y no vuelven en orden: la más lenta puede pisar a la más reciente
 *     y dejar guardado lo contrario de lo que se ve en pantalla. Aquí
 *     solo hay una petición en vuelo; lo que llegue mientras tanto se
 *     acumula y sale después, fusionado.
 *
 *  3. **Avisos apilados.** Un aviso por interruptor convierte tocar
 *     cuatro en una cascada. La espera los agrupa en uno.
 *
 *  4. **Cambios perdidos al cerrar.** Se puede tocar un interruptor y
 *     cerrar el panel antes de que venza la espera. Por eso existe
 *     `vaciar()`, que fuerza el envío inmediato.
 */
export function useAutoguardado<P extends object>({
  persistir,
  alGuardar,
  alFallar,
  esperaMs = 700,
}: Opciones<P>) {
  const [estado, setEstado] = useState<EstadoAutoguardado>('quieto')

  const pendienteRef = useRef<Partial<P> | null>(null)
  const enVueloRef = useRef(false)
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Las tres funciones se re-crean en cada render del componente que nos
  // usa. Sin guardarlas en refs, el temporizador acabaría llamando a la
  // versión que existía cuando se programó, con el estado de entonces.
  const persistirRef = useRef(persistir)
  const alGuardarRef = useRef(alGuardar)
  const alFallarRef = useRef(alFallar)
  useEffect(() => {
    persistirRef.current = persistir
    alGuardarRef.current = alGuardar
    alFallarRef.current = alFallar
  })

  const enviar = useCallback(async () => {
    if (enVueloRef.current) return // ya hay una en vuelo; al volver reintenta
    const parche = pendienteRef.current
    if (!parche) {
      setEstado('quieto')
      return
    }

    pendienteRef.current = null
    enVueloRef.current = true
    setEstado('guardando')
    try {
      await persistirRef.current(parche as P)
      alGuardarRef.current?.()
    } catch (error) {
      alFallarRef.current?.(error)
    } finally {
      enVueloRef.current = false
      // Lo que se tocó mientras esta petición volaba sale ahora.
      if (pendienteRef.current) {
        void enviar()
      } else {
        setEstado('quieto')
      }
    }
  }, [])

  const programar = useCallback(
    (parche: Partial<P>) => {
      pendienteRef.current = { ...(pendienteRef.current ?? {}), ...parche }
      setEstado('pendiente')
      if (temporizadorRef.current) clearTimeout(temporizadorRef.current)
      temporizadorRef.current = setTimeout(() => {
        temporizadorRef.current = null
        void enviar()
      }, esperaMs)
    },
    [enviar, esperaMs],
  )

  /** Envía ya lo que estuviera esperando. Para cuando se cierra el panel. */
  const vaciar = useCallback(() => {
    if (temporizadorRef.current) {
      clearTimeout(temporizadorRef.current)
      temporizadorRef.current = null
    }
    if (pendienteRef.current) void enviar()
  }, [enviar])

  useEffect(
    () => () => {
      if (temporizadorRef.current) clearTimeout(temporizadorRef.current)
    },
    [],
  )

  return { programar, vaciar, estado }
}
