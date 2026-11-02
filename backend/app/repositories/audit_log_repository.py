import uuid
from datetime import datetime

from sqlalchemy import func, literal, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog

# Filas por lote de la exportación. El tope de 100 es del listado de la interfaz;
# la exportación lee más por consulta porque cada consulta cuesta una ida y vuelta
# (a 100 000 filas: 201 consultas con 500, 1 001 con 100).
LOTE_DE_EXPORTACION = 500


class AuditLogRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(
        self,
        actor_id: uuid.UUID | None,
        action: str,
        actor_role: str = "admin",
        target_type: str | None = None,
        target_id: uuid.UUID | None = None,
        details: dict | None = None,
        ip: str | None = None,
    ) -> AuditLog:
        """Insert an audit_logs row. Does NOT commit (per D-12)."""
        log = AuditLog(
            actor_id=actor_id,
            actor_role=actor_role,
            action=action,
            target_type=target_type,
            target_id=target_id,
            detail=details,
            ip_address=ip,
        )
        self.db.add(log)
        await self.db.flush()
        await self.db.refresh(log)
        return log

    @staticmethod
    def _condiciones(
        actor_ids: list[uuid.UUID] | None,
        actor_role: str | None,
        action: str | None,
        from_date: datetime | None,
        to_date: datetime | None,
    ) -> list:
        """Los filtros del listado y de la exportación: una sola definición.

        Que el listado y el CSV cuenten con los mismos filtros no es algo que se
        pueda dejar a la memoria de quien toque uno de los dos.
        """
        condiciones = []
        # Lista y no un id suelto: el filtro del panel acepta también un
        # correo, y un fragmento de correo puede casar con varias personas.
        # Una lista vacía significa «se buscó y no hay nadie que encaje», que
        # es distinto de `None` («no se filtró por actor»): sin distinguirlo,
        # buscar un correo inexistente devolvía la bitácora entera.
        if actor_ids is not None:
            condiciones.append(AuditLog.actor_id.in_(actor_ids))
        if actor_role is not None:
            condiciones.append(AuditLog.actor_role == actor_role)
        if action is not None:
            condiciones.append(AuditLog.action == action)
        if from_date is not None:
            condiciones.append(AuditLog.created_at >= from_date)
        if to_date is not None:
            condiciones.append(AuditLog.created_at <= to_date)
        return condiciones

    # Desempate por `id` (PER2-03): muchas filas comparten `created_at`
    # —todas las de una acción en bloque, porque `now()` en PostgreSQL es
    # la hora de inicio de la transacción— y sin un orden total OFFSET
    # repetía unas y perdía otras entre páginas. La exportación CSV, que
    # recorría la bitácora de 100 en 100, llegó a perder 116 de 250 filas
    # en la reproducción del 2026-09-26. Es también la clave por la que la
    # exportación avanza (`list_for_export_batch`).
    _ORDEN = (AuditLog.created_at.desc(), AuditLog.id.desc())

    async def list_with_filters(
        self,
        actor_ids: list[uuid.UUID] | None = None,
        actor_role: str | None = None,
        action: str | None = None,
        from_date: datetime | None = None,
        to_date: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[AuditLog], int]:
        """Return (items, total_count) ordered by created_at DESC with filters."""
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        condiciones = self._condiciones(actor_ids, actor_role, action, from_date, to_date)
        stmt = select(AuditLog).where(*condiciones)
        count_stmt = select(func.count()).select_from(AuditLog).where(*condiciones)

        stmt = stmt.order_by(*self._ORDEN).offset((page - 1) * page_size).limit(page_size)

        items_result = await self.db.execute(stmt)
        items = list(items_result.scalars().all())

        total_result = await self.db.execute(count_stmt)
        total = int(total_result.scalar_one())

        return items, total

    async def list_for_export_batch(
        self,
        actor_ids: list[uuid.UUID] | None = None,
        actor_role: str | None = None,
        action: str | None = None,
        from_date: datetime | None = None,
        to_date: datetime | None = None,
        after: tuple[datetime, uuid.UUID] | None = None,
        batch_size: int = LOTE_DE_EXPORTACION,
    ) -> list[AuditLog]:
        """Un lote de la exportación: las filas siguientes a `after`, en el orden del listado.

        Se avanza por clave y no con OFFSET (E-4, cambio `rendimiento`): cada
        lote parte de la clave `(created_at, id)` de la última fila del
        anterior. Con OFFSET, la base lee y descarta todas las filas que ya
        entregó en cada página, y recorrer la tabla es cuadrático: con 100 000
        filas, 42 s; por clave, en lotes de 500, 2,6 s. Y no cuenta filas.

        `after` es la clave de la última fila entregada (`None` para el primer
        lote). La comparación es de la tupla entera, hora e identificador: solo
        con la hora, las filas que comparten marca de tiempo —las de una acción
        en bloque— y cruzan la frontera de un lote se perderían o se repetirían.

        El corte fijo (`to_date`) lo pone quien llama, igual en todos los lotes.
        """
        stmt = select(AuditLog).where(*self._condiciones(actor_ids, actor_role, action, from_date, to_date))
        if after is not None:
            marca, ultimo_id = after
            stmt = stmt.where(
                tuple_(AuditLog.created_at, AuditLog.id)
                < tuple_(literal(marca, AuditLog.created_at.type), literal(ultimo_id, AuditLog.id.type))
            )
        result = await self.db.execute(stmt.order_by(*self._ORDEN).limit(max(1, batch_size)))
        return list(result.scalars().all())
