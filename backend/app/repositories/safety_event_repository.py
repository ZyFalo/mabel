import uuid
from datetime import UTC, date, datetime

from sqlalchemy import Integer, case, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.fechas import dia_de_bogota_sql, fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.models.safety_event import ESTADO_SIN_REVISAR, FILTRO_DE_LA_DERIVACION, SafetyEvent
from app.models.user import User

# `payload` es JSONB libre: ninguna restricción obliga a que
# `payload->>'severity'` sea numérico, y basta UNA fila con basura ahí para
# que un `CAST(... AS INTEGER)` desnudo reviente la consulta entera con
# "invalid input syntax for type integer". En el WHERE el riesgo ya existía
# (solo se evaluaba sobre las filas candidatas); al llevar la severidad al
# ORDER BY el cast pasa a aplicarse a TODAS las filas del filtro, así que la
# expresión tiene que defenderse sola: solo casteamos lo que el regex POSIX
# confirma como entero, y todo lo demás vale NULL. De una a nueve cifras, que
# es lo que cabe siempre en un INTEGER: con `^\d+$`, once cifras pasaban el
# filtro y reventaban el CAST con «integer out of range». Y `[0-9]`, no `\d`,
# que en PostgreSQL depende de la configuración regional. El servicio lee la
# gravedad igual, con este mismo patrón (`safety_events_service.extract_severity`).
CIFRAS_DE_GRAVEDAD = r"[0-9]{1,9}"
_SEVERITY_TEXT = SafetyEvent.payload["severity"].astext
_SEVERITY_EXPR = case(
    # `is_comparison=True` tipa el operador `~` como booleano; sin eso el
    # operando derecho queda con NullType y SQLAlchemy no puede coercionar el
    # bind param (con asyncpg el SQL sale como `... ~ $n::VARCHAR`).
    (_SEVERITY_TEXT.op("~", is_comparison=True)(f"^{CIFRAS_DE_GRAVEDAD}$"), cast(_SEVERITY_TEXT, Integer)),
    else_=None,
)

# El día del evento en Bogotá, para ordenar sin la hora (`sin_hora`). Una
# medianoche local, sin zona: sirve para ordenar y agrupar, no para mostrarla.
_DIA_EN_BOGOTA = dia_de_bogota_sql(SafetyEvent.created_at)

# Prioridad de triaje por estado: lo no atendido primero. No se deriva del
# texto del estado porque el orden alfabético (active < resolved < reviewed)
# no tiene nada que ver con la urgencia clínica.
_TRIAGE_STATUS_RANK = case(
    (SafetyEvent.status == "active", 0),
    (SafetyEvent.status == "reviewed", 1),
    else_=2,
)


class SafetyEventRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(
        self,
        user_id: uuid.UUID | None,
        session_id: uuid.UUID | None,
        event_type: str,
        payload: dict | None = None,
    ) -> SafetyEvent:
        event = SafetyEvent(
            user_id=user_id,
            session_id=session_id,
            event_type=event_type,
            payload=payload,
        )
        self.db.add(event)
        await self.db.flush()
        await self.db.refresh(event)
        return event

    async def get_by_id(self, event_id: uuid.UUID) -> SafetyEvent | None:
        result = await self.db.execute(select(SafetyEvent).where(SafetyEvent.id == event_id))
        return result.scalar_one_or_none()

    async def lineas_ya_derivadas(self, user_id: uuid.UUID | None, session_id: uuid.UUID | None) -> set[str]:
        """Las líneas que ya nombraron los eventos de la segunda capa en esta conversación (decisión 83).

        Las de `payload.lineas_nombradas` de cada `risk_detected` con `payload.filter =
        'derivacion'` de la sesión, tal como se guardaron. La segunda capa no vuelve a
        contar esas líneas en la misma conversación (`GuardrailsService.filtro_de_derivacion`).

        Un solo SELECT, y solo de `payload`. Filtra también por la cuenta, que es la de
        la sesión: `safety_events` no tiene índice por `session_id`, y así la consulta
        usa `idx_safety_events_user_time`. Sin cuenta o sin sesión no consulta nada:
        `session_id IS NULL` casaría con los eventos de las conversaciones borradas.

        `payload` es JSONB libre: lo que no sea una lista de textos se ignora, sin
        romper la consulta ni el turno.
        """
        if user_id is None or session_id is None:
            return set()
        result = await self.db.execute(
            select(SafetyEvent.payload).where(
                SafetyEvent.user_id == user_id,
                SafetyEvent.session_id == session_id,
                SafetyEvent.event_type == "risk_detected",
                SafetyEvent.payload["filter"].astext == FILTRO_DE_LA_DERIVACION,
            )
        )
        lineas: set[str] = set()
        for payload in result.scalars().all():
            nombradas = payload.get("lineas_nombradas") if isinstance(payload, dict) else None
            if isinstance(nombradas, list):
                lineas.update(numero for numero in nombradas if isinstance(numero, str))
        return lineas

    @staticmethod
    def _condiciones(
        event_type: str | None,
        severity: int | None,
        status: str | None,
        from_date: date | None,
        to_date: date | None,
    ) -> list:
        """Los filtros del listado y de la exportación: una sola definición.

        Que el listado y el CSV cuenten con los mismos filtros no es algo que se
        pueda dejar a la memoria de quien toque uno de los dos.
        """
        condiciones = []
        if event_type is not None:
            condiciones.append(SafetyEvent.event_type == event_type)
        if status is not None:
            condiciones.append(SafetyEvent.status == status)
        if severity is not None:
            condiciones.append(_SEVERITY_EXPR == severity)
        # El día que filtra es el de Bogotá, el mismo que se ve en la cola
        # (`created_on`). Hasta el 2026-10-13 se cortaba en UTC: un evento de
        # las 21:00 no salía al pedir su propio día, y a quien no ve la hora
        # —el administrador— la diferencia entre lo que veía y lo que el filtro
        # devolvía le decía si había sido antes o después de las 19:00.
        if from_date is not None:
            condiciones.append(SafetyEvent.created_at >= inicio_del_dia_en_bogota(from_date))
        if to_date is not None:
            condiciones.append(SafetyEvent.created_at <= fin_del_dia_en_bogota(to_date))
        return condiciones

    @staticmethod
    def _orden(sin_hora: bool) -> tuple:
        """El orden de la cola de triaje, el del listado y el de la exportación.

        Order (2026-09-14, fase 3): estado pendiente primero, luego severidad
        descendente, luego fecha descendente, luego id descendente. Hasta
        ahora era solo `created_at DESC`, que es un registro cronológico y no
        una cola de atención: una severidad 5 sin revisar de ayer quedaba por
        debajo de una severidad 1 ya resuelta de hoy, justo al revés de lo que
        necesita quien hace triaje clínico.
        """
        return (
            # 1) Lo pendiente arriba: active -> reviewed -> resolved.
            _TRIAGE_STATUS_RANK.asc(),
            # 2) Dentro de cada estado, lo más grave primero. NULLS LAST
            #    explícito porque en PostgreSQL DESC implica NULLS FIRST,
            #    y un evento sin severidad legible encabezaría la cola.
            _SEVERITY_EXPR.desc().nulls_last(),
            # 3) A igual gravedad, lo más reciente primero: por hora, o
            #    solo por día para quien no ve la hora.
            (_DIA_EN_BOGOTA if sin_hora else SafetyEvent.created_at).desc(),
            # 4) Desempate por id. NO es decorativo: los tres criterios
            #    anteriores empatan con facilidad (dos eventos del mismo
            #    mensaje comparten estado, severidad y timestamp al
            #    microsegundo), y sin un orden TOTAL el planificador puede
            #    devolver esas filas en distinto orden en cada página, así
            #    que la misma fila sale dos veces o no sale nunca al
            #    paginar con OFFSET/LIMIT.
            SafetyEvent.id.desc(),
        )

    async def list_with_filters(
        self,
        event_type: str | None = None,
        severity: int | None = None,
        status: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
        sin_hora: bool = False,
    ) -> tuple[list[SafetyEvent], int]:
        """Return (items, total_count) ordered as a triage queue.

        `sin_hora` es el orden para quien no puede ver la hora de un evento, el
        administrador (cambio `eventos-sin-llaves`, 2026-10-13): el tercer
        criterio pasa de la hora al DÍA en Bogotá, y dentro del día manda el
        `id`, que es un UUID al azar. Sin esto, el orden de la lista le decía
        qué evento fue antes y cuál después aunque no viera ninguna hora, y la
        paginación cortaba por hora. Va aquí, en la consulta, y no después.

        El orden es el de `_orden` (estado, severidad, fecha, id). `severity`
        se extrae de `payload->>'severity'` con `_SEVERITY_EXPR` (cast
        defendido, ver el comentario del módulo).
        """
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        condiciones = self._condiciones(event_type, severity, status, from_date, to_date)
        stmt = select(SafetyEvent).where(*condiciones)
        count_stmt = select(func.count()).select_from(SafetyEvent).where(*condiciones)

        stmt = stmt.order_by(*self._orden(sin_hora)).offset((page - 1) * page_size).limit(page_size)

        items_result = await self.db.execute(stmt)
        items = list(items_result.scalars().all())

        total_result = await self.db.execute(count_stmt)
        total = int(total_result.scalar_one())

        return items, total

    async def list_for_export(
        self,
        event_type: str | None = None,
        severity: int | None = None,
        status: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
        sin_hora: bool = False,
    ) -> list[SafetyEvent]:
        """Todos los eventos que cumplen los filtros, en el orden de la cola, en UNA consulta.

        Sin OFFSET y sin contar filas (E-4, cambio `rendimiento`). Con la cola
        de triaje —estado, severidad sacada del JSONB con `NULLS LAST`, día e
        `id`—, paginar con OFFSET le costaba a la base ordenar el conjunto
        entero en cada página: 48 s con 50 000 filas, frente a 0,18 s en una
        sola consulta. La exportación ya reunía todas las filas en memoria
        antes de escribir su fila `export_data`.

        `sin_hora` es el de `list_with_filters`: el CSV del administrador, igual
        que su cola, no sale en orden de hora dentro del día.
        """
        stmt = select(SafetyEvent).where(*self._condiciones(event_type, severity, status, from_date, to_date))
        result = await self.db.execute(stmt.order_by(*self._orden(sin_hora)))
        return list(result.scalars().all())

    async def count_by_status(self, status: str) -> int:
        """Count safety events in one status, with no other filter.

        Alimenta el contador de pendientes del menú lateral. Va aparte de
        `list_with_filters` porque ese devuelve además las filas de una
        página, y aquí solo hace falta el entero.
        """
        result = await self.db.execute(
            select(func.count()).select_from(SafetyEvent).where(SafetyEvent.status == status)
        )
        return int(result.scalar_one())

    async def count_sin_revisar(self) -> int:
        """Cuántos eventos nadie ha revisado: `status = ESTADO_SIN_REVISAR`, de cualquier tipo.

        La regla de «sin revisar», en un solo sitio: la usan el contador del
        menú lateral (`AdminSafetyEventsService.count_pending`) y el resumen
        diario por correo (`scripts/resumen_diario_al_revisor.py`). Que el
        correo diga una cifra y el menú otra, porque cada uno la contó a su
        manera, es justo lo que este método evita.
        """
        return await self.count_by_status(ESTADO_SIN_REVISAR)

    async def get_students_for(self, user_ids: set[uuid.UUID]) -> dict[uuid.UUID, User]:
        """Resolve the student accounts behind a batch of safety events.

        Va aparte y NO dentro de `list_with_filters` a propósito: ese método
        lo usan también el chat y los reportes, y cargarle un JOIN a `users`
        que casi nunca se necesita sería pagar identidad en todas las
        llamadas para el único caso que la usa (el revisor clínico).

        Devuelve solo las cuentas que existen. El MVP borra cuentas con
        DELETE real (D-14) y `safety_events.user_id` es ON DELETE SET NULL,
        así que hay dos formas de quedarse sin identidad — `user_id IS NULL`
        y un `user_id` que ya no resuelve — y para quien revisa significan lo
        mismo: la cuenta ya no está. Quien llama traduce ambas a
        `SafetyEventStudent(status="deleted")`.
        """
        if not user_ids:
            return {}
        result = await self.db.execute(select(User).where(User.id.in_(user_ids)))
        return {u.id: u for u in result.scalars().all()}

    async def update_status(
        self,
        event_id: uuid.UUID,
        new_status: str,
        notes: str | None = None,
        actor_id: uuid.UUID | None = None,
        actor_role: str | None = None,
    ) -> SafetyEvent | None:
        """Update safety event status. Does NOT commit (D-12).

        Appends `notes` to `payload.admin_notes` (creates key if missing),
        together with who wrote it. Desde que existe el rol de revisor
        clínico el historial tiene que decir si una nota la escribió el
        administrador técnico o bienestar: son dos lecturas distintas de la
        misma frase.
        """
        event = await self.get_by_id(event_id)
        if event is None:
            return None

        event.status = new_status

        if notes:
            now = datetime.now(UTC)
            stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
            # La clave sigue siendo `note` en singular: es la que ya está
            # escrita en los datos de producción y renombrarla dejaría el
            # historial existente invisible. Quien lee tolera ambas.
            entry: dict = {"at": stamp, "status": new_status, "note": notes}
            if actor_role is not None:
                entry["by_role"] = actor_role
            if actor_id is not None:
                # str() porque JSONB no serializa UUID.
                entry["by_id"] = str(actor_id)
            # `payload` es JSONB libre. Si no es un objeto no hay dónde colgar
            # la nota: se sustituye por uno. `dict(7)` fallaría, y `dict()` de
            # una lista de pares guardaría basura sin avisar.
            payload = dict(event.payload) if isinstance(event.payload, dict) else {}
            existing_notes = payload.get("admin_notes")
            if isinstance(existing_notes, list):
                payload["admin_notes"] = [*existing_notes, entry]
            else:
                payload["admin_notes"] = [entry]
            event.payload = payload
            flag_modified(event, "payload")

        await self.db.flush()
        return event
