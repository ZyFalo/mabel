import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.centinelas import SESSION_NOT_FOUND
from app.models.session import Session


class SessionRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, **kwargs) -> Session:
        session = Session(**kwargs)
        self.db.add(session)
        await self.db.flush()
        await self.db.refresh(session)
        return session

    async def get_by_id(self, session_id: uuid.UUID, include_hidden: bool = False) -> Session | None:
        """Carga una sesion por id.

        Por defecto (include_hidden=False) excluye sesiones ocultas:
        el endpoint student-side `GET /sessions/{id}` debe responder
        404 si la sesion esta oculta, igual que si no existiera. El
        admin y los servicios que actuan sobre sesiones ocultas
        (history_service para des-ocultar / hard delete) pasan
        include_hidden=True explicitamente.
        """
        stmt = select(Session).where(Session.id == session_id)
        if not include_hidden:
            stmt = stmt.where(Session.hidden_at.is_(None))
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_user(self, user_id: uuid.UUID) -> list[Session]:
        """Lista sesiones VISIBLES del usuario (sidebar student-side).

        Filtra `hidden_at IS NULL` para excluir sesiones que el usuario
        marco como ocultas via toggle OFF del historial o desde el menu
        3-puntos del sidebar. Las sesiones siguen en BD y son contables
        en metricas admin — esto es solo el filtro del lado del titular.
        Usa el indice parcial `idx_sessions_user_visible` (mig 012).
        """
        result = await self.db.execute(
            select(Session)
            .where(Session.user_id == user_id, Session.hidden_at.is_(None))
            .order_by(Session.started_at.desc())
        )
        return list(result.scalars().all())

    async def update(self, session: Session, **kwargs) -> Session:
        for key, value in kwargs.items():
            setattr(session, key, value)
        await self.db.flush()
        await self.db.refresh(session)
        return session

    async def fusionar_meta(self, session_id: uuid.UUID, aplicar: Callable[[dict, Session], dict]) -> Session:
        """Escribe en `sessions.meta` sobre el valor que hay en la base, bajo bloqueo de fila (ARQ2-02).

        Un turno del chat carga la sesión al empezar y escribe minutos después;
        escribir el `meta` de esa copia borraba lo que otra petición hubiera
        escrito en medio —un ajuste del check-in, un turno fallido—. Aquí la
        fila se relee con `SELECT … FOR UPDATE`, así que dos escritores de
        `meta` se esperan el uno al otro, y `aplicar` recibe una copia del valor
        vigente y la fila recién leída, y devuelve el nuevo `meta`.

        `populate_existing` es imprescindible: la sesión suele estar ya en el
        mapa de identidad y, con `expire_on_commit=False`, sin él SQLAlchemy
        devolvería el objeto cargado antes, viejo, aunque la base haya cambiado.

        No confirma (D-12): el servicio que la llama confirma justo después,
        para que el bloqueo dure lo mínimo. Nunca debe quedar abierto mientras
        se espera al modelo.
        """
        fila = (
            await self.db.execute(
                select(Session)
                .where(Session.id == session_id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        ).scalar_one_or_none()
        if fila is None:
            raise ValueError(SESSION_NOT_FOUND)
        # `meta` es JSONB sin `MutableDict`: mutarlo en sitio no marca la fila
        # como sucia. Se entrega una copia y se reasigna lo que vuelve.
        fila.meta = aplicar(dict(fila.meta or {}), fila)
        await self.db.flush()
        return fila

    async def titular_si_no_tiene_nombre(self, session_id: uuid.UUID, titulo: str) -> bool:
        """Pone el título automático solo si la sesión no tiene nombre EN LA BASE.

        Una sola sentencia condicionada, atómica en PostgreSQL y válida en
        SQLite. Mirar `topic_hint` en el objeto cargado al empezar el turno no
        servía: el estudiante pudo renombrar la conversación mientras llegaba
        la primera respuesta, y el título automático lo pisaba (ARQ2-02).

        Devuelve si lo puso. `synchronize_session=False` porque el objeto
        cargado puede estar viejo: evaluar el WHERE sobre él daría por titulada
        una sesión que la base no tituló. No confirma (D-12).
        """
        resultado = await self.db.execute(
            update(Session)
            .where(Session.id == session_id, Session.topic_hint.is_(None))
            .values(topic_hint=titulo)
            .execution_options(synchronize_session=False)
        )
        return resultado.rowcount > 0

    async def close_active(self, user_id: uuid.UUID) -> bool:
        result = await self.db.execute(
            update(Session)
            .where(Session.user_id == user_id, Session.ended_at.is_(None))
            .values(ended_at=datetime.now(UTC))
        )
        return result.rowcount > 0
