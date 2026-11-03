import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Discriminator, Field, Tag

from app.schemas.contrato import Respuesta, RespuestaConClavesOpcionales
from app.schemas.vocabularios import CalidadDeSueno, EstadoDeReporte, FocoDelCheckin, MotivoDeReporte, RolDeMensaje

# --- Session schemas ---


class CreateSessionRequest(BaseModel):
    """Payload para POST /sessions.

    `checkin_payload` es opcional: si viene, la sesión nace con el
    check-in ya completado y `checkin_completed_at` marcado en la
    misma transacción (lazy session creation pattern). Esto permite
    que el frontend retrase la creación de sesión hasta que haya una
    acción real (submit del check-in o primer mensaje), evitando
    sesiones "huérfanas" creadas por simple navegación.
    """

    topic_hint: str | None = None
    checkin_payload: "CheckinPayload | None" = None


class SessionResponse(Respuesta):
    id: uuid.UUID
    started_at: datetime
    ended_at: datetime | None = None
    topic_hint: str | None = None
    checkin_opt_in: bool
    checkin_completed_at: datetime | None = None
    avatar_used: bool

    model_config = {"from_attributes": True}


class CreateSessionResponse(SessionResponse):
    previous_session_closed: bool = False


class SessionDetailResponse(SessionResponse):
    checkin_payload: dict | None = None
    meta: dict | None = None


# --- Check-in schemas ---


class CheckinPayload(BaseModel):
    """Payload del check-in inicial.

    Reformulado 2026-05-23 para soportar los 7 campos opcionales
    propuestos por research-analytics agent:
      - mood (0-10): ánimo (5 caritas en UI, mapeado a 0/2/5/8/10)
      - energy (1-4): recursos para el día
      - stress (1-4): qué tan abrumada/o
      - sleep_quality (string): calidad subjetiva de sueño
      - sleep (0-24): horas exactas opcional
      - loneliness (1-4): conexión social
      - focus (list o string): multi-select; string admitido por compat legacy
      - focus_other (max 80): texto libre cuando focus incluye 'Otro'
      - note (max 500): texto libre adicional

    TODOS los campos son opcionales — el frontend permite enviar
    payload parcial. La pre-2026-05-23 versión obligaba `mood`, esto
    cambió porque ahora todo el formulario es opcional.

    Focos válidos ampliados: Pareja y Futuro añadidos (cubren clusters
    prevalentes en universitarios colombianos sin caer en 'Otro').
    """

    mood: int | None = Field(default=None, ge=0, le=10)
    energy: int | None = Field(default=None, ge=1, le=4)
    stress: int | None = Field(default=None, ge=1, le=4)
    sleep_quality: CalidadDeSueno | None = None
    sleep: float | None = Field(default=None, ge=0, le=24)
    loneliness: int | None = Field(default=None, ge=1, le=4)
    # `focus` admite tanto lista (multi-select actual) como string
    # (formato legacy). Validamos los valores conocidos pero NO
    # rechazamos otros para no romper sesiones antiguas.
    #
    # La lista tiene tope de 8, el número de opciones distintas (PER2-04,
    # 2026-09-26): sin él, una lista con miles de valores repetidos se
    # guardaba en la sesión y viajaba en el prompt de cada mensaje. Va sobre
    # el miembro lista de la unión porque sobre la unión entera Pydantic no
    # lo aplica de forma fiable. Las respuestas devuelven `checkin_payload`
    # como `dict`, así que no afecta a lo ya guardado.
    focus: Annotated[list[FocoDelCheckin], Field(max_length=8)] | FocoDelCheckin | None = None
    focus_other: str | None = Field(default=None, max_length=80)
    note: str | None = Field(default=None, max_length=500)


class UpdateSessionCheckin(BaseModel):
    checkin_payload: CheckinPayload


class UpdateSessionTitle(BaseModel):
    """Renombrar la conversación (2026-09-20).

    `topic_hint` es el nombre que se ve en la cabecera del chat y en la
    barra lateral. Lo pone Mabel sola tras el primer intercambio; esto
    permite al estudiante cambiarlo.

    El campo es obligatorio y no admite vacío: borrar el nombre dejaría
    la conversación como «Conversación» en la lista y sin forma de
    distinguirla de las demás. Para eso ya está el título automático.
    """

    topic_hint: str = Field(min_length=1, max_length=80)


class UpdateSessionEnd(BaseModel):
    action: Literal["end"]


# --- Message schemas ---


# Topes del contexto que manda el cliente sin historial. Son defensas contra
# peticiones abusivas, no la ventana: el servidor recorta después a
# `CONTEXT_WINDOW_SIZE`. El cliente no manda nunca más turnos ni turnos más
# largos que esto (`chatStore.ts`), así que un 422 aquí no le cuesta a nadie un
# mensaje legítimo.
MAX_TURNOS_DE_CONTEXTO = 50
MAX_CARACTERES_POR_TURNO = 8000


class TurnoFirmado(BaseModel):
    """Un turno anterior de la conversación abierta, con la firma que le puso el servidor.

    Sin historial, el cliente manda los turnos de su hilo en memoria para que
    Mabel recuerde lo hablado; el servidor los usa y no los guarda. `firma` es
    opcional en el esquema a propósito: un turno sin firma válida se descarta
    en silencio, sin rechazar el mensaje (`app/core/firma_de_turnos.py`).
    """

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=MAX_CARACTERES_POR_TURNO)
    firma: str | None = Field(default=None, max_length=128)


class SendMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2000)
    # Si el mensaje viene del modo voz, el backend ajusta el system
    # prompt para responder breve y conversacional — evita markdown,
    # emojis y respuestas largas que suenan robóticas en TTS.
    voice_mode: bool = Field(default=False)
    # Sin historial, los turnos anteriores de la conversación abierta, en
    # orden (2026-09-26). Con historial se ignora: la memoria es la base. Un
    # cliente que no lo mande funciona como antes, sin memoria.
    contexto: list[TurnoFirmado] = Field(default_factory=list, max_length=MAX_TURNOS_DE_CONTEXTO)
    # «Reintentar» un turno que se quedó sin respuesta (P01, cambio
    # `pulido-del-estudiante`): el mensaje ya llegó una vez, y el servidor lo
    # responde sin guardarlo otra vez ni repetirlo en el contexto si es el
    # último turno que conoce. Si no lo es, es un mensaje nuevo.
    reintento: bool = Field(default=False)
    # Con `reintento`, el id de la última respuesta de Mabel que el cliente tiene en
    # su hilo. Si la respuesta guardada es esa, no es la de este mensaje, sino la de
    # uno anterior con el mismo texto («sí»), y este es un mensaje nuevo. Texto y no
    # UUID: sin historial el cliente no tiene un id del servidor (`done-…`, `saludo-…`),
    # y un 422 aquí costaría el mensaje.
    ultima_respuesta_conocida: str | None = Field(default=None, max_length=64)


class MessageResponse(Respuesta):
    id: uuid.UUID
    role: RolDeMensaje
    content: str
    created_at: datetime
    safety_flags: dict | None = None

    model_config = {"from_attributes": True}


# --- Greeting schemas ---


class GreetingMessage(Respuesta):
    """El saludo de Mabel al abrir una conversación con el check-in hecho.

    `id` es nulo cuando no se guardó: con el historial apagado el saludo solo
    vive en la pantalla del estudiante. `created_at` es una fecha, y la
    serializa este contrato, igual con historial que sin él. Hasta el
    2026-09-26 el router devolvía un diccionario armado a mano y la fecha
    salía en dos formatos distintos según el historial (ARQ2-01).
    """

    id: uuid.UUID | None
    role: Literal["assistant"]
    content: str
    created_at: datetime
    # Solo sin historial: la firma con la que el cliente lo devuelve como
    # contexto para que Mabel recuerde cómo abrió la conversación
    # (`app/core/firma_de_turnos.py`). Con historial va a `null`.
    firma: str | None = None


class GreetingResponse(Respuesta):
    """Respuesta de `POST /sessions/{id}/greeting`: el saludo, o `null` si no hay saludo que dar."""

    greeting: GreetingMessage | None


class FalloDelSaludo(BaseModel):
    """El evento del stream del saludo cuando no llega (tercera y cuarta revisión, 2026-10-18).

    Porque falló el proveedor, o porque el modelo degeneró, llegó a su tope o no dijo
    nada. No es `{"greeting": null}`, que el cliente lee como «ya se dio»: con este, la
    espera termina con un aviso, y el siguiente intento genera el saludo. `error`
    es el aviso que debe leer el estudiante, o `null` si vale el de su pantalla.
    """

    error: str | None


# --- Los eventos del chat (A-1, cambio `contratos-en-las-fronteras`) ---
#
# El stream de `POST /sessions/{id}/messages` emite cinco formas, que se distinguen por
# sus claves: no hay un campo `tipo`, ni el `event:` de SSE. Sería un cambio de
# protocolo, y la PWA guarda clientes viejos en caché que tienen que seguir leyendo el
# sobre (y uno nuevo, a un servidor revertido). El servicio construye estos modelos y
# el router es el único que los serializa (`session_router.serializar_evento`), con los
# mismos bytes que cuando el servicio los escribía a mano: las claves en este orden, las
# que solo a veces viajan, solo cuando alguien les dio valor.


class FirmaEvent(RespuestaConClavesOpcionales):
    """Sin historial, lo primero del stream: la firma del mensaje del estudiante (2026-11-01).

    Si la conexión se corta después, el turno queda firmado igual, y «Reintentar» no
    cuenta como un mensaje nuevo.
    """

    firma_usuario: str


class RiskEvent(RespuestaConClavesOpcionales):
    """El prefiltro detectó riesgo en el mensaje: el cliente abre el panel SOS antes de la respuesta."""

    risk_detected: Literal[True]
    severity: int


class TokenEvent(RespuestaConClavesOpcionales):
    """Un trozo de la respuesta de Mabel, ya pasado por las guardas de salida."""

    token: str


class ErrorEvent(RespuestaConClavesOpcionales):
    """Un turno que termina sin respuesta: el aviso, con el recordatorio del SOS.

    Sin historial lleva la firma del mensaje (`null` si el servidor no tiene con qué
    firmar), para que vuelva como contexto en el siguiente.
    """

    error: str
    firma_usuario: str | None = None


class DoneEvent(RespuestaConClavesOpcionales):
    """El cierre del turno. `message_id` es nulo sin historial; lo demás, solo cuando aplica.

    `risk_detected` (la respuesta pidió el panel SOS), `topic_hint` (el nombre que Mabel
    le puso a la conversación), `aviso` (lo que pasó si la respuesta se cortó o el
    proveedor falló tras el texto) y, sin historial, las dos firmas del turno.
    """

    done: Literal[True]
    message_id: uuid.UUID | None
    latency_ms: int
    risk_detected: bool = False
    topic_hint: str | None = None
    aviso: str | None = None
    firma_usuario: str | None = None
    firma_respuesta: str | None = None


def _forma_del_evento(evento: object) -> str | None:
    """Qué evento es, por sus claves, en el orden en que las mira el cliente (`chatStore`)."""
    claves = set(evento) if isinstance(evento, dict) else set(getattr(evento, "model_fields_set", ()))
    if "done" in claves:
        return "cierre"
    if "error" in claves:
        return "error"
    if "token" in claves:
        return "token"
    if "risk_detected" in claves:
        return "riesgo"
    if "firma_usuario" in claves:
        return "firma"
    return None


ChatEvent = Annotated[
    Annotated[DoneEvent, Tag("cierre")]
    | Annotated[ErrorEvent, Tag("error")]
    | Annotated[TokenEvent, Tag("token")]
    | Annotated[RiskEvent, Tag("riesgo")]
    | Annotated[FirmaEvent, Tag("firma")],
    Discriminator(_forma_del_evento),
]
"""Cualquiera de los cinco eventos del chat. El discriminador decide por las claves."""


# --- Report schemas ---


class CreateReportRequest(BaseModel):
    reason: MotivoDeReporte
    severity: int | None = Field(default=None, ge=1, le=5)
    details: str | None = Field(default=None, max_length=1000)


class ReportResponse(Respuesta):
    id: uuid.UUID
    message_id: uuid.UUID
    reason: MotivoDeReporte
    severity: int | None = None
    details: str | None = None
    status: EstadoDeReporte
    created_at: datetime

    model_config = {"from_attributes": True}


class ReportCheckResponse(Respuesta):
    already_reported: bool


# --- Session rating (corazones, 1-5) ---


class SessionRatingUpsertRequest(BaseModel):
    """Payload para PUT /sessions/:id/rating. `rating` debe estar en
    [1, 5]; el backend además impone UNIQUE(session_id, user_id) así
    que llamar este endpoint dos veces actualiza el valor, no duplica."""

    rating: int = Field(ge=1, le=5)


class SessionRatingResponse(Respuesta):
    rating: int
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
