import { useCallback, useEffect, useId, useState } from 'react'
import apiClient from '../../api/client'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { haceCuanto } from '../../utils/formatoDeFechas'
import ConfirmModal from '../ui/ConfirmModal'

/**
 * La sección «Modelo de lenguaje» de Configuración: los motores declarados y cuál
 * responde (cambio `motores-declarados`, 2026-10-17).
 *
 * Cada motor es una ficha declarada en el código del servidor
 * (`backend/app/services/llm/motores.py`). Este componente no conoce ninguno:
 * pinta lo que manda `GET /admin/llm-info` —la lista de fichas, cuál está activa
 * y lo que declara cada una— y, para cambiar de motor, manda el id que el
 * servidor le dio. `backend/tests/test_motores_declarados.py` falla si un nombre
 * de motor aparece escrito en `frontend/src`.
 *
 * Las fichas no se editan aquí, a propósito (adicional 2 del PO): dirección,
 * modelo, clave y topes son del código y del entorno del servidor. Lo único que
 * se elige es cuál responde, y vale desde el próximo mensaje.
 *
 * Vive en su propio archivo, y `Config.tsx` solo la monta en su tarjeta.
 */

interface UltimaPrueba {
  at: string
  ok: boolean
  latency_ms: number
  // El modelo contra el que se probó: si no es el activo, la prueba no vale para él.
  model?: string | null
  error: string | null
}

/** Una ficha declarada, tal como la manda el servidor (`LLMEngineInfo`). */
export interface FichaDelMotor {
  id: string
  name: string
  description: string
  active: boolean
  adapter: string
  adapter_label: string
  base_url: string | null
  base_url_env: string | null
  model: string
  model_env: string | null
  api_key_env: string[]
  api_key_source: string | null
  api_key_masked: string
  api_key_configured: boolean
  timeout_ms: number
  timeout_env: string | null
  cold_start_deadline_s: number | null
  max_tokens: number | null
  title_max_tokens: number | null
  context_window: number | null
  context_margin: number | null
  input_budget: number | null
  reasoning_off: Record<string, unknown> | null
  fixed_prompt: boolean
  system_prompt: string
  health_url: string | null
  banned_families: string[]
  banned_companies: string[]
  warning_on_select: string | null
}

export interface InfoDelModelo {
  provider: string
  model: string
  last_test: UltimaPrueba | null
  engines: FichaDelMotor[]
}

interface ResultadoDeLaPrueba {
  ok: boolean
  latency_ms: number
  model: string | null
  error?: string | null
  last_test?: UltimaPrueba | null
}

const numero = (n: number) => n.toLocaleString('es-CO')

// Las tintas del cuaderno que Tailwind no expone como utilidad (solo `text-ink-500`).
const TINTA_600 = { color: 'var(--ink-600)' }
const TINTA_700 = { color: 'var(--ink-700)' }
const TINTA_800 = { color: 'var(--ink-800)' }
const TINTA_900 = { color: 'var(--ink-900)' }

export default function SeccionDelModelo() {
  const addToast = useToastStore((s) => s.addToast)
  const [info, setInfo] = useState<InfoDelModelo | null>(null)
  const [cargando, setCargando] = useState(true)
  const [errorDeCarga, setErrorDeCarga] = useState<string | null>(null)
  const [probando, setProbando] = useState(false)
  // El motor que se está activando, mientras viaja el PATCH.
  const [activando, setActivando] = useState<string | null>(null)
  // El que espera la confirmación de su aviso.
  const [porConfirmar, setPorConfirmar] = useState<FichaDelMotor | null>(null)

  const cargar = useCallback(async () => {
    setCargando(true)
    setErrorDeCarga(null)
    try {
      const res = await apiClient.get<InfoDelModelo>('/admin/llm-info')
      setInfo(res.data ?? null)
    } catch (err) {
      const mensaje = formatApiError(err, 'No se pudo cargar la información del modelo.')
      setErrorDeCarga(mensaje)
      addToast({ type: 'error', message: mensaje })
    } finally {
      setCargando(false)
    }
  }, [addToast])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function activar(motor: FichaDelMotor) {
    setPorConfirmar(null)
    setActivando(motor.id)
    try {
      await apiClient.patch('/admin/config/llm_provider_active', { value: motor.id })
      addToast({
        type: 'success',
        message: `Motor activo: ${motor.name}. Aplica al próximo mensaje.`,
      })
      await cargar()
    } catch (err) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo cambiar el motor activo.'),
      })
    } finally {
      setActivando(null)
    }
  }

  function elegir(motor: FichaDelMotor) {
    if (activando) return
    // Un motor que declara aviso (los mensajes salen hacia un tercero, cuesta
    // dinero…) se confirma antes. Los demás se activan sin más.
    if (motor.warning_on_select) {
      setPorConfirmar(motor)
      return
    }
    activar(motor)
  }

  async function probar() {
    setProbando(true)
    try {
      const res = await apiClient.post<ResultadoDeLaPrueba>('/admin/config/llm/test')
      const datos = res.data
      if (datos?.ok) {
        addToast({
          type: 'success',
          message: `Conexión correcta (${numero(datos.latency_ms)} ms).`,
        })
      } else {
        addToast({
          type: 'error',
          message: datos?.error
            ? `El motor no respondió correctamente: ${datos.error}`
            : 'El motor no respondió correctamente.',
        })
      }
      // La respuesta trae la prueba guardada: se pinta sin volver a pedir la
      // información, con la forma funcional para no pisar una carga en vuelo.
      if (datos?.last_test) {
        setInfo((previa) => (previa ? { ...previa, last_test: datos.last_test ?? null } : previa))
      } else {
        await cargar()
      }
    } catch (err) {
      addToast({ type: 'error', message: formatApiError(err, 'No se pudo probar la conexión.') })
    } finally {
      setProbando(false)
    }
  }

  if (cargando && !info) {
    return (
      <div
        className="grid grid-cols-1 md:grid-cols-2 gap-3"
        role="status"
        aria-busy="true"
        aria-label="Cargando los motores"
      >
        {[1, 2].map((i) => (
          <div key={i} className="animate-pulse h-28 rounded-md bg-gray-100" />
        ))}
      </div>
    )
  }

  if (!info) {
    // La carga terminó sin datos: se dice, en vez de dejar el esqueleto para siempre.
    return (
      <div
        role="alert"
        className="border border-danger/40 bg-danger/5 rounded-md p-4 flex flex-col gap-3"
      >
        <p className="text-sm font-semibold text-danger-700">
          No se pudo cargar la información del modelo.
        </p>
        {errorDeCarga && <p className="text-[12px] text-ink-500 break-words">{errorDeCarga}</p>}
        <div>
          <button
            type="button"
            onClick={cargar}
            className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold border border-danger/40 text-danger-700 bg-white hover:bg-danger/10 transition-colors"
          >
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  const activo = info.engines.find((motor) => motor.active) ?? null

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[13px] text-ink-500 max-w-prose">
        Cada motor se declara en el código, en su ficha. Desde aquí se elige cuál responde, y el
        cambio vale desde el próximo mensaje; lo demás se lee.
      </p>

      <ul className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-label="Motores declarados">
        {info.engines.map((motor) => (
          <TarjetaDelMotor
            key={motor.id}
            motor={motor}
            activando={activando}
            onElegir={() => elegir(motor)}
          />
        ))}
      </ul>

      {activo ? (
        <FichaDelActivo motor={activo} />
      ) : (
        <p role="alert" className="text-sm text-danger-700">
          El servidor no marcó ningún motor como activo.
        </p>
      )}

      <div className="border-t border-gray-100 pt-4 flex flex-col gap-2">
        <div className="flex items-center justify-between flex-wrap gap-3">
          {info.last_test ? (
            <span
              className={[
                'inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-[12px] font-medium border flex-wrap',
                info.last_test.ok
                  ? 'bg-success/10 text-success-700 border-success/30'
                  : 'bg-danger/10 text-danger-700 border-danger/30',
              ].join(' ')}
            >
              <span
                className={[
                  'w-2 h-2 rounded-full',
                  info.last_test.ok ? 'bg-success' : 'bg-danger',
                ].join(' ')}
                aria-hidden="true"
              />
              {info.last_test.ok ? 'Última prueba: correcta' : 'Última prueba: con error'}
              <span className="font-mono" style={TINTA_700}>
                {numero(info.last_test.latency_ms)} ms
              </span>
              <span className="text-ink-500">· {haceCuanto(info.last_test.at)}</span>
              {!info.last_test.ok && info.last_test.error && (
                <span className="text-danger-700 break-all">· {info.last_test.error}</span>
              )}
            </span>
          ) : (
            <span className="text-[12px] text-ink-500 italic">
              Sin pruebas previas. Ejecuta una para registrar el estado.
            </span>
          )}
          <button
            type="button"
            onClick={probar}
            disabled={probando}
            className="inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold border border-text-primary/30 text-text-primary bg-white hover:bg-gray-50 disabled:opacity-60 transition-colors"
          >
            {probando ? 'Probando…' : 'Probar conexión'}
          </button>
        </div>
        {/* La prueba guardada se hizo contra otro modelo: su «correcta» no dice
            nada del que responde ahora. */}
        {info.last_test?.model && info.last_test.model !== info.model && (
          <p
            className="flex items-start gap-2 px-3 py-2 rounded-md border border-warning/40 bg-warning/10 text-[12px]"
            style={TINTA_700}
          >
            <span className="text-warn-700 font-bold leading-none mt-0.5" aria-hidden="true">
              ⚠
            </span>
            <span>
              La última prueba fue contra{' '}
              <span className="font-mono" style={TINTA_900}>
                {info.last_test.model}
              </span>
              , no contra el modelo activo{' '}
              <span className="font-mono" style={TINTA_900}>
                {info.model}
              </span>
              . Vuelve a probar para confirmar que el motor de ahora responde.
            </span>
          </p>
        )}
      </div>

      <ConfirmModal
        open={porConfirmar !== null}
        title={porConfirmar ? `¿Activar «${porConfirmar.name}»?` : ''}
        message={
          porConfirmar
            ? `${porConfirmar.warning_on_select ?? ''} El cambio vale desde el próximo mensaje de cada conversación.`
            : ''
        }
        confirmLabel="Activar"
        onConfirm={() => porConfirmar && activar(porConfirmar)}
        onCancel={() => setPorConfirmar(null)}
      />
    </div>
  )
}

function TarjetaDelMotor({
  motor,
  activando,
  onElegir,
}: {
  motor: FichaDelMotor
  activando: string | null
  onElegir: () => void
}) {
  const nombreId = useId()
  const ocupado = activando !== null
  return (
    <li
      aria-labelledby={nombreId}
      aria-current={motor.active ? 'true' : undefined}
      className="relative flex flex-col gap-2 rounded-md p-4 bg-white"
      style={{
        border: `1px solid ${motor.active ? 'var(--mabel-600)' : 'var(--ink-200)'}`,
        // La pestaña de la ficha: el filo rojo marca la que responde.
        boxShadow: motor.active ? 'inset 3px 0 0 var(--mabel-600)' : 'none',
      }}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-500">
          {motor.adapter_label}
        </span>
        {motor.active && (
          <span
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold"
            style={{ background: 'var(--mabel-50)', color: 'var(--mabel-700)' }}
          >
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: 'var(--mabel-600)' }}
            />
            Responde ahora
          </span>
        )}
      </div>
      <h3
        id={nombreId}
        className="text-lg leading-tight"
        style={{ fontFamily: 'var(--font-display)', color: 'var(--ink-900)', fontWeight: 600 }}
      >
        {motor.name}
      </h3>
      <p className="text-[13px] leading-snug" style={TINTA_600}>
        {motor.description}
      </p>
      <p className="text-[12px] text-ink-500">
        Modelo{' '}
        <span className="font-mono break-all" style={TINTA_700}>
          {motor.model || '—'}
        </span>
        {' · '}
        {motor.api_key_env.length === 0 ? (
          'no pide clave'
        ) : motor.api_key_configured ? (
          'clave configurada'
        ) : (
          <span className="text-danger-700 font-semibold">
            sin clave ({motor.api_key_env.join(' o ')})
          </span>
        )}
      </p>
      {!motor.active && (
        <div className="mt-1">
          <button
            type="button"
            onClick={onElegir}
            disabled={ocupado}
            className="inline-flex items-center px-3 py-1.5 rounded-md text-sm font-semibold border transition-colors disabled:opacity-60 disabled:cursor-wait"
            style={{
              borderColor: 'var(--mabel-600)',
              color: 'var(--mabel-700)',
              background: 'var(--white)',
            }}
          >
            {activando === motor.id ? 'Activando…' : `Activar «${motor.name}»`}
          </button>
        </div>
      )}
    </li>
  )
}

function FichaDelActivo({ motor }: { motor: FichaDelMotor }) {
  const tituloId = useId()
  const vetados = [...motor.banned_families, ...motor.banned_companies]
  return (
    <section
      aria-labelledby={tituloId}
      className="rounded-md p-4 sm:p-5"
      style={{ background: 'var(--ink-50)', border: '1px solid var(--ink-200)' }}
    >
      <h3 id={tituloId} className="text-sm font-semibold" style={TINTA_900}>
        Ficha del motor activo: {motor.name}
      </h3>
      <p className="text-[12px] text-ink-500 mt-0.5">
        Lo que declara su ficha. Donde un valor sale de una variable de entorno del servidor, se
        dice cuál: cambiarla pide reiniciar el servidor.
      </p>

      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-[minmax(9rem,auto)_1fr] gap-x-4">
        <Dato termino="Modelo" variable={motor.model_env}>
          <span className="font-mono break-all">{motor.model || '—'}</span>
        </Dato>
        <Dato termino="Dirección" variable={motor.base_url_env}>
          {motor.base_url ? (
            <span className="font-mono break-all">{motor.base_url}</span>
          ) : (
            'Sin dirección propia: habla por el SDK de su proveedor.'
          )}
        </Dato>
        <Dato termino="Clave" variable={motor.api_key_configured ? motor.api_key_source : null}>
          {motor.api_key_env.length === 0 ? (
            'Este servidor no pide clave.'
          ) : motor.api_key_configured ? (
            <span className="font-mono">{motor.api_key_masked}</span>
          ) : (
            <span className="text-danger-700 font-semibold">
              Sin configurar: falta {motor.api_key_env.join(' o ')}.
            </span>
          )}
        </Dato>
        <Dato termino="Espera por petición" variable={motor.timeout_env}>
          <span className="font-mono">{numero(motor.timeout_ms)} ms</span>
        </Dato>
        <Dato termino="Arranque en frío">
          {motor.cold_start_deadline_s
            ? `Se espera hasta ${numero(motor.cold_start_deadline_s)} s mientras el servidor carga el modelo.`
            : 'No aplica.'}
        </Dato>
        <Dato termino="Topes">
          {motor.max_tokens
            ? `${numero(motor.max_tokens)} fichas por respuesta`
            : 'Sin tope propio por respuesta'}
          {motor.title_max_tokens ? ` · ${numero(motor.title_max_tokens)} para el título` : ''}
        </Dato>
        <Dato termino="Ventana de contexto">
          {motor.context_window && motor.input_budget !== null
            ? `${numero(motor.context_window)} fichas: lo que se manda se recorta a ${numero(motor.input_budget)} (margen de ${numero(motor.context_margin ?? 0)})`
            : 'No se recorta.'}
        </Dato>
        <Dato termino="Razonamiento oculto">
          {motor.reasoning_off ? (
            <>
              Se apaga en cada petición con{' '}
              <code className="font-mono text-[12px] break-all">
                {JSON.stringify(motor.reasoning_off)}
              </code>
            </>
          ) : (
            'La ficha no añade nada a la petición.'
          )}
        </Dato>
        <Dato termino="Prompt">
          {motor.fixed_prompt
            ? 'Fijo: es el del entrenamiento y no se le anexa nada. Las líneas de crisis viajan en el primer turno.'
            : 'Admite anexos: se le añaden las líneas de crisis y, en el modo voz, cómo hablar.'}
        </Dato>
        <Dato termino="No le deja decir" ultimo>
          {vetados.length === 0 ? (
            'Solo lo de siempre del filtro de identidad.'
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {vetados.map((nombre) => (
                <span
                  key={nombre}
                  className="font-mono text-[12px] px-1.5 py-0.5 rounded"
                  style={{ background: 'var(--white)', border: '1px solid var(--ink-200)' }}
                >
                  {nombre}
                </span>
              ))}
            </span>
          )}
        </Dato>
      </dl>

      <details className="mt-3">
        <summary className="cursor-pointer text-[13px] font-semibold select-none" style={TINTA_700}>
          Ver el prompt de sistema
        </summary>
        <pre
          className="mt-2 whitespace-pre-wrap break-words text-[12px] leading-relaxed rounded p-3"
          style={{
            ...TINTA_700,
            background: 'var(--white)',
            border: '1px solid var(--ink-200)',
            fontFamily: 'var(--font-sans)',
          }}
        >
          {motor.system_prompt}
        </pre>
      </details>
    </section>
  )
}

function Dato({
  termino,
  variable,
  ultimo = false,
  children,
}: {
  termino: string
  variable?: string | null
  ultimo?: boolean
  children: React.ReactNode
}) {
  // La raya punteada entre filas, el renglón del cuaderno: bajo el valor en el
  // móvil, donde el término va encima, y bajo los dos en el escritorio.
  const renglon = ultimo ? '' : 'border-dashed border-[var(--ink-200)]'
  return (
    <>
      <dt
        className={`pt-2.5 sm:pb-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-500 ${
          ultimo ? '' : `sm:border-b ${renglon}`
        }`}
      >
        {termino}
      </dt>
      <dd
        className={`pb-2.5 pt-1 sm:pt-2.5 text-[13px] m-0 ${ultimo ? '' : `border-b ${renglon}`}`}
        style={TINTA_800}
      >
        {children}
        {variable && (
          <span className="block text-[11px] text-ink-500 mt-0.5">
            de <code className="font-mono">{variable}</code>
          </span>
        )}
      </dd>
    </>
  )
}
