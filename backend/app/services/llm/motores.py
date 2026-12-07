"""El registro de motores: una ficha por cada modelo que la plataforma sabe usar.

Por qué existe (cambio `motores-declarados`, 2026-10-17; adicional 2 y decisiones
31 y 38 del PO). El PO quiere que la plataforma sobreviva al modelo: «que cualquiera
pueda poner el modelo que quiera y ponerlo a correr sobre nuestro proyecto». Hasta
este cambio, los dos motores estaban escritos a mano en diez archivos, siete del
servidor y tres del cliente, los ajustes del fine-tune se encendían por el prefijo del
nombre del modelo, y el panel mezclaba la dirección de Modal con el modelo de Gemini
(ARQ3-02).

Qué es una ficha: todo lo que la plataforma necesita saber de un motor, y nada
más. Quién lee cada campo está en la tabla de D1 del diseño del cambio; en corto:

- la fábrica (`services/llm/__init__.py`) elige la ficha del motor activo y construye
  su adaptador;
- los adaptadores toman de ella dirección, modelo, clave, tiempos y ajustes;
- el chat, el prompt, si se le puede anexar algo, la ventana y el tope del título;
- la ruta de salud, a dónde sondear y con qué clave;
- el filtro de identidad (`vigilancia.py`), los nombres que no le deja decir;
- y el panel de administración, todo, para enseñarlo. Ahí se elige el motor
  (`system_config.llm_provider_active`); las fichas no se editan desde el panel.

**Este es el único archivo del servidor que puede nombrar un motor.**
`tests/test_motores_declarados.py` falla si un id, un alias o el nombre de una ficha
aparecen escritos en otro sitio de `app/` o en `frontend/src`.

Cómo añadir un motor: `docs/COMO_CONECTAR_OTRO_MODELO.md`.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from enum import StrEnum
from typing import Any
from urllib.parse import urlsplit

from app.core.config import Settings, settings
from app.services.llm.prompts import MABEL_GEMMA4_SYSTEM_PROMPT, MABEL_GENERICO_SYSTEM_PROMPT


class Adaptador(StrEnum):
    """Cómo se le habla al servidor del modelo."""

    # `/v1/chat/completions` en streaming: llama-server, vLLM, Ollama, OpenAI,
    # la capa compatible de Gemini, OpenRouter… (`openai_adapter.py`).
    COMPATIBLE_CON_OPENAI = "compatible_con_openai"
    # El SDK heredado `google-generativeai` (`gemini_adapter.py`).
    SDK_DE_GEMINI = "sdk_de_gemini"

    @property
    def etiqueta(self) -> str:
        """Lo que lee el administrador en el panel."""
        return _ETIQUETAS[self]


_ETIQUETAS = {
    Adaptador.COMPATIBLE_CON_OPENAI: "Compatible con la API de OpenAI",
    Adaptador.SDK_DE_GEMINI: "SDK de Google (google-generativeai)",
}


@dataclass(frozen=True)
class DelEntorno:
    """Un valor que da una variable de `Settings` (`app/core/config.py`).

    Se lee al usarse, no al importar: las pruebas que cambian `settings` siguen
    valiendo, y el valor es el del proceso que corre. La variable tiene que estar
    declarada en `Settings`; si no, `comprobar_el_registro` impide arrancar.
    """

    variable: str

    def valor(self) -> Any:
        return getattr(settings, self.variable)


def _valor(dato: Any) -> Any:
    return dato.valor() if isinstance(dato, DelEntorno) else dato


def _es_una_direccion(texto: str | None) -> bool:
    """Una URL http(s) con su servidor, sin espacios ni marcadores `<…>`."""
    texto = (texto or "").strip()
    if not texto or re.search(r"[<>\s]", texto):
        return False
    partes = urlsplit(texto)
    return partes.scheme in ("http", "https") and bool(partes.hostname)


class MotorSinConfigurar(ValueError):
    """Al motor le falta en este servidor lo que necesita para responder (`lo_que_falta`).

    Lo lanza el adaptador que construye la fábrica para un motor así, sin llamar a
    nadie: sin dirección, el cliente de OpenAI iría a la API de OpenAI.

    Es un `ValueError` como los demás fallos del proveedor, que los adaptadores
    envuelven en uno: todo `except` que los atrapa lo atrapa también, y el chat y el
    saludo lo distinguen con `isinstance` para avisar al administrador (valorado en
    la tercera revisión de código, 2026-10-18; `docs/BACKEND_SERVICES.md`).
    """


@dataclass(frozen=True)
class FichaDeMotor:
    """Todo lo propio de un motor. Los campos, en el orden en que se leen en la guía."""

    # Lo que guardan `system_config.llm_provider_active` y `messages.meta.provider`.
    # Cambiarlo deja huérfanos los valores ya guardados: no se cambia.
    id: str
    # Lo que ve el administrador (el panel y el chip del Resumen).
    nombre: str
    descripcion: str
    adaptador: Adaptador
    # El id del modelo que se pide al servidor.
    modelo: str | DelEntorno
    # El prompt de sistema. `prompt_fijo`: el modelo se entrenó con este texto exacto
    # y no se le anexa nada (las líneas de crisis viajan en el primer turno del
    # estudiante, y el sufijo del modo voz no se añade).
    prompt: str
    prompt_fijo: bool
    # Por petición, y también lectura del stream: no se recorta.
    tiempo_de_espera_ms: int | DelEntorno
    # La URL base (`…/v1`) del servidor. Solo `SDK_DE_GEMINI` vive sin ella.
    direccion: str | DelEntorno | None = None
    # Las variables de la clave, en orden: vale la primera con valor. Nunca el valor.
    # Vacía: el servidor no pide clave.
    clave: tuple[DelEntorno, ...] = ()
    # Otros valores que se aceptan al leer la base o `LLM_PROVIDER`.
    alias: tuple[str, ...] = ()
    # `max_tokens` del envío y del saludo, y del titulado. `None`: el del servidor.
    tope_de_respuesta: int | None = None
    tope_del_titulo: int | None = None
    # Fichas que caben en una ranura del servidor. Si se declara, el chat recorta los
    # turnos más viejos hasta que lo que manda quepa en ventana − tope − margen.
    ventana_de_contexto: int | None = None
    margen_de_la_ventana: int = 0
    # Lo que se añade a cada petición (`extra_body`) para que el servidor no razone en
    # oculto antes de contestar. `None`: no hace falta, o no se puede apagar.
    sin_razonamiento: dict[str, Any] | None = None
    # Cómo elige cada palabra el servidor, añadido a cada petición en el mismo `extra_body`:
    # `temperature`, `top_p` y los propios de `llama-server` (`min_p`, `repeat_penalty`,
    # `repeat_last_n`). `None`: lo que traiga el servidor. Una llamada que pide su propia
    # temperatura (la prueba del panel) manda sobre la de aquí.
    muestreo: dict[str, int | float] | None = None
    # Plazo total de los reintentos mientras el servidor responde 503 «Loading model»
    # (arranque en frío). Acota también los reintentos por 429, 502 y 504.
    plazo_del_arranque_en_frio_s: int | None = None
    # Lo que sondea `/llm/health`. `None`: `direccion` + `/models`.
    sondeo: str | None = None
    # Lo que el filtro de identidad no le deja decir de sí misma, además de su lista de
    # siempre: minúsculas, sin tildes ni espacios, porque mira el texto plegado.
    familias_vetadas: tuple[str, ...] = ()
    empresas_vetadas: tuple[str, ...] = ()
    # Lo que el panel le pregunta al administrador antes de activarlo. `None`: nada.
    aviso_al_elegirlo: str | None = None

    def direccion_efectiva(self) -> str | None:
        return _valor(self.direccion)

    def modelo_efectivo(self) -> str:
        return _valor(self.modelo)

    def clave_efectiva(self) -> str:
        """El valor de la primera variable de la clave que lo tenga; vacío si ninguna."""
        for variable in self.clave:
            valor = variable.valor()
            if valor:
                return valor
        return ""

    def variable_de_la_clave(self) -> str | None:
        """La variable de la que sale la clave: la primera con valor, o la primera declarada."""
        for variable in self.clave:
            if variable.valor():
                return variable.variable
        return self.clave[0].variable if self.clave else None

    def tiempo_de_espera_efectivo_ms(self) -> int:
        return int(_valor(self.tiempo_de_espera_ms))

    def lo_que_falta(self) -> str | None:
        """Lo que le falta en este servidor para poder responder, o `None` si nada.

        Hoy, solo la dirección de un motor compatible con la API de OpenAI: la de
        Mabel v1 sale de `LLM_BASE_URL`, que por defecto va vacía (2026-10-18).
        Cuenta como que falta también lo que no es una dirección http(s) de verdad,
        como el marcador de `.env.example` (`https://<workspace>--…`): copiada la
        plantilla tal cual, la ficha no se usa. Un motor sin configurar no se elige
        desde el panel, no responde (la fábrica le da un adaptador que no llama a
        nadie), no se sondea, y el arranque lo avisa (`fichas_sin_configurar`).
        """
        if self.adaptador is Adaptador.COMPATIBLE_CON_OPENAI and not _es_una_direccion(self.direccion_efectiva()):
            return self.direccion.variable if isinstance(self.direccion, DelEntorno) else "su dirección"
        return None

    def direccion_del_sondeo(self) -> str | None:
        if self.sondeo:
            return self.sondeo
        direccion = self.direccion_efectiva()
        return direccion.rstrip("/") + "/models" if direccion else None

    @property
    def presupuesto_de_entrada(self) -> int | None:
        """Lo que puede ocupar lo que se manda: la ventana menos la respuesta y el margen."""
        if self.ventana_de_contexto is None:
            return None
        return self.ventana_de_contexto - (self.tope_de_respuesta or 0) - self.margen_de_la_ventana


# ─────────────────────────────────────────────────────────────────────
# Mabel-Gemma4 v1 — el fine-tune, en Modal
# ─────────────────────────────────────────────────────────────────────
#
# El modelo del estudio (decisión 38: sin reentrenamiento). Gemma 4 E4B con QLoRA,
# cuantizado Q4_K_M, servido por `llama-server` en Modal (`docs/MODEL_TRAINING.md`).
#
# Dirección, modelo, clave y tiempo salen de las variables de siempre, para que un
# despliegue que ya las tiene siga igual: en producción, `LLM_BASE_URL` apunta a
# Modal, `LLM_MODEL` es `mabel-gemma4-e4b-Q4_K_M` y `LLM_TIMEOUT_MS` vale 180 000
# (un arranque en frío medido el 2026-09-26 tardó 201 s; el tiempo es por petición y
# es también la lectura del stream, así que no se recorta). La clave cae a
# `GEMINI_API_KEY` si `LLM_API_KEY` va vacía, como `effective_llm_api_key`: había
# `.env` que solo tenían esa. El servidor de Modal no pide clave (decisión 9).
#
# Los ajustes son los que decidió el PO el 2026-09-26 (cambio
# `seguridad-del-estudiante`, grupo 9), medidos contra el fine-tune en Modal con un A/B
# de 36 + 36 generaciones y el `/props` de `llama-server` (b9294: 4 ranuras de 8192
# fichas, `n_predict` −1, `repeat_penalty` 1,0):
#
# - **Sin razonamiento oculto.** Si nadie se lo impide, el servidor razona en inglés
#   en `delta.reasoning_content` antes de contestar: 10 de 36 respuestas lo hicieron,
#   3 salieron vacías, 1 dio error y la más lenta tardó 170 s. Con
#   `enable_thinking = false`, ninguna razonó y la más lenta tardó 3,5 s.
# - **Tope de 1000 fichas.** Con `n_predict` −1, una degeneración escribe hasta llenar
#   la ranura: 7740 y 7780 fichas en el A/B. Las respuestas normales midieron entre 18
#   y 158 (61 sin razonamiento): el tope deja más de seis veces la más larga y corta
#   una degeneración a una octava parte de lo que llegó a escribir. El título, 64: el
#   titulado corta a los 200 caracteres de todos modos, y con el tope el servidor deja
#   la ranura libre en cuanto lo escribe.
# - **La ventana, 8192 − 1000 − 256.** Una respuesta degenerada guardada en el
#   historial ocupaba la ranura entera, y el turno siguiente daba un 400 («exceeds the
#   available context size») o salía vacío. El margen, 256, es para las fichas de la
#   plantilla del chat y el error de la estimación (`ventana.py`).
# - **225 s de plazo para el arranque en frío.** Los arranques medidos van de 139 a
#   201 s hasta la primera palabra, y con 8 intentos de 10 s el adaptador se rindió a
#   los 86 s en uno de ellos. El plazo queda por debajo del tope del perfil frío de la
#   interfaz (`frontend/src/constants/llmWait.ts`): el estudiante tiene que ver el
#   aviso del servidor, no el de la espera fallida.
# - **El muestreo, declarado** (2026-12-07, por decisión del equipo de desarrollo). Sin
#   él, `llama-server` toma los valores de Gemma de los metadatos del GGUF: temperatura
#   1,0, top_k 64, top_p 0,95, min_p 0,05 y sin penalización de repetición. Medido en
#   Modal con 816 generaciones (2026-12-02; la entrada armada por `entrada_del_turno` y
#   las guardas reales), así se rompían 10 de 204 respuestas: cascadas de asteriscos,
#   listas en inglés, el tope de 1000 fichas. Con temperatura 0,7, top_p 0,9, min_p 0,1
#   y `repeat_penalty` 1,05 sobre las últimas 128 fichas, 0 de 204 (p ≈ 0,002); bajar
#   solo la temperatura no bastaba (5 de 90). Con él bajaron los cortes de identidad
#   (7 → 1), en crisis preguntó más veces si la persona estaba a salvo (3 → 7 de 9) y la
#   mediana de la latencia subió unos 0,4 s.
#
# Hasta este cambio, todo esto se encendía si `LLM_MODEL` empezaba por `mabel-gemma4`
# (`fine_tune.es_el_fine_tune`). Ahora lo lleva la ficha, y el alias del modelo en
# Modal puede llamarse como sea.
MABEL_GEMMA4_V1 = FichaDeMotor(
    id="mabel_gemma4",
    alias=("openai_compat",),
    nombre="Mabel-Gemma4 v1",
    descripcion=(
        "El fine-tune de Mabel: Gemma 4 E4B cuantizado (Q4_K_M), servido por llama-server en Modal. "
        "Es el motor del estudio."
    ),
    adaptador=Adaptador.COMPATIBLE_CON_OPENAI,
    direccion=DelEntorno("LLM_BASE_URL"),
    modelo=DelEntorno("LLM_MODEL"),
    clave=(DelEntorno("LLM_API_KEY"), DelEntorno("GEMINI_API_KEY")),
    prompt=MABEL_GEMMA4_SYSTEM_PROMPT,
    prompt_fijo=True,
    tope_de_respuesta=1000,
    tope_del_titulo=64,
    ventana_de_contexto=8192,
    margen_de_la_ventana=256,
    sin_razonamiento={"chat_template_kwargs": {"enable_thinking": False}},
    muestreo={"temperature": 0.7, "top_p": 0.9, "min_p": 0.1, "repeat_penalty": 1.05, "repeat_last_n": 128},
    tiempo_de_espera_ms=DelEntorno("LLM_TIMEOUT_MS"),
    plazo_del_arranque_en_frio_s=225,
    familias_vetadas=("gemma",),
    empresas_vetadas=("google", "deepmind"),
)


# ─────────────────────────────────────────────────────────────────────
# Gemini — el respaldo
# ─────────────────────────────────────────────────────────────────────
#
# Se queda de respaldo con sus dos defectos arreglados (decisión 31): ARQ3-01 (una
# respuesta bloqueada llegaba como límite del proveedor, `chat_service`) y ARQ3-02 (el
# panel mezclaba su modelo con la dirección de Modal). Corrió en producción hasta el
# 2026-09-20 con el prompt genérico, medido con el banco de prompts (`prompts.py`).
#
# Su sondeo es la lista de modelos de la capa compatible de Gemini: no gasta fichas.
# La clave cae a `LLM_API_KEY` si `GEMINI_API_KEY` va vacía, como hacía ya el sondeo;
# el adaptador solo miraba la primera, y el chip decía «listo» con un adaptador sin
# clave.
#
# Con este motor, los mensajes salen hacia Google: el consentimiento lo dice, y el
# panel lo pregunta antes de activarlo.
GEMINI = FichaDeMotor(
    id="gemini",
    alias=("gemini_native",),
    nombre="Gemini",
    descripcion=(
        "Respaldo. El modelo de Google por su SDK nativo, con el prompt genérico de Mabel. "
        "Con él, los mensajes de los estudiantes salen hacia Google."
    ),
    adaptador=Adaptador.SDK_DE_GEMINI,
    modelo=DelEntorno("GEMINI_MODEL"),
    clave=(DelEntorno("GEMINI_API_KEY"), DelEntorno("LLM_API_KEY")),
    prompt=MABEL_GENERICO_SYSTEM_PROMPT,
    prompt_fijo=False,
    tiempo_de_espera_ms=DelEntorno("GEMINI_TIMEOUT_MS"),
    sondeo="https://generativelanguage.googleapis.com/v1beta/openai/models",
    familias_vetadas=("gemini",),
    empresas_vetadas=("google", "deepmind"),
    aviso_al_elegirlo=(
        "Con Gemini, los mensajes de los estudiantes salen hacia la API de Google, que es de pago "
        "y necesita GEMINI_API_KEY."
    ),
)


# Los motores declarados, en el orden en que los enseña el panel.
MOTORES: tuple[FichaDeMotor, ...] = (MABEL_GEMMA4_V1, GEMINI)

# El que responde si nada dice otra cosa: sin base y con `LLM_PROVIDER` vacía.
MOTOR_POR_DEFECTO = MABEL_GEMMA4_V1

# Lo que el chat supone de un motor que nadie declaró: nada. Prompt genérico, que
# admite anexos, y ningún ajuste. La fábrica solo devuelve motores declarados; esto es
# para quien construye el chat con un nombre propio (las pruebas), que hasta este
# cambio recibía ese mismo trato con cualquier nombre distinto del fine-tune.
MOTOR_SIN_DECLARAR = FichaDeMotor(
    id="",
    nombre="Motor sin declarar",
    descripcion="Un motor que ninguna ficha declara: prompt genérico y ningún ajuste.",
    adaptador=Adaptador.COMPATIBLE_CON_OPENAI,
    modelo="",
    prompt=MABEL_GENERICO_SYSTEM_PROMPT,
    prompt_fijo=False,
    tiempo_de_espera_ms=0,
)


def ficha(nombre: str | None) -> FichaDeMotor | None:
    """La ficha cuyo id o alias es `nombre`, sin distinguir mayúsculas ni espacios."""
    if not isinstance(nombre, str):
        return None
    buscado = nombre.strip().lower()
    if not buscado:
        return None
    for motor in MOTORES:
        if buscado == motor.id or buscado in motor.alias:
            return motor
    return None


def ficha_de(nombre: str | None) -> FichaDeMotor:
    """La ficha con la que trabaja el chat para el motor `nombre`.

    Sin nombre, la del motor por defecto; con el de una ficha, esa; con cualquier otro,
    la de un motor sin declarar (`MOTOR_SIN_DECLARAR`).
    """
    if nombre is None:
        return MOTOR_POR_DEFECTO
    return ficha(nombre) or MOTOR_SIN_DECLARAR


def primera_con(adaptador: Adaptador) -> FichaDeMotor:
    """La primera ficha declarada con ese adaptador: la de quien lo construye sin ficha."""
    for motor in MOTORES:
        if motor.adaptador is adaptador:
            return motor
    raise LookupError(f"Ninguna ficha declara el adaptador {adaptador.value}.")


def ids_declarados() -> tuple[str, ...]:
    return tuple(motor.id for motor in MOTORES)


def fichas_sin_configurar() -> list[tuple[FichaDeMotor, str]]:
    """Las fichas declaradas a las que este servidor no les da lo que necesitan, con lo que falta."""
    return [(motor, falta) for motor in MOTORES if (falta := motor.lo_que_falta())]


def _union(listas) -> tuple[str, ...]:
    vistos: list[str] = []
    for lista in listas:
        vistos.extend(nombre for nombre in lista if nombre not in vistos)
    return tuple(vistos)


def familias_vetadas() -> tuple[str, ...]:
    """Las familias de modelos que declaran todas las fichas, sin repetir y en orden."""
    return _union(motor.familias_vetadas for motor in MOTORES)


def empresas_vetadas() -> tuple[str, ...]:
    """Las empresas que declaran todas las fichas, sin repetir y en orden."""
    return _union(motor.empresas_vetadas for motor in MOTORES)


# ─────────────────────────────────────────────────────────────────────
# La comprobación: una ficha mal declarada impide arrancar
# ─────────────────────────────────────────────────────────────────────

_ID = re.compile(r"[a-z][a-z0-9_]*")
_NOMBRE_VETADO = re.compile(r"[a-z][a-z0-9]*")


def _variables(motor: FichaDeMotor) -> list[str]:
    datos = (motor.direccion, motor.modelo, motor.tiempo_de_espera_ms, *motor.clave)
    return [dato.variable for dato in datos if isinstance(dato, DelEntorno)]


def _problemas(motor: FichaDeMotor) -> list[str]:
    problemas = []
    if not _ID.fullmatch(motor.id):
        problemas.append("su id tiene que ir en minúsculas, sin espacios ni guiones, y empezar por una letra")
    for alias in motor.alias:
        if not _ID.fullmatch(alias):
            problemas.append(f"su alias {alias!r} tiene que ir como un id: en minúsculas, sin espacios ni guiones")
    if not motor.nombre.strip():
        problemas.append("le falta el nombre que ve el administrador")
    if not isinstance(motor.adaptador, Adaptador):
        problemas.append(f"su adaptador, {motor.adaptador!r}, no es ninguno de los que existen")
    compatible = motor.adaptador is Adaptador.COMPATIBLE_CON_OPENAI
    if compatible and motor.direccion is None:
        problemas.append("un motor compatible con la API de OpenAI necesita su dirección")
    if compatible and not (
        isinstance(motor.plazo_del_arranque_en_frio_s, int) and motor.plazo_del_arranque_en_frio_s > 0
    ):
        problemas.append("un motor compatible con la API de OpenAI necesita el plazo total del arranque en frío")
    if not compatible and (motor.sin_razonamiento is not None or motor.muestreo is not None):
        problemas.append("solo el adaptador compatible con la API de OpenAI puede añadir campos a la petición")
    if motor.muestreo is not None and not (
        isinstance(motor.muestreo, dict)
        and all(isinstance(nombre, str) and nombre for nombre in motor.muestreo)
        and all(
            isinstance(valor, int | float) and not isinstance(valor, bool) and math.isfinite(valor)
            for valor in motor.muestreo.values()
        )
    ):
        problemas.append("su muestreo lleva números con su nombre: la temperatura, los cortes y la penalización")
    elif motor.muestreo and (pisados := sorted(_LO_QUE_LA_PETICION_YA_LLEVA & motor.muestreo.keys())):
        problemas.append(f"su muestreo pisaría lo que la petición ya lleva: {', '.join(pisados)}")
    if motor.direccion is None and not motor.sondeo:
        problemas.append("sin dirección, necesita la dirección que sondea la salud del modelo")
    for nombre, tope in (("tope de respuesta", motor.tope_de_respuesta), ("tope del título", motor.tope_del_titulo)):
        if tope is not None and not (isinstance(tope, int) and tope > 0):
            problemas.append(f"su {nombre} tiene que ser un número de fichas mayor que cero")
    if motor.ventana_de_contexto is not None:
        if motor.tope_de_respuesta is None:
            problemas.append("con ventana de contexto, necesita su tope de respuesta para saber cuánto cabe")
        elif (motor.presupuesto_de_entrada or 0) <= 0:
            problemas.append("su ventana no deja sitio a lo que se manda, con el tope y el margen descontados")
    if isinstance(motor.tiempo_de_espera_ms, int) and motor.tiempo_de_espera_ms <= 0:
        problemas.append("su tiempo de espera tiene que ser mayor que cero")
    for variable in _variables(motor):
        if variable not in Settings.model_fields:
            problemas.append(f"lee la variable {variable}, que `Settings` no declara")
    for vetado in (*motor.familias_vetadas, *motor.empresas_vetadas):
        if not _NOMBRE_VETADO.fullmatch(vetado):
            problemas.append(
                f"el nombre vetado {vetado!r} tiene que ir en minúsculas, sin tildes ni espacios, como lo ve el filtro"
            )
    return problemas


# Lo que la petición ya lleva con nombre propio, o lo que pone `sin_razonamiento`: desde el
# muestreo lo pisaría, porque el SDK pone el cuerpo extra en la raíz del JSON, encima de los
# parámetros con nombre (un `max_tokens` anularía el tope del título). La temperatura sí puede ir:
# el adaptador la quita cuando la llamada pide la suya.
_LO_QUE_LA_PETICION_YA_LLEVA = frozenset(
    {"model", "messages", "stream", "stream_options", "max_tokens", "max_completion_tokens", "chat_template_kwargs"}
)


def comprobar_el_registro(motores: tuple[FichaDeMotor, ...] | None = None) -> None:
    """Lanza `ValueError` nombrando la ficha y la regla si alguna está mal declarada."""
    motores = MOTORES if motores is None else motores
    if not motores:
        raise ValueError("El registro de motores está vacío: la plataforma necesita al menos una ficha.")
    vistos: dict[str, str] = {}
    for motor in motores:
        problemas = _problemas(motor)
        for nombre in (motor.id, *motor.alias):
            if nombre in vistos:
                problemas.append(f"«{nombre}» ya lo usa la ficha «{vistos[nombre]}»")
            vistos[nombre] = motor.id
        if problemas:
            raise ValueError(f"La ficha del motor «{motor.id}» está mal declarada: " + "; ".join(problemas) + ".")


comprobar_el_registro()
