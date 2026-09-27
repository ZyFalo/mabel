"""El pool de Postgres verifica y recicla sus conexiones (R2-5).

Qué protege. El motor se creaba sin opciones: una conexión que el servidor o
el proxy de Railway hubieran cerrado mientras estaba en el pool se prestaba
igual, y la petición que la recibía fallaba. Con `pool_pre_ping` el pool la
comprueba antes de prestarla y la cambia si está muerta; con `pool_recycle`
ninguna se presta con más de media hora (el pool la renueva al ir a prestarla,
no mientras espera en él).

SQLAlchemy no expone estas dos opciones con un nombre público: el pool las
guarda en `_pre_ping` y `_recycle`. Si una versión nueva las renombra, esta
prueba falla con un `AttributeError`, que es lo que tiene que pasar: la
configuración del pool no puede quedar sin vigilancia en silencio.
"""

from app.core.database import engine


def test_el_pool_verifica_y_recicla_conexiones():
    pool = engine.sync_engine.pool

    assert pool._pre_ping is True, "el pool presta conexiones sin comprobarlas (falta pool_pre_ping=True)"
    assert pool._recycle == 1800, f"el pool recicla cada {pool._recycle} s y no cada 1800 (pool_recycle)"
