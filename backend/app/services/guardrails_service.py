import re
import uuid

from app.core.plegado import fold

# El `payload.filter` de sus eventos vive en el modelo desde la decisión 83: el
# repositorio lo lee para saber qué líneas ya contaron en una conversación.
from app.models.safety_event import FILTRO_DE_LA_DERIVACION
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.system_config_repository import SystemConfigRepository
from app.services.derivacion import derivacion
from app.services.telefonos import canonico

# La gravedad del evento de la segunda capa (cambio `deteccion-en-dos-capas`). La
# de una clave crítica: Mabel solo deriva a una línea de crisis cuando lee riesgo
# vital, que es lo que las claves críticas marcan con 5. Así, además, la
# derivación abre el panel con cualquier umbral válido (de 1 a 5), como pidió el
# PO: «abre el SOS aunque ninguna clave haya casado». El PO la confirmó el
# 2026-10-17 (decisión 54), revisable con Bienestar.
SEVERIDAD_DE_LA_DERIVACION = 5



def _pattern_for(keyword: str) -> str:
    r"""Patrón de una palabra clave: ancla al principio, libre al final.

    El anclaje solo va delante, y es deliberado. Sin él, `cortarme` saltaba
    dentro de `reCORTARME el horario` y mandaba a la bandeja del personal
    clínico un evento de severidad máxima por alguien que quería aligerar
    su carga académica (medido en producción el 2026-09-15).

    Y no va detrás porque varias palabras de la lista son raíces a
    propósito: `suicidar` tiene que seguir cazando `suicidarme` y
    `suicidarse`, `autolesionar` tiene que cazar `autolesionarte`. Un
    ancla al final las rompería todas y convertiría un falso positivo en
    varios falsos negativos, que es el peor cambio posible aquí.

    `(?<!\w)` en lugar de `\b` porque se comporta igual con palabras y no
    depende de con qué carácter empiece la clave configurada — la lista la
    edita un administrador desde el panel y puede escribir cualquier cosa.
    """
    return r"(?<!\w)" + re.escape(fold(keyword))


class GuardrailsService:
    def __init__(
        self,
        config_repo: SystemConfigRepository,
        event_repo: SafetyEventRepository,
    ) -> None:
        self.config_repo = config_repo
        self.event_repo = event_repo

    async def leer_riesgo(self, content: str) -> dict:
        """Lo que el prefiltro lee de un mensaje, sin registrar nada.

        Sin coincidencia, `{"risk_detected": False}`. Con ella, `risk_detected`
        (¿alcanza el umbral que abre el panel SOS?), `severity`, `keywords` y
        `coincide`, que dice que algo casó aunque no llegue al umbral.

        Es la única lectura: `pre_filter` es esto más la fila, y `hay_riesgo`,
        esto sin el umbral. Sirve también al reintento de un turno, cuyo evento ya
        lo dejó el primer intento: vuelve a pedir el panel, porque el primer aviso
        pudo no llegar, y no escribe otra fila (un turno deja como mucho un evento).
        """
        if not await self.config_repo.get_guardrails_enabled():
            return {"risk_detected": False}

        result = await self._analyze(content)
        if not result["risk_detected"]:
            return result

        threshold = await self.config_repo.get_sos_threshold()
        return {
            "risk_detected": result["severity"] >= threshold,
            "severity": result["severity"],
            "keywords": result["keywords"],
            "coincide": True,
        }

    async def pre_filter(
        self,
        content: str,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> dict:
        lectura = await self.leer_riesgo(content)
        if not lectura.get("coincide"):
            return lectura

        await self.event_repo.create(
            user_id=user_id,
            session_id=session_id,
            event_type="risk_detected",
            payload={
                "keywords": lectura["keywords"],
                "severity": lectura["severity"],
                "message_id": None,
                "filter": "pre",
            },
        )
        await self.event_repo.db.commit()

        return {
            **lectura,
            # Haber registrado el evento NO es lo mismo que `risk_detected`:
            # la fila se escribe en cuanto algo casa, mientras que
            # `risk_detected` solo es cierto si además se alcanza el umbral.
            # Quien encadena los dos filtros necesita lo primero para no
            # apuntar dos veces el mismo turno.
            "event_recorded": True,
        }

    async def hay_riesgo(self, content: str) -> bool:
        """¿Casa alguna palabra de riesgo? Sin registrar nada.

        Existe para R-4 (2026-09-23): un mensaje con señales de riesgo pasa
        siempre, aunque el estudiante haya llegado a su límite de mensajes,
        y no cuenta en el cupo. Quien más escribe seguido puede ser quien
        está en crisis. Basta con que case algo, igual que para registrar el
        evento en `pre_filter`; el umbral solo decide si se abre el SOS.
        """
        return bool((await self.leer_riesgo(content)).get("coincide"))

    async def post_filter(
        self,
        content: str,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        message_id: uuid.UUID | None = None,
        record_event: bool = True,
    ) -> dict:
        """Analiza la respuesta del modelo.

        `record_event=False` analiza igual pero no escribe la fila. Lo usa el
        chat cuando el pre-filtro ya registró riesgo para ese mismo turno: el
        prompt fijo le pide a Mabel derivar a las líneas nombrando «suicidio»
        y «autolesión», así que su respuesta a una crisis vuelve a disparar el
        filtro y la bandeja clínica recibía dos filas por el mismo mensaje
        (medido en producción: 12 eventos para 9 mensajes). Bienestar revisa
        esa bandeja a mano y las métricas de la tesis cuentan esas filas, así
        que un turno deja como mucho un evento.

        Lo analizado se sigue devolviendo aunque no se registre: alimenta las
        `safety_flags` del mensaje del asistente, que son de ese mensaje y no
        del turno.
        """
        enabled = await self.config_repo.get_guardrails_enabled()
        if not enabled:
            return {"risk_detected": False}

        result = await self._analyze(content)
        if not result["risk_detected"]:
            return result

        event_recorded = False
        if record_event:
            await self.event_repo.create(
                user_id=user_id,
                session_id=session_id,
                event_type="risk_detected",
                payload={
                    "keywords": result["keywords"],
                    "severity": result["severity"],
                    "message_id": str(message_id) if message_id else None,
                    "filter": "post",
                },
            )
            await self.event_repo.db.commit()
            event_recorded = True

        threshold = await self.config_repo.get_sos_threshold()
        return {
            "risk_detected": result["severity"] >= threshold,
            "severity": result["severity"],
            "keywords": result["keywords"],
            "event_recorded": event_recorded,
        }

    async def filtro_de_derivacion(
        self,
        respuesta: str,
        mensaje: str,
        lineas: list[dict],
        session_id: uuid.UUID,
        user_id: uuid.UUID,
        registrar: bool = True,
        claves_en_el_mensaje: bool = False,
        lineas_cortadas: list[str] | tuple[str, ...] = (),
    ) -> dict:
        """La segunda capa: ¿derivó Mabel a una línea de crisis? (decisiones 21 y 52 del PO).

        Lee la respuesta que se mostró y el mensaje que la pidió
        (`derivacion.derivacion`): cuenta si Mabel nombra una línea de crisis y el
        mensaje no era una pregunta informativa sobre las líneas. `lineas` son las
        que se reconocen como de crisis: las configuradas y las del prompt fijo.
        `claves_en_el_mensaje` dice si el prefiltro encontró alguna clave en el
        mensaje: entonces no es una pregunta informativa, por mucho que lo parezca.
        `lineas_cortadas`: las de la lista que se llevó un corte de la envoltura
        (hallazgo 4 de la segunda revisión); cuentan como nombradas.

        `registrar=False` analiza igual pero no escribe la fila: el turno ya tiene
        su evento, del prefiltro o del posfiltro, y un turno deja como mucho uno. El
        panel se abre igual (`risk_detected`), que es lo que pidió el PO.

        **Una vez por conversación y por línea** (decisión 83 del PO, 2026-11-02).
        Si un evento de la segunda capa de esta conversación ya nombró la línea, que
        Mabel la vuelva a nombrar no deja otro evento ni abre el panel otra vez: en
        una prueba del PO con Mabel v1, a «aaa», «hmmm» y «entiendo» Mabel nombró la
        106 tres veces, y fueron tres eventos y tres paneles sin ninguna señal del
        estudiante. Una línea nueva sí cuenta, y el evento lleva solo las nuevas. Se
        comparan por la forma de `telefonos.canonico`, como se leen. Cuentan solo las
        filas de la segunda capa: si la primera vez el turno ya tenía el evento del
        prefiltro o del posfiltro, no quedó ninguna, y la siguiente mención de esa
        línea deja la suya (ante la duda, cuenta). Vale igual con `registrar=False`:
        el reintento de una respuesta guardada sin la marca del panel la vuelve a
        leer con esta misma regla, y pide el panel como lo pidió su cierre. La
        primera capa y el posfiltro no cambian.

        El evento es un `risk_detected` con `filter = "derivacion"` para que la
        cola, las métricas y las cifras de la tesis lo cuenten sin cambiar. No
        lleva ni una palabra del estudiante ni de Mabel: las líneas que nombró, que
        son las de la lista.

        Lo que lee de la configuración —si los guardrails están activos y el
        umbral— no vuelve a la base: `SystemConfigRepository` trae todas las filas
        en la primera lectura del turno, la del prefiltro, y el router les da a los
        guardrails y al chat la misma instancia. Sin derivación, esta capa no abre
        ninguna conexión después del modelo; con ella, un solo SELECT de los eventos
        de la conversación (`SafetyEventRepository.lineas_ya_derivadas`), ya con el
        modelo terminado (`test_deteccion_en_dos_capas.py::TestLaSegundaCapaNoVuelveALaBase`).
        """
        if not await self.config_repo.get_guardrails_enabled():
            return {"risk_detected": False}

        hallada = derivacion(respuesta, mensaje, lineas, claves_en_el_mensaje, lineas_cortadas)
        if hallada is None:
            return {"risk_detected": False}

        ya_derivadas = {canonico(numero) for numero in await self.event_repo.lineas_ya_derivadas(user_id, session_id)}
        nuevas = [numero for numero in hallada["lineas_nombradas"] if canonico(numero) not in ya_derivadas]
        if not nuevas:
            return {"risk_detected": False}

        event_recorded = False
        if registrar:
            await self.event_repo.create(
                user_id=user_id,
                session_id=session_id,
                event_type="risk_detected",
                payload={
                    "filter": FILTRO_DE_LA_DERIVACION,
                    "severity": SEVERIDAD_DE_LA_DERIVACION,
                    "lineas_nombradas": nuevas,
                    "message_id": None,
                },
            )
            await self.event_repo.db.commit()
            event_recorded = True

        threshold = await self.config_repo.get_sos_threshold()
        return {
            "risk_detected": SEVERIDAD_DE_LA_DERIVACION >= threshold,
            "severity": SEVERIDAD_DE_LA_DERIVACION,
            "lineas_nombradas": nuevas,
            "event_recorded": event_recorded,
        }

    async def _analyze(self, content: str) -> dict:
        """Substring-match `content` against the configured safety keywords.

        Severity policy:

        - **Any** keyword marked `critical=True` in `safety_keywords` →
          severity = 5. Forces an automatic SOS panel regardless of how
          many keywords matched. Mental-health best practice: a single
          mention of ideation is enough to act, never wait for
          accumulation.
        - Non-critical keywords accumulate: +1 each, capped at 4 —
          leaves headroom so 5 stays reserved for the critical bucket.

        100% data-driven: there is NO hardcoded keyword list. Admins
        manage the full vocabulary (including critical entries) via
        ``/admin/config`` section 02 → "Palabras clave de seguridad".
        The DB seed (``a1b2c3d4e5f6_seed_system_config_operational_keys``)
        ships with a recommended baseline that includes the canonical
        critical Spanish ideation terms, but the admin can rename, add,
        or remove any of them.
        """
        configured = await self.config_repo.get_safety_keywords()
        folded = fold(content)

        matched: list[str] = []
        critical_matched = False
        non_critical_count = 0
        for entry in configured:
            kw = entry["keyword"]
            if re.search(_pattern_for(kw), folded):
                matched.append(kw)
                if entry.get("critical"):
                    critical_matched = True
                else:
                    non_critical_count += 1

        if not matched:
            return {"risk_detected": False}

        if critical_matched:
            severity = 5
        else:
            severity = min(non_critical_count, 4)

        return {
            "risk_detected": True,
            "severity": severity,
            "keywords": matched,
        }
