import uuid
from datetime import UTC, date, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.fechas import fin_del_dia_en_bogota, inicio_del_dia_en_bogota
from app.models.message_report import MessageReport


class MessageReportRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, **kwargs) -> MessageReport:
        report = MessageReport(**kwargs)
        self.db.add(report)
        await self.db.flush()
        await self.db.refresh(report)
        return report

    async def check_exists(self, message_id: uuid.UUID, reporter_id: uuid.UUID) -> bool:
        result = await self.db.execute(
            select(MessageReport.id).where(
                MessageReport.message_id == message_id,
                MessageReport.reporter_id == reporter_id,
            )
        )
        return result.scalar_one_or_none() is not None

    async def get_by_id(self, report_id: uuid.UUID) -> MessageReport | None:
        result = await self.db.execute(select(MessageReport).where(MessageReport.id == report_id))
        return result.scalar_one_or_none()

    @staticmethod
    def _condiciones(
        reason: str | None,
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
        if reason is not None:
            condiciones.append(MessageReport.reason == reason)
        if severity is not None:
            condiciones.append(MessageReport.severity == severity)
        if status is not None:
            condiciones.append(MessageReport.status == status)
        # El día que filtra es el de Bogotá, el que se ve en la tabla (listado
        # y CSV). Hasta el 2026-10-17 se cortaba en UTC, a las 19:00 de aquí:
        # pedir el lunes dejaba fuera lo reportado el lunes desde las 19:00.
        if from_date is not None:
            condiciones.append(MessageReport.created_at >= inicio_del_dia_en_bogota(from_date))
        if to_date is not None:
            condiciones.append(MessageReport.created_at <= fin_del_dia_en_bogota(to_date))
        return condiciones

    # Desempate por `id`: sin un orden total, OFFSET repite o pierde filas
    # con la misma `created_at` entre páginas (el defecto PER2-03 de la
    # bitácora, que aquí era el mismo). Es el orden del listado y de la
    # exportación.
    _ORDEN = (MessageReport.created_at.desc(), MessageReport.id.desc())

    async def list_with_filters(
        self,
        reason: str | None = None,
        severity: int | None = None,
        status: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[MessageReport], int]:
        """Return (items, total_count) ordered by created_at DESC with filters."""
        page = max(1, page)
        page_size = max(1, min(page_size, 100))

        condiciones = self._condiciones(reason, severity, status, from_date, to_date)
        stmt = select(MessageReport).where(*condiciones)
        count_stmt = select(func.count()).select_from(MessageReport).where(*condiciones)

        stmt = stmt.order_by(*self._ORDEN).offset((page - 1) * page_size).limit(page_size)

        items_result = await self.db.execute(stmt)
        items = list(items_result.scalars().all())

        total_result = await self.db.execute(count_stmt)
        total = int(total_result.scalar_one())

        return items, total

    async def list_for_export(
        self,
        reason: str | None = None,
        severity: int | None = None,
        status: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
    ) -> list[MessageReport]:
        """Todos los reportes que cumplen los filtros, en el orden del listado, en UNA consulta.

        Sin OFFSET y sin contar filas (E-4, cambio `rendimiento`): la exportación
        paginaba de 100 en 100 con un `COUNT(*)` por página que descartaba. La
        exportación ya reunía todas las filas en memoria antes de escribir su fila
        `export_data` (lleva el número de filas), así que no pide más memoria que
        antes.
        """
        stmt = select(MessageReport).where(*self._condiciones(reason, severity, status, from_date, to_date))
        result = await self.db.execute(stmt.order_by(*self._ORDEN))
        return list(result.scalars().all())

    async def update_status(
        self,
        report_id: uuid.UUID,
        new_status: str,
        triaged_by_id: uuid.UUID | None = None,
        notes: str | None = None,
    ) -> MessageReport | None:
        """Update report status. Does NOT commit (D-12).

        Notes:
        - Sets `updated_at = now()` always.
        - When transitioning to `triaged`, also stamps the timestamp in
          `updated_at` (acts as `triaged_at` since the column doesn't exist).
        - Appends `notes` to the `details` column (or sets it if null).
        - `triaged_by_id` is recorded in the audit log by the caller (no
          dedicated column on this table).
        """
        report = await self.get_by_id(report_id)
        if report is None:
            return None

        now = datetime.now(UTC)
        report.status = new_status
        report.updated_at = now

        if notes:
            stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
            entry = f"[{stamp}] {new_status}: {notes}"
            report.details = f"{report.details}\n{entry}" if report.details else entry

        await self.db.flush()
        return report
