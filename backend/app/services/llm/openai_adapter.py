"""OpenAI-compatible LLM adapter.

Single implementation that works against ANY provider exposing the OpenAI
`/v1/chat/completions` schema:

- Google Gemini via its OpenAI-compat endpoint
  (https://generativelanguage.googleapis.com/v1beta/openai/)
- OpenAI itself
- Mabel-Gemma4 fine-tuned (Modal.com serverless, repo Gemma4-Mabel)
- A self-hosted fine-tuned model (vLLM, Ollama, llama.cpp, FastAPI wrapper, …)
- Any aggregator (OpenRouter, Groq, Together, …)

Qué servidor, qué modelo, qué clave y qué ajustes los declara la ficha del motor
(`motores.py`, cambio `motores-declarados`): un servidor compatible nuevo es una
ficha nueva, sin tocar este archivo. La identidad de Mabel (nunca exponer el
modelo subyacente) la cuidan el prompt de la ficha y el filtro de salida
(`vigilancia.py`), upstream del adapter.

COLD START handling: Modal.com serverless apaga el worker tras 5 min idle.
Mientras el modelo carga, `llama-server` devuelve HTTP 503 con `Loading
model`, y el adapter reintenta hasta el plazo total que declara la ficha
(`plazo_del_arranque_en_frio_s`), que acota también los reintentos por errores
transitorios. Cualquier otro 503 (rate limit, hard error) burbujea como
ValueError.

Si la ficha lo declara, cada petición apaga el razonamiento oculto del servidor
(`sin_razonamiento`) y lleva un tope de fichas (`tope_de_respuesta`). Hasta el
2026-10-17 se encendía si el modelo empezaba por `mabel-gemma4`; ahora lo lleva la
ficha, con cualquier nombre de modelo.
"""

import asyncio
import copy
import logging
import time
from collections.abc import AsyncGenerator

from openai import APIStatusError, AsyncOpenAI

from app.services.llm.motores import Adaptador, FichaDeMotor, primera_con

logger = logging.getLogger(__name__)


# Arranque en frío (cambio `seguridad-del-estudiante`, 9.4). Se reintenta el 503
# «Loading model» hasta un plazo TOTAL, y no un número de intentos: los arranques
# medidos contra Modal el 2026-09-26 van de 139 a 201 s hasta la primera palabra,
# y con 8 intentos de 10 s el adaptador se rindió a los 86 s en uno de ellos.
# El plazo es de cada motor y lo declara su ficha (`plazo_del_arranque_en_frio_s`;
# el de Mabel v1, 225 s, con su porqué en `motores.py`). Tiene que quedar por debajo
# del tope del perfil frío de la interfaz (`frontend/src/constants/llmWait.ts`), y lo
# comprueba `test_la_interfaz_espera_mas_que_el_servidor` contra el plazo más largo
# declarado. Aquí queda cada cuánto se reintenta, que no es de ningún motor.
COLD_START_RETRY_INTERVAL_SECONDS = 5
# El reloj, la espera y el tope de espera de cada petición, por nombre, para que
# las pruebas los sustituyan sin esperar de verdad.
_clock = time.monotonic
_sleep = asyncio.sleep
_wait_for = asyncio.wait_for
# Transient errors (429/502/504) — el SDK los retiraba por default (2x)
# pero ahora `max_retries=0` los suprime. Compensamos manualmente con
# backoff exponencial corto: 1s, 2s, 4s. Cubre quota spikes breves y
# blips de red sin sumar latencia visible para el usuario.
TRANSIENT_MAX_RETRIES = 3
TRANSIENT_BASE_BACKOFF_SECONDS = 1.0


class _DeadlineReached(Exception):
    """Se agotó el plazo del arranque en frío antes de que llegara una respuesta.

    Lleva el último error transitorio (429, 502 o 504) que se vio, si lo hubo,
    para que el aviso final lo nombre en el log.
    """

    def __init__(self, last_error: Exception | None) -> None:
        super().__init__(str(last_error or ""))
        self.last_error = last_error


def _is_loading_model(error: APIStatusError) -> bool:
    """¿Es el 503 con el que `llama-server` responde mientras carga el modelo?

    Detección estricta: la frase exacta del doc es «Loading model», sin
    distinguir mayúsculas. Antes el detector usaba 'loading' OR 'model', pero
    'model' aparece en casi todo error body OpenAI-compat ('model not found',
    'model overloaded'…) y bloqueaba ante errores permanentes (audit 2026-05-23).
    """
    if error.status_code != 503:
        return False
    try:
        body_text = str(error.response.text or "")
    except Exception:  # noqa: BLE001
        return False
    return "loading model" in body_text.lower()


class OpenAICompatAdapter:
    def __init__(self, ficha: FichaDeMotor | None = None) -> None:
        # Sin ficha, la primera declarada con este adaptador: así lo construyen
        # las pruebas y los guiones que no eligen motor.
        self.ficha = ficha or primera_con(Adaptador.COMPATIBLE_CON_OPENAI)
        self._client = AsyncOpenAI(
            api_key=self.ficha.clave_efectiva(),
            base_url=self.ficha.direccion_efectiva(),
            timeout=self.ficha.tiempo_de_espera_efectivo_ms() / 1000,
            # max_retries=0 porque manejamos retries manualmente: el
            # SDK no diferencia 503 "modelo cargando" (esperar) de 503
            # "servicio caído" (avisar). Lo nuestro distingue por
            # status_code + body.
            max_retries=0,
        )
        self._model = self.ficha.modelo_efectivo()

    @property
    def model_name(self) -> str:
        """El modelo de la ficha: el mismo nombre que viaja en cada petición (T-1)."""
        return self._model

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        # OpenAI expects the system prompt as the first message with role "system".
        # Empty system_prompt is omitted so providers that disallow it don't 400.
        full_messages: list[dict] = []
        if system_prompt:
            full_messages.append({"role": "system", "content": system_prompt})
        for msg in messages:
            # messages come in already-OpenAI-shaped: {"role": "user|assistant", "content": str}
            full_messages.append({"role": msg["role"], "content": msg["content"]})

        kwargs: dict = {
            "model": self._model,
            "messages": full_messages,
            "stream": True,
            # `include_usage` makes the provider emit a terminal chunk with
            # empty `choices` and a populated `usage` block. Without this flag,
            # streaming responses NEVER expose token counts, which is why the
            # `messages.tokens_prompt/completion` columns were 0/28 populated.
            # Both OpenAI and Gemini's OpenAI-compat endpoint honor this option.
            "stream_options": {"include_usage": True},
        }
        extra_body: dict = {}
        if self.ficha.sin_razonamiento:
            # Sin esto, `llama-server` decide si razona, y razonaba en oculto y
            # en inglés en 10 de 36 respuestas del A/B (la ficha de Mabel v1 en
            # `motores.py`). Solo si la ficha lo declara: la capa compatible de
            # Gemini rechaza con un 400 los campos que no conoce. Una copia, para
            # que nada de la petición toque la ficha.
            extra_body.update(copy.deepcopy(self.ficha.sin_razonamiento))
        if self.ficha.muestreo:
            # El muestreo de la ficha, en el mismo cuerpo extra: el SDK lo pone en la
            # raíz del JSON, donde `llama-server` lo lee. Sin él, el servidor usa la
            # temperatura 1,0 de Gemma, y se rompían 10 de 204 respuestas (la ficha de
            # Mabel v1 en `motores.py`, 2026-12-07).
            extra_body.update(self.ficha.muestreo)
        if self.ficha.tope_de_respuesta:
            # Sin tope (`n_predict` −1), una degeneración llenaba la ranura.
            kwargs["max_tokens"] = self.ficha.tope_de_respuesta
        if config:
            if "temperature" in config:
                kwargs["temperature"] = config["temperature"]
                # Lo que pide la llamada manda sobre la ficha (la prueba del panel pide 0).
                extra_body.pop("temperature", None)
            if "max_output_tokens" in config:
                # OpenAI uses `max_tokens`; the chat_service layer keeps Gemini-style
                # key for backwards compat with the existing adapter.
                kwargs["max_tokens"] = config["max_output_tokens"]
        if extra_body:
            kwargs["extra_body"] = extra_body

        try:
            stream = await self._create_with_cold_start_retry(kwargs)
            async for chunk in stream:
                # The terminal usage chunk has empty `choices` but populated
                # `usage`. We must check usage BEFORE the early-continue on
                # empty choices, otherwise we'd silently drop it.
                if usage_sink is not None:
                    usage = getattr(chunk, "usage", None)
                    if usage is not None:
                        prompt_tokens = getattr(usage, "prompt_tokens", None)
                        completion_tokens = getattr(usage, "completion_tokens", None)
                        if prompt_tokens is not None:
                            usage_sink["prompt_tokens"] = int(prompt_tokens)
                        if completion_tokens is not None:
                            usage_sink["completion_tokens"] = int(completion_tokens)
                if not chunk.choices:
                    continue
                # Por qué terminó: con `length`, la respuesta llegó al tope de
                # fichas, y la envoltura lo anota como corte (`MOTIVO_LARGO`).
                finish_reason = getattr(chunk.choices[0], "finish_reason", None)
                if finish_reason and usage_sink is not None:
                    usage_sink["finish_reason"] = finish_reason
                delta = chunk.choices[0].delta
                if delta and delta.content:
                    yield delta.content
        except Exception as e:  # noqa: BLE001 — wrap upstream class without leaking it
            raise ValueError(f"LLM_ERROR: {e}") from e

    async def _create_with_cold_start_retry(self, kwargs: dict):
        """Crea el stream con tolerancia al arranque en frío y a errores transitorios.

        Dos políticas de reintento según el error, las dos dentro de un plazo
        TOTAL, el `plazo_del_arranque_en_frio_s` de la ficha, que corre desde la
        primera petición:

        1) 503 «Loading model» (`_is_loading_model`), el patrón del arranque en
           frío de Modal: se reintenta cada `COLD_START_RETRY_INTERVAL_SECONDS`
           hasta el plazo. Antes eran 8 intentos de 10 s, y el adaptador se
           rendía en mitad de un arranque normal (2026-09-26).
        2) 429, 502 y 504: reintento corto con espera exponencial
           (`_try_create_with_transient_retry`), recortada al plazo.

        Cada petición espera su respuesta como mucho lo que quede del plazo, y
        ninguna sale con el plazo agotado. Si se agota, entre intentos o en mitad
        de una petición, sale un `ValueError` de «cold start», que el chat
        traduce a su aviso (`ERROR_DE_ARRANQUE_EN_FRIO`). Otros errores (4xx
        no-429, 5xx no-503/502/504, red) suben tras un solo intento.
        """
        plazo = self.ficha.plazo_del_arranque_en_frio_s
        deadline = _clock() + plazo
        attempts = 0
        last_err: Exception | None = None

        while _clock() < deadline:
            attempts += 1
            try:
                return await self._try_create_with_transient_retry(kwargs, deadline)
            except _DeadlineReached as reached:
                last_err = reached.last_error or last_err
                break
            except APIStatusError as e:
                if not _is_loading_model(e):
                    # 503 de otra causa (rate limit duro, proxy caído) o
                    # cualquier otro código: sube de inmediato.
                    raise
                last_err = e
                wait = min(COLD_START_RETRY_INTERVAL_SECONDS, deadline - _clock())
                logger.info(
                    "LLM cold start in progress, retrying in %.0fs (attempt %d, %.0fs left)",
                    wait,
                    attempts,
                    deadline - _clock(),
                )
                if wait > 0:
                    await _sleep(wait)

        raise ValueError(
            f"LLM cold start no respondió en el plazo de {plazo} s ({attempts} intentos). Último error: {last_err}"
        )

    async def _try_create_with_transient_retry(self, kwargs: dict, deadline: float):
        """Reintento corto para errores transitorios (429, 502 y 504), dentro del plazo.

        Espera exponencial de 1, 2 y 4 s entre peticiones (como mucho 3),
        recortada a lo que quede del plazo del arranque en frío (`deadline`):
        ninguna petición sale con el plazo agotado.

        Cada petición espera su respuesta como mucho lo que quede del plazo
        (`_wait_for`). Ese tope es solo para la respuesta: las lecturas del
        stream que devuelve conservan el `timeout` del cliente, `LLM_TIMEOUT_MS`,
        y no lo que quedaba del plazo al empezar. El 503 sube para que decida el
        bucle del arranque en frío; cualquier otro error sube de inmediato.
        """
        last_err: Exception | None = None
        for attempt in range(TRANSIENT_MAX_RETRIES):
            remaining = deadline - _clock()
            if remaining <= 0:
                raise _DeadlineReached(last_err)
            try:
                return await _wait_for(self._client.chat.completions.create(**kwargs), remaining)
            except TimeoutError as e:
                # Solo lo lanza el tope de `_wait_for`: el SDK convierte sus
                # propios vencimientos en `APITimeoutError`.
                raise _DeadlineReached(last_err) from e
            except APIStatusError as e:
                if e.status_code in (429, 502, 504) and attempt < TRANSIENT_MAX_RETRIES - 1:
                    last_err = e
                    backoff = min(TRANSIENT_BASE_BACKOFF_SECONDS * 2**attempt, deadline - _clock())
                    logger.info(
                        "LLM transient error %d, retrying in %.1fs (attempt %d/%d)",
                        e.status_code,
                        backoff,
                        attempt + 1,
                        TRANSIENT_MAX_RETRIES,
                    )
                    if backoff > 0:
                        await _sleep(backoff)
                    continue
                raise
        # Defensivo: el bucle siempre devuelve o lanza antes.
        raise RuntimeError("transient retry loop fell through")
