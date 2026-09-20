import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.message import Message


class MessageRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, **kwargs) -> Message:
        message = Message(**kwargs)
        self.db.add(message)
        await self.db.flush()
        await self.db.refresh(message)
        return message

    async def list_by_session(self, session_id: uuid.UUID) -> list[Message]:
        result = await self.db.execute(
            select(Message).where(Message.session_id == session_id).order_by(Message.created_at.asc())
        )
        return list(result.scalars().all())

    async def count_user_messages(self, session_id: uuid.UUID) -> int:
        """Cuántas veces ha escrito el ESTUDIANTE en esta sesión.

        Solo `role='user'`, y eso es lo importante: el saludo de Mabel lo
        genera el sistema al abrir la conversación, así que contarlo daría
        por «ya conversada» una sesión en la que nadie ha dicho nada
        todavía.

        Se usa para saber si un check-in llega tarde —respondido después
        de empezar a hablar—, y por eso es un COUNT y no un
        `len(list_by_session(...))`: la respuesta es un número, y traerse
        el hilo entero para medirlo crecería con cada mensaje.
        """
        result = await self.db.execute(
            select(func.count())
            .select_from(Message)
            .where(Message.session_id == session_id, Message.role == "user")
        )
        return int(result.scalar_one() or 0)

    async def get_by_id(self, message_id: uuid.UUID) -> Message | None:
        result = await self.db.execute(select(Message).where(Message.id == message_id))
        return result.scalar_one_or_none()

    async def get_recent_context(self, session_id: uuid.UUID, limit: int) -> list[Message]:
        result = await self.db.execute(
            select(Message)
            .where(Message.session_id == session_id)
            .order_by(Message.created_at.desc())
            .limit(limit)
        )
        messages = list(result.scalars().all())
        messages.reverse()  # chronological order
        return messages

    async def find_greeting(self, session_id: uuid.UUID) -> Message | None:
        """Return the unique greeting row for a session, if any.

        Pairs with the partial UNIQUE INDEX `uq_messages_session_greeting`
        (`role='assistant' AND meta->>'greeting' = 'true'`). Used by the
        greeting-race recovery path in ChatService to attribute consumed
        tokens to the surviving INSERT.
        """
        result = await self.db.execute(
            select(Message)
            .where(
                Message.session_id == session_id,
                Message.role == "assistant",
                Message.meta["greeting"].astext == "true",
            )
            .limit(1)
        )
        return result.scalar_one_or_none()
