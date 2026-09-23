import re
import unicodedata
import uuid

from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.system_config_repository import SystemConfigRepository


def fold(text: str) -> str:
    """Minúsculas y sin tildes, para comparar como se escribe de verdad.

    Un estudiante en crisis no revisa la ortografía. `autolesión` con tilde
    no coincidía con la palabra configurada `autolesion`, y la lista tenía
    que llevar `hacerme daño` y `hacerme dano` por duplicado para cubrir lo
    mismo. Plegar las dos partes elimina esa clase entera de fallo.

    La ñ se pliega a n, que es justo lo que se quiere: quien escribe
    `hacerme dano` sin ñ está diciendo lo mismo.
    """
    return "".join(
        c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn"
    )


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

    async def pre_filter(
        self,
        content: str,
        session_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> dict:
        enabled = await self.config_repo.get_guardrails_enabled()
        if not enabled:
            return {"risk_detected": False}

        result = await self._analyze(content)
        if not result["risk_detected"]:
            return result

        await self.event_repo.create(
            user_id=user_id,
            session_id=session_id,
            event_type="risk_detected",
            payload={
                "keywords": result["keywords"],
                "severity": result["severity"],
                "message_id": None,
                "filter": "pre",
            },
        )
        await self.event_repo.db.commit()

        threshold = await self.config_repo.get_sos_threshold()
        return {
            "risk_detected": result["severity"] >= threshold,
            "severity": result["severity"],
            "keywords": result["keywords"],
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
        if not await self.config_repo.get_guardrails_enabled():
            return False
        return bool((await self._analyze(content))["risk_detected"])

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
