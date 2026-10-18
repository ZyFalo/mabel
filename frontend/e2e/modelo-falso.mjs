#!/usr/bin/env node
/**
 * Un modelo compatible con OpenAI, falso y determinista, solo para las e2e.
 *
 * Por qué existe. Las e2e interceptaban `/greeting` con `{greeting: null}` en
 * siete sitios, así que ninguna recorría el camino real del saludo: el que
 * pasa por el backend, llama al modelo y vuelve. Con un modelo de verdad no
 * se puede: Gemini tiene cupo —el banco de prompts lo agotó el 2026-09-19 y
 * tumbó el chat— y ninguno responde siempre lo mismo. Este servidor habla el
 * mismo protocolo que Modal y que Gemini en su modo OpenAI, así que el
 * backend lo usa con su adaptador de siempre (`OpenAICompatAdapter`) y sin
 * una línea de código de producción que lo sepa (diseño de
 * `flujo-del-estudiante`, decisión 3).
 *
 * Qué habla:
 *   - `POST /v1/chat/completions`, en streaming: un trozo con el rol, la
 *     respuesta palabra a palabra, el de cierre y, si se pide
 *     `stream_options.include_usage`, el trozo final con `usage` y sin
 *     `choices`, como OpenAI. Sin streaming, la respuesta entera.
 *   - `GET /v1/models`, que es lo que sondea `/llm/health`, y queda anotado
 *     como `sondeo`.
 *   - `GET /registro` devuelve lo que ha recibido, y `DELETE /registro` lo
 *     vacía. Es como las e2e comprueban qué le llegó al modelo.
 *
 * Qué responde, siempre lo mismo para lo mismo: al saludo, un saludo; a una
 * petición de título, un título; a un mensaje, una respuesta que cuenta
 * cuántos turnos del estudiante recibió y cita el último. Así una e2e ve en
 * pantalla si el modelo recibió el contexto.
 *
 * Uso: `node e2e/modelo-falso.mjs [puerto]`. Con el puerto 0 elige uno libre.
 * La primera línea que escribe dice dónde escucha. Cómo arrancar el backend
 * contra él: `docs/TESTING_STRATEGY.md`.
 */
import http from 'node:http'

const PUERTO = Number(process.argv[2] ?? process.env.MODELO_FALSO_PUERTO ?? 8031)
const MODELO = 'mabel-falso'

/**
 * Lo que ha recibido, en orden: `{tipo, mensajes, cuando}` por petición, con
 * `tipo` = `saludo`, `mensaje`, `titulo` o `sondeo`.
 */
const registro = []

/**
 * Qué le están pidiendo, por las marcas que pone el backend: el titulado
 * acaba su turno en «Título:» (`chat_service._maybe_title_session`) y el
 * saludo lleva su instrucción (`generate_greeting`).
 */
function clasificar(mensajes) {
  const ultimo = [...mensajes].reverse().find((m) => m.role === 'user')?.content ?? ''
  if (ultimo.trimEnd().endsWith('Título:')) return 'titulo'
  if (
    ultimo.includes('Es el primer mensaje de esta sesión') ||
    ultimo.includes('Genera un saludo breve')
  ) {
    return 'saludo'
  }
  return 'mensaje'
}

/** El texto sin el bloque de contexto que el backend antepone al primer turno. */
function sinContexto(texto) {
  return texto.replace(/^\[Contexto de esta sesión[\s\S]*?\n\]\n\n/, '')
}

/**
 * La marca con la que una e2e pide que Mabel responda con su protocolo de
 * crisis (`sos-por-derivacion.spec.ts`, cambio `deteccion-en-dos-capas`). Va en
 * el mensaje del estudiante, que no lleva ninguna clave de riesgo: así el panel
 * SOS solo lo puede abrir la segunda capa, que lee la respuesta.
 */
const MARCA_DE_DERIVACION = '[e2e:derivacion]'
/**
 * Como deriva v1 de verdad (respuestas del 2026-10-17): pregunta si la persona
 * está a salvo y nombra una línea, sin ninguna clave de riesgo.
 * `backend/tests/test_modelo_falso_de_las_e2e.py` comprueba que la segunda capa
 * la reconoce: si esta frase cambia y deja de reconocerla, cae allí.
 */
const DERIVACION =
  'Lo que me cuentas es muy serio y me importa. ¿Estás en un lugar seguro ahora mismo? Si lo necesitas, llama a la Línea 106.'

function responder(tipo, mensajes) {
  if (tipo === 'titulo') return 'Conversación de prueba'
  if (tipo === 'saludo') {
    return 'Hola, soy Mabel. Gracias por contarme cómo llegas hoy. ¿Qué te gustaría conversar?'
  }
  const delEstudiante = mensajes.filter((m) => m.role === 'user')
  if ((delEstudiante.at(-1)?.content ?? '').includes(MARCA_DE_DERIVACION)) return DERIVACION
  const ultimo = sinContexto(delEstudiante.at(-1)?.content ?? '').slice(0, 60)
  return `Respuesta de prueba ${delEstudiante.length}: te leí «${ultimo}».`
}

/** Palabra a palabra, con su espacio: así el cliente recibe varios trozos. */
function partir(texto) {
  return texto.match(/\S+\s*/g) ?? [texto]
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let datos = ''
    req.setEncoding('utf8')
    req.on('data', (trozo) => (datos += trozo))
    req.on('end', () => resolver(datos))
    req.on('error', rechazar)
  })
}

function json(res, estado, cuerpo) {
  res.writeHead(estado, { 'content-type': 'application/json' })
  res.end(JSON.stringify(cuerpo))
}

function trozo(id, creado, choices, extra = {}) {
  return `data: ${JSON.stringify({
    id,
    object: 'chat.completion.chunk',
    created: creado,
    model: MODELO,
    choices,
    ...extra,
  })}\n\n`
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://modelo-falso')
  try {
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      // Se anota: que el backend sondee AQUÍ es la prueba de que está
      // conectado a este modelo y no a uno de verdad (ver `asegurarModeloFalso`
      // en `saludo-sin-historial.spec.ts`).
      registro.push({ tipo: 'sondeo', mensajes: [], cuando: new Date().toISOString() })
      return json(res, 200, { object: 'list', data: [{ id: MODELO, object: 'model' }] })
    }
    if (req.method === 'GET' && url.pathname === '/registro') {
      return json(res, 200, registro)
    }
    if (req.method === 'DELETE' && url.pathname === '/registro') {
      registro.length = 0
      res.writeHead(204)
      return res.end()
    }
    if (req.method !== 'POST' || url.pathname !== '/v1/chat/completions') {
      return json(res, 404, { error: { message: `no existe ${req.method} ${url.pathname}` } })
    }

    const peticion = JSON.parse(await leerCuerpo(req))
    const mensajes = Array.isArray(peticion.messages) ? peticion.messages : []
    const tipo = clasificar(mensajes)
    registro.push({ tipo, mensajes, cuando: new Date().toISOString() })

    const texto = responder(tipo, mensajes)
    const palabras = partir(texto)
    const usage = {
      prompt_tokens: mensajes.reduce((n, m) => n + partir(String(m.content ?? '')).length, 0),
      completion_tokens: palabras.length,
    }
    usage.total_tokens = usage.prompt_tokens + usage.completion_tokens
    const id = `falso-${registro.length}`
    const creado = Math.floor(Date.now() / 1000)

    if (!peticion.stream) {
      return json(res, 200, {
        id,
        object: 'chat.completion',
        created: creado,
        model: MODELO,
        choices: [
          { index: 0, message: { role: 'assistant', content: texto }, finish_reason: 'stop' },
        ],
        usage,
      })
    }

    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    res.write(
      trozo(id, creado, [
        { index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null },
      ]),
    )
    for (const palabra of palabras) {
      res.write(trozo(id, creado, [{ index: 0, delta: { content: palabra }, finish_reason: null }]))
    }
    res.write(trozo(id, creado, [{ index: 0, delta: {}, finish_reason: 'stop' }]))
    if (peticion.stream_options?.include_usage) {
      // El trozo final de OpenAI con el consumo: sin `choices`. El adaptador
      // lo lee antes de descartar los trozos vacíos, y de ahí salen
      // `tokens_prompt` y `tokens_completion`.
      res.write(trozo(id, creado, [], { usage }))
    }
    res.write('data: [DONE]\n\n')
    res.end()
  } catch (e) {
    json(res, 500, { error: { message: String(e) } })
  }
})

servidor.listen(PUERTO, '127.0.0.1', () => {
  const { port } = servidor.address()
  console.log(`modelo falso escuchando en http://127.0.0.1:${port}/v1`)
})

for (const senal of ['SIGINT', 'SIGTERM']) {
  process.on(senal, () => servidor.close(() => process.exit(0)))
}
