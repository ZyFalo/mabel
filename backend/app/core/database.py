from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

# El pool sigue siendo el de SQLAlchemy por defecto: 5 conexiones + 10 de
# desborde y 30 s de espera. Subirlo esconde la retención en vez de quitarla
# y choca con el máximo de conexiones del Postgres de Railway; lo que libera
# el pool es no retener conexiones mientras el modelo genera (R2-5).
#
# `pool_pre_ping`: comprueba cada conexión antes de prestarla y cambia la que
# el servidor o el proxy hayan cerrado; cuesta una ida y vuelta, milisegundos
# frente a los segundos del modelo. `pool_recycle`: ninguna se presta con más
# de media hora; SQLAlchemy la renueva al ir a prestarla, no mientras espera en
# el pool. Vigilado por `tests/test_pool_de_conexiones.py`.
engine = create_async_engine(settings.DATABASE_URL, echo=False, pool_pre_ping=True, pool_recycle=1800)

async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        yield session
