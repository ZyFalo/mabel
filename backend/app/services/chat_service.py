"""El turno del chat: enviar un mensaje, reintentarlo, saludar y titular, con sus anotaciones.

`ChatService` orquesta la llamada al modelo con sus guardas: el prefiltro, la
envoltura de salida (`ProveedorVigilado`), el posfiltro, la segunda capa, el
guardado y el cierre. Hereda de `SessionService` el ciclo de vida de la
conversación (crear, listar, leer, ajustar el check-in, renombrar, finalizar y
listar los mensajes), que no llama al modelo y vive en `session_service.py`
desde el 2026-11-03 (ARQ2-03b, cambio `archivos-grandes`). Las funciones puras
que usa el turno viven en `services/chat/`: las líneas de crisis, la entrada del
modelo y los avisos del turno.
"""

import asyncio
import hashlib
import logging
import time
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, update
from sqlalchemy.exc import IntegrityError

from app.core.centinelas import SESSION_ENDED
from app.core.config import settings
from app.core.firma_de_turnos import firmar_turno, turno_es_valido
from app.models.message import Message
from app.models.session import Session
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.session_repository import SessionRepository
from app.schemas.chat import ChatEvent, DoneEvent, FirmaEvent, RiskEvent, TokenEvent

# Los nombres de `services/chat/` que importan las pruebas y los guiones desde aquí,
# de cuando vivían en este archivo, se reexportan con el alias redundante (`X as X`).
from app.services.chat.avisos_del_turno import AVISO_DE_LARGO as AVISO_DE_LARGO
from app.services.chat.avisos_del_turno import ERROR_DE_ARRANQUE_EN_FRIO as ERROR_DE_ARRANQUE_EN_FRIO
from app.services.chat.avisos_del_turno import ERROR_DE_CONFIGURACION as ERROR_DE_CONFIGURACION
from app.services.chat.avisos_del_turno import ERROR_DE_DEGENERACION_SIN_TEXTO as ERROR_DE_DEGENERACION_SIN_TEXTO
from app.services.chat.avisos_del_turno import ERROR_DE_LARGO_SIN_TEXTO as ERROR_DE_LARGO_SIN_TEXTO
from app.services.chat.avisos_del_turno import ERROR_DE_RESPUESTA_VACIA as ERROR_DE_RESPUESTA_VACIA
from app.services.chat.avisos_del_turno import ERROR_DE_TIEMPO_AGOTADO as ERROR_DE_TIEMPO_AGOTADO
from app.services.chat.avisos_del_turno import TURNO_VACIO as TURNO_VACIO
from app.services.chat.avisos_del_turno import SaludoFallido as SaludoFallido
from app.services.chat.avisos_del_turno import (
    _aviso_del_saludo_fallido,
    _cierre_sin_respuesta,
    _sin_texto,
    aviso_del_fallo_del_proveedor,
)
from app.services.chat.avisos_del_turno import con_recordatorio_del_sos as con_recordatorio_del_sos
from app.services.chat.entrada_del_modelo import _voice_mode_system_suffix as _voice_mode_system_suffix
from app.services.chat.entrada_del_modelo import entrada_del_saludo, entrada_del_turno
from app.services.chat.lineas_de_crisis import _LINEA_MARCABLE_RE as _LINEA_MARCABLE_RE
from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO as _LINEAS_DE_CRISIS_POR_DEFECTO
from app.services.chat.lineas_de_crisis import _lineas_reconocidas as _lineas_reconocidas
from app.services.chat.lineas_de_crisis import _lineas_usables as _lineas_usables
from app.services.llm.motores import ficha_de
from app.services.llm.prompts import SESSION_TITLE_SYSTEM_PROMPT, looks_like_title
from app.services.llm.provider import LLMProvider
from app.services.llm.vigilancia import MOTIVO_DEGENERACION, MOTIVO_LARGO, ProveedorVigilado
from app.services.session_service import SessionService

# Tope del rastro de turnos sin respuesta en `sessions.meta`. Una sesión
# con el proveedor caído podría acumular decenas; lo que hace falta saber
# es que pasó y cuándo, no tener las cien veces.
_MAX_TURNOS_FALLIDOS = 20

# La clave de `messages.meta` que dice que el cierre de esa respuesta pidió el panel
# SOS. Un booleano, sin ningún texto: el reintento la lee para pedirlo igual
# (`ChatService._entregar_respuesta_guardada`). Ninguna salida del panel lee `meta`.
CLAVE_DEL_PANEL_SOS = "panel_sos"


def _anotacion_de_corte(corte: dict) -> dict:
    """La clave `corte` de `messages.meta` cuando la envoltura cortó la respuesta.

    Solo el motivo, para contar en producción cuántas respuestas se cortan sin
    leer ningún contenido. Sin corte no hay clave.
    """
    return {"corte": corte["motivo"]} if corte else {}


@dataclass(frozen=True)
class SaludoPreparado:
    """Lo que el saludo necesita para llamar al modelo, leído antes de abrir su stream.

    Lo arma `ChatService.preparar_saludo`, que lee la base y suelta la conexión,
    y lo consume `generar_saludo` dentro del stream, sin volver a leer nada
    antes del modelo (R2-5). Cambio `saludo-con-latido`.
    """

    session_id: uuid.UUID
    save_history: bool
    system_prompt: str
    mensajes: list[dict]
    # Las líneas del turno, para la guarda de números de la envoltura (decisión 55).
    lineas: list[dict]


class ChatService(SessionService):
    """El turno del chat. Hereda de `SessionService` el ciclo de vida de la conversación.

    Hereda en vez de componer (decisión 15 de `archivos-grandes`, 2026-11-03): así
    conserva su interfaz pública —las pruebas y los guiones lo construyen para crear
    una conversación o ajustar su check-in— sin un solo método que delegue, y la
    comprobación de propiedad (`get_session`) existe una sola vez, también para el
    saludo y el envío. Las rutas que no llaman al modelo construyen un
    `SessionService`, sin proveedor.
    """

    def __init__(
        self,
        session_repo: SessionRepository,
        message_repo: MessageRepository,
        preference_repo: PreferenceRepository,
        llm: LLMProvider,
        guardrails=None,
        provider_name: str | None = None,
        config_repo=None,
    ) -> None:
        """`provider_name` es el id de la ficha del motor activo (`motores.py`).
        Recibido por inyección desde session_router para que el chat service
        tome de esa ficha lo suyo —el prompt, si se le puede anexar algo, la
        ventana y el tope del título— sin volver a leer system_config (lo lee
        el factory una sola vez por request). Sin él, el motor por defecto; con
        un nombre que ninguna ficha declara, un motor sin ajustes
        (`motores.ficha_de`). CR-02/CR-03 (review 2026-05-25): reemplaza una
        función global estática que rompía el switch admin runtime
        (voice-mode TTS suffix quedaba dead code para Gemini); se retiró
        del todo el 2026-09-26.

        `config_repo` es el `SystemConfigRepository` de la request, de donde
        salen las líneas de crisis que el prompt nombra. Es la MISMA
        instancia que ya usan los guardrails (`session_router._get_chat_service`),
        y eso es lo que hace que la lectura no cueste nada: el repositorio
        cachea por instancia y carga todas las filas de `system_config` en
        un solo SELECT, que los guardrails ya disparan en el pre-filtro de
        cada mensaje. Opcional (`None`) para que los tests y los scripts
        que no la necesitan puedan construir el servicio sin BD; en ese
        caso se usa el respaldo nacional.

        `llm` se envuelve siempre en `ProveedorVigilado` (2026-09-26): así
        el envío, el saludo y el titulado pasan por las mismas guardas de
        salida, y ninguna llamada nueva al modelo puede nacer sin ellas. Se
        envuelve aquí y no en la factoría porque las pruebas y los scripts
        construyen el servicio directamente y se la saltarían.
        """
        super().__init__(session_repo, message_repo, preference_repo)
        if llm is not None and not isinstance(llm, ProveedorVigilado):
            llm = ProveedorVigilado(llm)
        self.llm: ProveedorVigilado | None = llm
        self.guardrails = guardrails
        self.motor = ficha_de(provider_name)
        self.provider_name = provider_name or self.motor.id
        self.config_repo = config_repo

    async def _lineas_de_crisis(self) -> list[dict]:
        """Las líneas que el prompt va a nombrar, leídas del panel de admin.

        Dos garantías, y las dos importan más que la exactitud del dato:

        1. **Nunca levanta.** Una excepción leyendo `system_config` no
           puede tumbar el envío de un mensaje: el estudiante perdería su
           turno por un fallo en un dato accesorio.
        2. **Nunca devuelve vacío.** Si la configuración está vacía, viene
           ilegible o no queda ninguna entrada marcable, cae al respaldo
           nacional. Un prompt sin líneas es una Mabel que, ante una
           crisis, no sabe a dónde derivar.
        """
        crudas = []
        if self.config_repo is not None:
            try:
                crudas = await self.config_repo.get_sos_hotline_numbers()
            except Exception:  # noqa: BLE001 — ver garantía 1 del docstring
                import logging

                logging.getLogger(__name__).warning(
                    "No se pudieron leer las líneas de crisis de system_config; se usa el respaldo nacional.",
                    exc_info=True,
                )
                crudas = []
        return _lineas_usables(crudas) or list(_LINEAS_DE_CRISIS_POR_DEFECTO)

    async def _anotar_turno_fallido(self, session, err_class: str) -> None:
        """Deja constancia de que un turno se quedó sin respuesta.

        Va en `sessions.meta` y no en `messages` ni en `safety_events`: es
        la única superficie que no consume nadie más, así que no altera el
        contexto del modelo, ni las métricas del estudio, ni la bandeja
        clínica. Se guarda la CLASE del error, no su texto: el mensaje
        puede llevar detalles del proveedor y esta columna sobrevive.

        Nada de esto puede costarle al estudiante el aviso que espera, así
        que cualquier fallo al anotar se traga.
        """
        try:

            def anotar(meta: dict, fila) -> dict:
                fallidos = list(meta.get("turnos_sin_respuesta") or [])
                fallidos.append({"cuando": datetime.now(UTC).isoformat(), "error": err_class})
                meta["turnos_sin_respuesta"] = fallidos[-_MAX_TURNOS_FALLIDOS:]
                return meta

            # Sobre el `meta` que hay en la base, no sobre la copia que el turno
            # cargó al empezar: mientras el modelo pensaba, el estudiante pudo
            # ajustar el check-in, y escribir la copia lo borraba (ARQ2-02). El
            # stream ya terminó, así que el bloqueo no dura ninguna espera.
            await self.session_repo.fusionar_meta(session.id, anotar)
            await self.session_repo.db.commit()
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).exception(
                "No se pudo anotar el turno fallido de la sesión %s", getattr(session, "id", "?")
            )

    async def _anotar_saludo(
        self, session_id: uuid.UUID, cliente_se_fue: Callable[[], Awaitable[bool]] | None = None
    ) -> None:
        """Deja constancia de que Mabel ya saludó en esta conversación sin historial.

        Solo la HORA, en `sessions.meta["saludo_generado_at"]`, nunca el
        contenido: el estudiante pidió no guardar. Con la marca, una recarga
        no vuelve a generar el saludo (flujo aprobado por el PO el
        2026-09-26). Se escribe con el stream ya terminado, en una transacción
        nueva: nada puede quedar entre el `commit()` de antes del modelo y el
        modelo (R2-5).

        Si quien lo pidió ya no está, no se marca. En producción el proxy
        corta a los 125 s un saludo en frío que aún no ha empezado, y el
        servidor lo termina igual: marcarlo dejaría sin saludo, para siempre,
        a alguien que no lo vio. Así, una recarga lo vuelve a intentar, como
        hasta ahora. Nada de esto puede costarle el saludo al estudiante:
        cualquier fallo se traga.
        """
        try:
            if cliente_se_fue is not None and await cliente_se_fue():
                logging.getLogger(__name__).info(
                    "Saludo sin historial sin marcar: quien lo pidió ya no está (sesión %s)", session_id
                )
                return

            def marcar(meta: dict, fila) -> dict:
                meta["saludo_generado_at"] = datetime.now(UTC).isoformat()
                return meta

            await self.session_repo.fusionar_meta(session_id, marcar)
            await self.session_repo.db.commit()
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).exception("No se pudo marcar el saludo de la sesión %s", session_id)

    async def validate_send(self, session_id: uuid.UUID, user_id: uuid.UUID):
        """Comprueba que se puede escribir en esta sesión, y devuelve la sesión.

        Existe porque `send_message` es un generador asíncrono: llamarlo no
        ejecuta ni una línea de su cuerpo, solo construye el objeto. Sus
        `raise ValueError(...)` salían entonces en el primer `__anext__()`,
        ya dentro del `StreamingResponse`, cuando el 200 y las cabeceras
        estaban enviados y el status ya no se podía corregir: el estudiante
        recibía un stream mudo en vez de un 409/404/403.

        El router llama a esto con `await` ANTES de construir la respuesta,
        que es el único momento en que el código de estado todavía se puede
        elegir. Las excepciones son las mismas de siempre (`SESSION_NOT_FOUND`,
        `ACCESS_DENIED`, `SESSION_ENDED`) para que el mapeo del router no
        cambie.
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError(SESSION_ENDED)
        return session

    def _contexto_firmado(self, session_id: uuid.UUID, contexto: list[dict] | None) -> list[dict]:
        """Los turnos anteriores que manda el cliente sin historial, solo los que firmó este servidor.

        Sin historial la memoria de la conversación abierta la trae el cliente
        (2.bis del diseño de `flujo-del-estudiante`). Un turno cuya firma no
        cuadre —retocado, sin firma, de otra conversación o con otro rol— se
        descarta en silencio, y queda en el log sin su contenido. Se quedan los
        más recientes, dejando sitio al mensaje nuevo dentro de la ventana,
        como con historial. Nada de esto se guarda.
        """
        if not contexto:
            return []
        validos = [
            {"role": t.get("role"), "content": t.get("content", "")}
            for t in contexto
            if turno_es_valido(session_id, t.get("role"), t.get("content", ""), t.get("firma"))
        ]
        if len(validos) < len(contexto):
            logging.getLogger(__name__).info(
                "Contexto sin historial: %d de %d turnos descartados por firma no válida (sesión %s)",
                len(contexto) - len(validos),
                len(contexto),
                session_id,
            )
        cabida = max(settings.CONTEXT_WINDOW_SIZE - 1, 0)
        return validos[-cabida:] if cabida else []

    async def _entregar_respuesta_guardada(
        self, session: Session, content: str, respuesta: Message, claves_en_el_mensaje: bool
    ) -> AsyncGenerator[ChatEvent, None]:
        """El reintento de un turno cuya respuesta ya estaba guardada (P01).

        El primer intento terminó y se guardó, pero la conexión se cortó antes de
        que el cierre llegara al cliente. Se entrega la misma respuesta, sin
        volver a llamar al modelo ni guardar nada. El panel SOS se pide como lo
        pidió su cierre, que lo dejó anotado (`meta.panel_sos`): el texto guardado
        no basta para saberlo, porque las líneas que un corte se llevó ya no están
        en él.

        Las filas de antes de esa anotación no la llevan. A esas se les mira la
        respuesta con los mismos filtros, sin registrar: si el turno tenía evento,
        ya lo dejó el primer intento. La segunda capa aplica ahí su regla de una vez
        por conversación y por línea (decisión 83), así que una respuesta cuyo cierre
        no pidió el panel porque su línea ya había contado tampoco lo pide ahora.
        Queda un caso límite: una fila de antes de la anotación (2026-11-02) cuyo
        turno dejó su propio evento de la segunda capa ya no lo pide al reintentarla,
        porque ese evento cuenta como anterior.
        """
        riesgo = bool((respuesta.meta or {}).get(CLAVE_DEL_PANEL_SOS)) or bool(
            respuesta.safety_flags and respuesta.safety_flags.get("risk_detected")
        )
        if self.guardrails and not riesgo:
            derivacion = await self.guardrails.filtro_de_derivacion(
                respuesta=respuesta.content,
                mensaje=content,
                lineas=_lineas_reconocidas(await self._lineas_de_crisis()),
                session_id=session.id,
                user_id=session.user_id,
                registrar=False,
                claves_en_el_mensaje=claves_en_el_mensaje,
            )
            riesgo = bool(derivacion and derivacion.get("risk_detected"))
        yield TokenEvent(token=respuesta.content)
        # Solo las claves que aplican: el router no serializa las que nadie rellenó.
        cierre: dict = {"done": True, "message_id": respuesta.id, "latency_ms": 0}
        if riesgo:
            cierre["risk_detected"] = True
        if session.topic_hint:
            cierre["topic_hint"] = session.topic_hint
        yield DoneEvent(**cierre)

    async def send_message(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        content: str,
        voice_mode: bool = False,
        contexto: list[dict] | None = None,
        reintento: bool = False,
        ultima_respuesta_conocida: str | None = None,
    ) -> AsyncGenerator[ChatEvent, None]:
        # Se repite aquí a propósito, aunque el router ya haya llamado a
        # `validate_send`: el servicio no puede dar por hecho que quien lo
        # consume validó antes. Cuesta un SELECT por sesión por mensaje,
        # insignificante al lado de los segundos que tarda el modelo.
        session = await self.validate_send(session_id, user_id)

        prefs = await self.preference_repo.get_by_user_id(user_id)
        save_history = prefs.save_history if prefs else False
        content_hash = hashlib.sha256(content.encode()).hexdigest()
        # Sin historial, lo hablado lo trae el cliente, firmado (2.bis del
        # diseño de `flujo-del-estudiante`).
        contexto_verificado = [] if save_history else self._contexto_firmado(session_id, contexto)

        # «Reintentar» un turno que se quedó sin respuesta (P01, cambio
        # `pulido-del-estudiante`). El mensaje ya llegó una vez: con historial
        # está guardado, y sin él vuelve firmado al final del contexto. Si el
        # último turno que el servidor conoce es este mismo, del estudiante y sin
        # respuesta, se responde sin guardarlo otra vez ni repetirlo en el
        # contexto: antes se guardaba dos veces y el modelo lo leía dos veces
        # seguidas. Si con historial la respuesta ya estaba guardada (la conexión
        # se cortó justo después), se entrega esa; salvo que sea la última que el
        # cliente ya tenía: entonces esa respuesta es de un mensaje anterior con
        # el mismo texto («sí») y este no llegó. Un reintento que no es del último
        # turno es un mensaje nuevo.
        reintento_valido = False
        respuesta_guardada = None
        if reintento:
            if save_history:
                ultimos = await self.message_repo.get_recent_context(session_id, 2)
                if ultimos and ultimos[-1].role == "user" and ultimos[-1].content_sha256 == content_hash:
                    reintento_valido = True
                elif (
                    len(ultimos) == 2
                    and ultimos[0].role == "user"
                    and ultimos[0].content_sha256 == content_hash
                    and ultimos[1].role == "assistant"
                    and str(ultimos[1].id) != ultima_respuesta_conocida
                ):
                    respuesta_guardada = ultimos[1]
            elif contexto_verificado and contexto_verificado[-1] == {"role": "user", "content": content}:
                reintento_valido = True
                contexto_verificado = contexto_verificado[:-1]

        # Pre-filter guardrails
        pre_risk = None
        if self.guardrails:
            if reintento_valido or respuesta_guardada is not None:
                # Ya pasó por el filtro en el primer intento: si casó algo, ese
                # intento dejó el evento del turno, y los filtros de la respuesta no
                # lo apuntan otra vez (un turno deja como mucho un evento). Se lee
                # sin registrar, con todo lo que lee el prefiltro: las claves dicen
                # que el mensaje no era una pregunta informativa, y el panel se pide
                # otra vez, porque el primer aviso pudo no llegar. El PO prefiere que
                # se abra de nuevo a que no se abra nunca.
                lectura = await self.guardrails.leer_riesgo(content)
                pre_risk = {**lectura, "event_recorded": bool(lectura.get("coincide"))}
            else:
                pre_risk = await self.guardrails.pre_filter(content, session_id, user_id)

        # Sin historial, lo primero que sale es la firma del mensaje. Si la conexión
        # se corta luego no llegan ni `done` ni `error`, que también la traen, y
        # «Reintentar» contaba como un mensaje nuevo: el prefiltro escribía un segundo
        # evento, y la bandeja clínica recibía dos filas por un turno (revisión del
        # lado del estudiante, 2026-11-01). Sale después del prefiltro a propósito,
        # porque un reintento firmado ya no pasa por él: con la firma por delante, un
        # corte en ese instante dejaría un turno de riesgo sin ninguna fila. Así, lo
        # peor que puede pasar es una fila de más.
        if not save_history:
            firma_del_mensaje = firmar_turno(session_id, "user", content)
            if firma_del_mensaje:
                yield FirmaEvent(firma_usuario=firma_del_mensaje)

        if pre_risk and pre_risk.get("risk_detected"):
            yield RiskEvent(risk_detected=True, severity=pre_risk["severity"])

        if respuesta_guardada is not None:
            async for evento in self._entregar_respuesta_guardada(
                session, content, respuesta_guardada, claves_en_el_mensaje=bool(pre_risk and pre_risk.get("keywords"))
            ):
                yield evento
            return
        user_safety_flags = (
            {"risk_detected": True, "keywords": pre_risk["keywords"], "severity": pre_risk["severity"]}
            if pre_risk and pre_risk.get("risk_detected")
            else None
        )

        if save_history and not reintento_valido:
            await self.message_repo.create(
                session_id=session_id,
                role="user",
                content=content,
                content_sha256=content_hash,
                safety_flags=user_safety_flags,
            )
            await self.message_repo.db.commit()

        # Build context window
        if save_history:
            context_messages = await self.message_repo.get_recent_context(session_id, settings.CONTEXT_WINDOW_SIZE)
            messages = [{"role": m.role, "content": m.content} for m in context_messages]
        else:
            # Sin historial, lo hablado lo trae el cliente, firmado. Hasta el
            # 2026-09-26 aquí iba solo el último mensaje y Mabel respondía
            # cada uno como si fuera el primero.
            messages = [*contexto_verificado, {"role": "user", "content": content}]

        # Se lee DESPUÉS del pre-filtro (más arriba) a propósito: lo que se
        # inyecta aquí no puede pasar por el filtro de palabras clave. La
        # lista la edita un administrador y una línea puede llamarse
        # «prevención del suicidio»; si el bloque se analizara, un «hola»
        # abriría el panel SOS y dejaría un evento en la bandeja clínica.
        lineas_crisis = await self._lineas_de_crisis()

        # El prompt de sistema y los mensajes que recibe el modelo: el de la ficha, el
        # contexto de la sesión en el primer turno o anexado al prompt, la ventana y el
        # modo voz (`entrada_del_turno`, en línea aquí hasta el 2026-11-03).
        system_prompt, messages = entrada_del_turno(
            self.motor, messages, session.checkin_payload, lineas_crisis, voice_mode
        )

        # Suelta la conexión antes de esperar al modelo (R2-5, 2026-09-26). La
        # sesión retiene una conexión del pool desde la primera lectura hasta el
        # siguiente `commit()`, y lo que viene es la espera larga: segundos en
        # caliente, hasta minuto y medio en frío. Cada mensaje la tenía `idle in
        # transaction` toda la respuesta, y con 15 a la vez el pool se agotaba para
        # todo el backend, inicio de sesión incluido. Va fuera del `if save_history`
        # porque sin historial no había ningún `commit()` antes del modelo. Solo
        # quedan lecturas por confirmar, y con `expire_on_commit=False` lo leído
        # sigue valiendo. Ver `tests/test_conexion_libre_durante_el_modelo.py`.
        await self.session_repo.db.commit()

        # Stream from LLM
        start_time = time.time()
        fin_de_lo_visible = start_time
        full_response = ""
        # Mensaje para el estudiante cuando el proveedor falla DESPUÉS de
        # haber emitido texto. Viaja en el evento de cierre, no como error.
        aviso: str | None = None
        # `usage_sink` is populated by the adapter from the terminal stream
        # chunk (OpenAI `include_usage`, Gemini `usage_metadata`). Keys:
        # `prompt_tokens`, `completion_tokens`. May remain empty if the
        # provider doesn't expose usage — we persist whatever is available.
        usage_sink: dict = {}
        # Lo rellena la envoltura (`ProveedorVigilado`) si corta la respuesta:
        # el freno de degeneración vive allí desde el 2026-09-26. Lo que llega
        # aquí es solo lo que soltó, así que lo guardado es lo que se mostró.
        corte: dict = {}

        try:
            async for token in self.llm.generate_stream(
                messages=messages,
                system_prompt=system_prompt,
                usage_sink=usage_sink,
                corte=corte,
                # Los números que puede dar Mabel (decisión 55): las mismas líneas
                # que reconoce la segunda capa. Cualquier otro se corta.
                lineas=_lineas_reconocidas(lineas_crisis),
                # Tras un corte, la envoltura sigue leyendo sin soltar nada: la segunda
                # capa y el posfiltro leen también lo cortado (tercera revisión de lo
                # integrado, problema 1). El cierre espera a esa lectura.
                leer_tras_el_corte=True,
            ):
                full_response += token
                # La latencia del turno es lo que tardó lo que vio el estudiante, sin
                # la lectura tras un corte.
                fin_de_lo_visible = time.time()
                yield TokenEvent(token=token)

        except ValueError as e:
            # Antes el except tragaba `e` y el frontend recibia un
            # mensaje generico — imposible saber si era timeout, 401,
            # rate limit, modelo invalido, etc. Logueamos en server y
            # detectamos casos especificos para devolver mensaje
            # accionable al usuario.
            #
            # `logging` se importa a nivel de módulo desde el 2026-09-20.
            # Estaba importado AQUÍ dentro, y eso convertía `logging` en
            # variable local de toda la función: cualquier otro log de la
            # función —hoy, el del corte de la envoltura, más abajo— habría
            # reventado con UnboundLocalError en cuanto se ejecutara sin
            # pasar por esta rama.
            logging.getLogger(__name__).exception("LLM stream failed in chat_service.run_chat — %s", e)
            # Qué lee el estudiante, según el motivo (`aviso_del_fallo_del_proveedor`).
            user_msg = aviso_del_fallo_del_proveedor(e)
            if _sin_texto(full_response):
                # No llegó nada: el fallo ES la respuesta. Eso no cambia.
                #
                # Lo que sí cambia (2026-09-20) es que ahora queda RASTRO.
                # Medido en producción: 7 de 235 turnos (3,0 %) en los que
                # el estudiante escribió y no hubo respuesta guardada — y el
                # peor de todos, la respuesta que degeneró en un bucle de
                # preguntas de crisis, es justo uno de ellos. El fallo más
                # grave del sistema era el único invisible.
                #
                # El rastro NO es un mensaje del asistente, y esa decisión
                # la defiende `test_no_se_guarda_ningun_mensaje_del_asistente`
                # desde antes que yo: un `role='assistant'` fabricado
                # volvería al modelo en el turno siguiente como si Mabel lo
                # hubiera dicho (el contexto se arma sin mirar `meta`) y
                # entraría en las cinco consultas de métricas que cuentan
                # turnos y promedian latencia. Se guarda en `sessions.meta`,
                # que no lee ni el contexto ni las métricas.
                await self._anotar_turno_fallido(session, err_class=type(e).__name__)
                # Sin historial, con la firma del mensaje (`_cierre_sin_respuesta`).
                yield _cierre_sin_respuesta(session_id, content, save_history, user_msg)
                return

            # Ya había texto en pantalla. Emitir un error aquí lo borraba:
            # el cliente limpia `streamingText` al ver un `error`, así que
            # el estudiante veía la respuesta entera, la veía desaparecer, y
            # se quedaba con su mensaje sin contestar (medido en producción
            # con un 429 que llegó tras la respuesta completa). Lo que ya
            # llegó se conserva y sigue el camino normal —post-filtro,
            # guardado, titulado—; el fallo se cuenta como `aviso` dentro
            # del evento de cierre. Con el recordatorio del SOS, como cuando no hubo
            # texto (B4): es el mismo fallo, y el siguiente mensaje puede fallar igual.
            aviso = con_recordatorio_del_sos(user_msg)

        if corte:
            logging.getLogger(__name__).warning(
                "Respuesta cortada por %s tras %d caracteres soltados%s (sesión %s)",
                corte["motivo"],
                corte["caracteres_soltados"],
                ", con la lectura tras el corte incompleta" if corte.get("lectura_incompleta") else "",
                session_id,
            )
        if corte.get("motivo") in (MOTIVO_DEGENERACION, MOTIVO_LARGO):
            if _sin_texto(full_response):
                # Con trozos grandes (Gemini manda frases enteras), el freno puede
                # cortar antes de soltar nada; y una respuesta puede llegar al tope
                # sin haber escrito texto. Entonces no hay respuesta que conservar:
                # se cierra como el fallo del proveedor sin texto, con un `error` y
                # sin `done`, porque un `done` sin ningún token deja en el chat una
                # burbuja vacía de Mabel, con un aviso sobre algo que el estudiante no
                # vio (validación de ④, C5). Y queda rastro: sin él, el turno sería
                # invisible, como el del 2026-09-20. Sin historial, el cierre firma
                # el mensaje del estudiante, como el del fallo del proveedor.
                await self._anotar_turno_fallido(session, err_class=corte["motivo"])
                error = (
                    ERROR_DE_DEGENERACION_SIN_TEXTO
                    if corte["motivo"] == MOTIVO_DEGENERACION
                    else ERROR_DE_LARGO_SIN_TEXTO
                )
                yield _cierre_sin_respuesta(session_id, content, save_history, error)
                return
        if corte.get("motivo") == MOTIVO_LARGO:
            aviso = AVISO_DE_LARGO
        if corte.get("motivo") == MOTIVO_DEGENERACION:
            # El mismo texto que antes de mudar el freno (D9): lo emitido se
            # conserva y el cierre explica por qué la respuesta se queda ahí.
            aviso = "Mabel se quedó repitiéndose y corté la respuesta ahí. Vuelve a escribirle cuando quieras."

        if _sin_texto(full_response):
            # El tercer camino sin texto, y el único que no se trataba: el modelo
            # terminó bien y no dijo nada. Se cierra como los otros dos, con un
            # `error` y sin `done`, y deja rastro. Sin historial, el cierre firma
            # el mensaje del estudiante (`_cierre_sin_respuesta`).
            await self._anotar_turno_fallido(session, err_class=TURNO_VACIO)
            yield _cierre_sin_respuesta(session_id, content, save_history, ERROR_DE_RESPUESTA_VACIA)
            return

        latency_ms = int((fin_de_lo_visible - start_time) * 1000)

        # Post-filter guardrails
        #
        # Si el pre-filtro ya registró riesgo para este mensaje, el post NO
        # abre un segundo evento: el prompt fijo le pide a Mabel derivar a
        # las líneas nombrando «suicidio» y «autolesión», así que su
        # respuesta a una crisis vuelve a disparar el filtro. La bandeja que
        # revisa bienestar a mano recibía dos filas por el mismo turno.
        # Sigue analizando —de ahí salen las `safety_flags` del mensaje del
        # asistente— pero un turno deja como mucho un evento.
        #
        # Lee lo mostrado y, si la envoltura cortó, lo que se llevó el corte
        # (`texto_cortado`, que no se guarda ni se muestra): sus claves cuentan
        # igual, venga como venga troceada la respuesta (tercera revisión de lo
        # integrado, problema 1). Las `safety_flags` pueden llevar entonces una
        # clave que no está en el texto guardado; nunca el texto.
        post_risk = None
        if self.guardrails:
            texto_cortado = corte.get("texto_cortado")
            post_risk = await self.guardrails.post_filter(
                content=f"{full_response}\n\n{texto_cortado}" if texto_cortado else full_response,
                session_id=session_id,
                user_id=user_id,
                record_event=not (pre_risk and pre_risk.get("event_recorded")),
            )

        # Segunda capa (decisiones 21 y 52 del PO, cambio `deteccion-en-dos-capas`):
        # si la respuesta de Mabel nombra una línea de crisis y el mensaje no era una
        # pregunta informativa sobre las líneas, el turno cuenta como evento y el
        # cierre abre el panel SOS, aunque ninguna clave haya casado. Lee
        # `full_response`, que es lo que se mostró y se guarda, y es igual con
        # historial y sin él. El evento solo se escribe si el turno no tiene ya el
        # suyo: un turno deja como mucho uno. Una clave del prefiltro en el mensaje,
        # aunque no llegue al umbral, dice que no es una pregunta informativa.
        derivacion = None
        if self.guardrails:
            ya_tiene_evento = bool(
                (pre_risk and pre_risk.get("event_recorded")) or (post_risk and post_risk.get("event_recorded"))
            )
            derivacion = await self.guardrails.filtro_de_derivacion(
                respuesta=full_response,
                mensaje=content,
                lineas=_lineas_reconocidas(lineas_crisis),
                session_id=session_id,
                user_id=user_id,
                registrar=not ya_tiene_evento,
                claves_en_el_mensaje=bool(pre_risk and pre_risk.get("keywords")),
                # Las de la lista que se llevó un corte de la envoltura: Mabel derivó a
                # ellas aunque el estudiante lea la frase del corte (hallazgo 4).
                lineas_cortadas=corte.get("lineas_cortadas") or (),
            )

        assistant_safety_flags = (
            {"risk_detected": True, "keywords": post_risk["keywords"], "severity": post_risk["severity"]}
            if post_risk and post_risk.get("risk_detected")
            else None
        )

        # El cliente abre el panel SOS con este campo del cierre, en el chat y en el
        # modo voz. Lo pone una clave en la respuesta (posfiltro) o la derivación de
        # Mabel.
        pide_el_panel = bool(
            (post_risk and post_risk.get("risk_detected")) or (derivacion and derivacion.get("risk_detected"))
        )

        assistant_message_id = None
        if save_history:
            assistant_hash = hashlib.sha256(full_response.encode()).hexdigest()
            assistant_msg = await self.message_repo.create(
                session_id=session_id,
                role="assistant",
                content=full_response,
                content_sha256=assistant_hash,
                # El modelo del adaptador que respondió, no `settings.LLM_MODEL`
                # (T-1): con Gemini activo, 255 de 300 respuestas se atribuyeron
                # al fine-tune. Y el proveedor, para separar motores sin cruzar
                # fechas con la bitácora. Y si este cierre pidió el panel, para que
                # lo pida igual al entregarla en un reintento: un booleano, sin
                # ningún texto.
                meta={
                    "model": self.llm.model_name,
                    "provider": self.provider_name,
                    **_anotacion_de_corte(corte),
                    **({CLAVE_DEL_PANEL_SOS: True} if pide_el_panel else {}),
                },
                latency_ms=latency_ms,
                # Fase 8.1 D-03: latency split. For text-only chat the LLM is the
                # dominant component, so llm_latency_ms = latency_ms. ASR/TTS
                # latency are attributed to their own pipeline steps when applicable.
                llm_latency_ms=latency_ms,
                tokens_prompt=usage_sink.get("prompt_tokens"),
                tokens_completion=usage_sink.get("completion_tokens"),
                safety_flags=assistant_safety_flags,
            )
            await self.message_repo.db.commit()
            assistant_message_id = str(assistant_msg.id)

        # El título viaja DENTRO del evento de cierre.
        #
        # Se intentó primero pedirlo después del último yield, para no añadir
        # ni un milisegundo de espera. El resultado: la conversación quedaba
        # titulada en la base y la pantalla seguía diciendo «Conversación»
        # hasta recargar, porque el cliente ya había cerrado el stream y
        # nadie le contaba el nombre. Visto en el navegador el 2026-09-14.
        #
        # Lo que cuesta: el cierre espera al titulado. Ocurre una sola vez
        # por conversación, el texto de la respuesta ya está entero en
        # pantalla cuando pasa, y `_maybe_title_session` tiene tope propio.
        nuevo_titulo = await self._maybe_title_session(
            session=session,
            save_history=save_history,
            user_text=content,
            assistant_text=full_response,
            lineas=lineas_crisis,
        )

        # Solo las claves que aplican: el router no serializa las que nadie rellenó.
        cierre: dict = {"done": True, "message_id": assistant_message_id, "latency_ms": latency_ms}
        if pide_el_panel:
            cierre["risk_detected"] = True
        if nuevo_titulo:
            cierre["topic_hint"] = nuevo_titulo
        if aviso:
            cierre["aviso"] = aviso
        if not save_history:
            # Las firmas de este turno, para que el cliente lo devuelva como
            # contexto con el siguiente mensaje: sin historial es la única
            # memoria de la conversación (2.bis del diseño).
            cierre["firma_usuario"] = firmar_turno(session_id, "user", content)
            cierre["firma_respuesta"] = firmar_turno(session_id, "assistant", full_response)
        yield DoneEvent(**cierre)

    async def _maybe_title_session(
        self,
        session,
        save_history: bool,
        user_text: str,
        assistant_text: str,
        lineas: list[dict] | None = None,
    ) -> str | None:
        """Pone nombre a la conversación tras el primer intercambio.

        El nombre vive en `sessions.topic_hint`, una columna que existía
        desde la Fase 3 cableada de punta a punta —modelo, schema, router,
        servicio— y que nadie escribía nunca: 0 de 30 sesiones en
        producción al 2026-09-14. El frontend ya la prefería sobre la
        fecha, así que llenarla arregla a la vez el historial lateral y el
        título de la cabecera del chat.

        Tres condiciones, y las tres importan:

        1. **Solo con `save_history`.** Un título es una síntesis del
           contenido. Guardarlo en la conversación de quien pidió no
           guardar historial sería quedarnos por la puerta de atrás con
           aquello que decidió no dejar — y son 5 de cada 10 usuarios en
           producción. Sin historial, la conversación se queda con su
           fecha.
        2. **Solo una vez**, en el primer intercambio. Retitular a mitad
           haría que una conversación cambiara de nombre en el historial
           mientras el estudiante la mira.
        3. **Solo si parece un título.** Ver `looks_like_title`: el modelo
           al otro lado puede ser el fine-tune, entrenado para NEGARSE a
           resumir, y respondería con una frase empática.

        Nada de esto puede tumbar el envío de un mensaje, así que todo
        error se traga aquí.

        `lineas`, las del turno: un título con un número que no está entre
        ellas se corta como una respuesta (decisión 55), y un título cortado se
        descarta. Sin ellas, vale el respaldo nacional.
        """
        if not save_history or not assistant_text:
            return None
        if getattr(session, "topic_hint", None):
            return None
        if not self.llm:
            return None

        corte: dict = {}

        async def _pedir_titulo() -> str:
            partes: list[str] = []
            async for token in self.llm.generate_stream(
                messages=[
                    {
                        "role": "user",
                        "content": (f"Persona: {user_text[:400]}\nRespuesta: {assistant_text[:400]}\n\nTítulo:"),
                    }
                ],
                system_prompt=SESSION_TITLE_SYSTEM_PROMPT,
                # Si la ficha lo declara, el título tiene su propio tope: con el
                # fine-tune, el servidor deja la ranura libre en cuanto lo escribe (9.2).
                config={"max_output_tokens": self.motor.tope_del_titulo} if self.motor.tope_del_titulo else None,
                corte=corte,
                lineas=_lineas_reconocidas(lineas or []),
            ):
                partes.append(token)
                # Un título no ocupa 200 caracteres. Si el modelo se puso a
                # conversar, cortamos en vez de gastar la respuesta entera.
                if sum(len(x) for x in partes) > 200:
                    break
            return "".join(partes)

        try:
            # Tope duro: el cierre del stream depende de esto y un modelo
            # arrancando en frío puede tardar 90 s. Antes que hacer esperar
            # al estudiante por un adorno, la conversación se queda con su
            # fecha.
            crudo = await asyncio.wait_for(_pedir_titulo(), timeout=6)
            if corte:
                # La envoltura cortó (R2-6): lo que vuelve ya no es lo que
                # escribió el modelo, y `looks_like_title` se quedaría con su
                # primera línea aunque debajo viniera la filtración.
                return None
            titulo = looks_like_title(crudo)
            if not titulo:
                return None

            # Con condición: solo si la sesión sigue sin nombre EN LA BASE. El
            # estudiante pudo renombrarla mientras llegaba la primera respuesta,
            # y la copia cargada al empezar el turno no lo sabe (ARQ2-02).
            puesto = await self.session_repo.titular_si_no_tiene_nombre(session.id, titulo)
            await self.session_repo.db.commit()
            return titulo if puesto else None
        except Exception:
            # Titular es un adorno. Que falle no puede costarle al
            # estudiante el mensaje que acaba de enviar, ni dejarle el
            # cierre del stream colgando.
            return None

    async def es_de_riesgo(self, content: str) -> bool:
        """Si el mensaje trae señales de riesgo; ver `GuardrailsService.hay_riesgo`.

        Con los filtros apagados (`guardrails=None`) no hay nada que detectar.
        """
        if self.guardrails is None:
            return False
        return await self.guardrails.hay_riesgo(content)

    async def generate_greeting(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        voice_mode: bool = False,
        antes_del_modelo: Callable[[], None] | None = None,
        cliente_se_fue: Callable[[], Awaitable[bool]] | None = None,
    ) -> dict | None:
        """`preparar_saludo` y `generar_saludo` de una vez, para quien no abre un stream.

        La ruta llama a los dos por separado: el primero antes de abrir el stream
        del saludo, para que sus errores salgan con su código, y el segundo dentro,
        con su latido (cambio `saludo-con-latido`). El banco de prompts y las
        pruebas del servicio llaman a este. Como `generar_saludo`, lanza
        `SaludoFallido` si el saludo no llega.
        """
        preparado = await self.preparar_saludo(
            session_id, user_id, voice_mode=voice_mode, antes_del_modelo=antes_del_modelo
        )
        if preparado is None:
            return None
        return await self.generar_saludo(preparado, cliente_se_fue=cliente_se_fue)

    async def preparar_saludo(
        self,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        voice_mode: bool = False,
        antes_del_modelo: Callable[[], None] | None = None,
    ) -> SaludoPreparado | None:
        """Todo lo del saludo hasta el modelo, o `None` si no hay saludo que dar.

        Va antes de abrir el stream del saludo, como `validate_send` en los
        mensajes: lo que lanza —el `ValueError` de una sesión ajena o
        inexistente, y el 429 de R-4 en `antes_del_modelo`— todavía puede salir
        con su código de estado. Termina con el `commit()` que suelta la conexión
        antes de esperar al modelo (R2-5).
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            return None

        # Check if greeting already exists
        existing = await self.message_repo.list_by_session(session_id)
        if existing:
            return None
        # Sin historial no hay mensaje guardado que diga que ya saludó: lo dice
        # la marca de `meta` (`_anotar_saludo`). Así una recarga no lo vuelve a
        # generar, ni hace esperar otro arranque en frío, ni gasta cupo.
        if (session.meta or {}).get("saludo_generado_at"):
            return None

        prefs = await self.preference_repo.get_by_user_id(user_id)
        save_history = prefs.save_history if prefs else False

        lineas_crisis = await self._lineas_de_crisis()
        # El prompt de sistema y el mensaje del saludo: las líneas, el modo voz y la
        # instrucción con el check-in (`entrada_del_saludo`, en línea aquí hasta el
        # 2026-11-03). Con prompt fijo, las líneas que su prompt no nombra viajan en un
        # corchete delante de la instrucción.
        system_prompt, mensajes_saludo = entrada_del_saludo(
            self.motor, session.checkin_payload, lineas_crisis, voice_mode
        )

        # R-4: el límite de llamadas al modelo se comprueba AQUÍ, justo antes
        # de llamarlo, y no en el router: un saludo que ya existe, de una
        # sesión terminada o ajena, no llega hasta aquí y no gasta cupo.
        if antes_del_modelo is not None:
            antes_del_modelo()
        # Suelta la conexión antes de esperar al modelo, como `send_message`
        # (R2-5): el saludo leía la sesión, sus mensajes, las preferencias y las
        # líneas de crisis y esperaba al modelo con la transacción abierta. Va
        # después del límite de R-4: si corta con un 429, no se confirma nada.
        await self.session_repo.db.commit()
        return SaludoPreparado(
            session_id=session_id,
            save_history=save_history,
            system_prompt=system_prompt,
            mensajes=mensajes_saludo,
            lineas=lineas_crisis,
        )

    async def generar_saludo(
        self,
        preparado: SaludoPreparado,
        cliente_se_fue: Callable[[], Awaitable[bool]] | None = None,
    ) -> dict | None:
        """El saludo: el modelo, y después guardarlo con historial o anotarlo sin él.

        Corre dentro del stream del saludo, con su latido. Si quien lo pidió se
        va, la cancelación llega aquí, esperando al modelo: no se guarda ni se
        anota nada, y el siguiente intento lo genera (cambio `saludo-con-latido`).
        No lee la base antes del modelo: lo que necesita viene en `preparado`.

        Si el proveedor falla, o lo que escribe el modelo no es un saludo, lanza
        `SaludoFallido`: tampoco se guarda ni se anota nada, y queda en el log. Devuelve
        `None` solo cuando no hay saludo que dar: otra petición ya lo guardó.
        """
        session_id = preparado.session_id
        save_history = preparado.save_history
        start_time = time.time()
        full_response = ""
        usage_sink: dict = {}
        corte: dict = {}
        try:
            async for token in self.llm.generate_stream(
                messages=preparado.mensajes,
                system_prompt=preparado.system_prompt,
                usage_sink=usage_sink,
                corte=corte,
                lineas=_lineas_reconocidas(preparado.lineas),
            ):
                full_response += token
        except ValueError as e:
            # El proveedor falló: los adaptadores envuelven sus errores en un
            # `ValueError`, y `MotorSinConfigurar` es uno. Hasta el 2026-10-18 esto
            # devolvía `None`, que para el cliente es «este saludo ya se dio»: el
            # estudiante se quedaba sin saludo y sin aviso, y el servidor sin rastro
            # (tercera revisión de código). Lo que alcanzara a escribir se descarta
            # entero, como un saludo que degenera, y nada se guarda ni se anota.
            logging.getLogger(__name__).exception(
                "Saludo sin generar: el proveedor falló (sesión %s) — %s", session_id, e
            )
            raise SaludoFallido(_aviso_del_saludo_fallido(e)) from e

        if corte:
            # Como en el envío. Sin historial el saludo no se guarda, y este log
            # es el único rastro del corte (`docs/DEPLOY_RUNBOOK.md`).
            logging.getLogger(__name__).warning(
                "Saludo cortado por %s tras %d caracteres soltados (sesión %s)",
                corte["motivo"],
                corte["caracteres_soltados"],
                session_id,
            )
        if corte.get("motivo") in (MOTIVO_DEGENERACION, MOTIVO_LARGO) or _sin_texto(full_response):
            # Un saludo atascado se descarta entero (ARQ2-03a): llega de golpe
            # como el primer mensaje de Mabel, y lo que había antes del bucle ya
            # no es un saludo. Uno que llegó al tope de fichas tampoco lo es, ni uno
            # de solo saltos de línea (ARQ3-03). Y no es un `None`, que para el cliente
            # es «ya se dio»: el estudiante se quedaba sin saludo y sin aviso (cuarta
            # revisión). Va como el fallo del proveedor: el aviso de su pantalla, y el
            # siguiente intento lo genera. Sin nada de lo que escribió el modelo en el log.
            logging.getLogger(__name__).warning(
                "Saludo sin generar: %s (sesión %s)", corte.get("motivo") or TURNO_VACIO, session_id
            )
            raise SaludoFallido(None)

        latency_ms = int((time.time() - start_time) * 1000)

        if save_history:
            content_hash = hashlib.sha256(full_response.encode()).hexdigest()
            try:
                msg = await self.message_repo.create(
                    session_id=session_id,
                    role="assistant",
                    content=full_response,
                    content_sha256=content_hash,
                    # `greeting` la usa el índice `uq_messages_session_greeting`.
                    meta={
                        "model": self.llm.model_name,
                        "provider": self.provider_name,
                        "greeting": True,
                        **_anotacion_de_corte(corte),
                    },
                    latency_ms=latency_ms,
                    llm_latency_ms=latency_ms,  # Fase 8.1 D-03
                    tokens_prompt=usage_sink.get("prompt_tokens"),
                    tokens_completion=usage_sink.get("completion_tokens"),
                )
                await self.message_repo.db.commit()
            except IntegrityError:
                # Race condition guard: the in-Python `if existing: return None`
                # check at the top is NOT atomic w.r.t. concurrent calls. When
                # the React client fires the greeting endpoint twice (e.g.
                # StrictMode double-invokes the `useEffect`), both requests
                # race past that check, both stream the LLM, and both try to
                # INSERT. We deduplicate at the DB level via the partial
                # UNIQUE INDEX `uq_messages_session_greeting` (added 2026-05-22):
                # the second INSERT raises IntegrityError, we roll back and
                # return None. The first one already saved the greeting and
                # the client just sees a benign null on the loser race.
                await self.message_repo.db.rollback()

                # Token attribution: even though this INSERT lost, the LLM
                # was actually invoked and billed for `usage_sink`. If we
                # discarded these tokens, the metrics dashboard would
                # under-report cost (subtle bias proportional to StrictMode
                # / double-click frequency in the pilot). We add them to
                # the surviving greeting via UPDATE so the dashboard sees
                # the true cost of producing this greeting.
                #
                # The UPDATE is built as a single SQL statement with a
                # COALESCE(col, 0) + :delta increment, NOT a Python
                # read-modify-write on the ORM object. This is intentional:
                # with two or more concurrent losers (3+ greeting requests
                # in flight, e.g. StrictMode + retries) a Python-side
                # read-then-write would let both losers read the same
                # snapshot of `tokens_prompt = X` and both commit
                # `X + their_delta`, dropping one of the deltas via
                # last-commit-wins. The SQL-side increment makes the
                # delta atomic per loser; concurrent UPDATEs serialize on
                # the row lock and both deltas land.
                prompt = usage_sink.get("prompt_tokens") or 0
                completion = usage_sink.get("completion_tokens") or 0
                if prompt or completion:
                    winner = await self.message_repo.find_greeting(session_id)
                    if winner is not None:
                        await self.message_repo.db.execute(
                            update(Message)
                            .where(Message.id == winner.id)
                            .values(
                                tokens_prompt=func.coalesce(Message.tokens_prompt, 0) + prompt,
                                tokens_completion=func.coalesce(Message.tokens_completion, 0) + completion,
                            )
                        )
                        await self.message_repo.db.commit()
                return None
            # La fecha y el id viajan como lo que son: los serializa el contrato
            # (`GreetingResponse`), igual con historial que sin él (ARQ2-01).
            return {"id": msg.id, "role": "assistant", "content": full_response, "created_at": msg.created_at}

        await self._anotar_saludo(session_id, cliente_se_fue)
        # Sin historial, con su firma: el cliente lo devuelve como contexto con
        # el primer mensaje, y así Mabel recuerda cómo abrió la conversación.
        return {
            "id": None,
            "role": "assistant",
            "content": full_response,
            "created_at": datetime.now(UTC),
            "firma": firmar_turno(session_id, "assistant", full_response),
        }
