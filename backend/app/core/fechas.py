"""El día en que ocurrió algo, visto desde Bogotá.

La base guarda instantes (TIMESTAMPTZ) y los devuelve en UTC. El «día» que le
importa a quien usa el panel es el de Colombia: un evento de las 21:00 de un
lunes en Bogotá es del martes en UTC, y contarlo como del martes mueve cinco
horas de actividad al día siguiente.

En `app/` la zona es una sola, la de aquí: Métricas la toma de este módulo,
y el día por el que se ordena en SQL (`dia_de_bogota_sql`) también, y sus
cotas del día salen de `inicio_del_dia_en_bogota` y `fin_del_dia_en_bogota`
(su `_to_dt` delega aquí desde el 2026-10-18). Lo que Métricas conserva son
sus otras funciones de fecha (`_bogota_date_str`, `_bogota_iso_str`,
`_bogota_date_of`), anteriores a este módulo; `archivos-grandes` las sacó de
`metrics_service.py` a `services/admin/metricas/fechas.py` (2026-11-03), tal
cual, y traerlas aquí queda pendiente. `scripts/medir_latencias_del_estudio.py` tiene
su propia constante a propósito: no importa nada de `app/`.

Los filtros por fecha del panel también cortan el día aquí: la cola de
eventos, Reportes, Usuarios y la Bitácora, con sus CSV, y las cifras de
seguridad de la tesis, toman sus dos cotas de `inicio_del_dia_en_bogota` y
`fin_del_dia_en_bogota`. Hasta el 2026-10-17 solo la cola lo cortaba en
Bogotá; las otras tres lo cortaban en UTC, a las 19:00 de aquí, y pedir el
lunes traía lo del domingo de 19:00 a 23:59 y dejaba fuera lo de esas horas
del lunes. Lo vigila `tests/test_filtros_de_fecha_en_bogota.py`.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import func

ZONA_DE_BOGOTA = "America/Bogota"
BOGOTA = ZoneInfo(ZONA_DE_BOGOTA)


def dia_de_bogota(instante: datetime | None) -> date | None:
    """La fecha de calendario de `instante` en Bogotá, sin hora.

    Un instante sin zona se toma por UTC, que es como llegan los que no pasan
    por asyncpg (los que construye una prueba, o un valor por defecto de Python).
    """
    if instante is None:
        return None
    if instante.tzinfo is None:
        instante = instante.replace(tzinfo=UTC)
    return instante.astimezone(BOGOTA).date()


def inicio_del_dia_en_bogota(dia: date | None) -> datetime | None:
    """El primer instante de `dia` en Bogotá, las 00:00; `None` si no hay día.

    Es la cota «desde» de un filtro por fechas: pedir el 13 es pedir desde las
    00:00 del 13 aquí, que son las 05:00 UTC. Con un instante con zona la base
    compara instantes, así que el corte no depende de la zona de la conexión.
    """
    if dia is None:
        return None
    return datetime.combine(dia, time.min, tzinfo=BOGOTA)


def fin_del_dia_en_bogota(dia: date | None) -> datetime | None:
    """El último instante de `dia` en Bogotá, las 23:59:59.999999; `None` si no hay día.

    Es la cota «hasta», incluida, de un filtro por fechas: lo de las 21:00 del
    13 aquí, las 02:00 UTC del 14, es del 13 y sale al pedir el 13.
    """
    if dia is None:
        return None
    return datetime.combine(dia, time.max, tzinfo=BOGOTA)


def dia_de_bogota_sql(columna):
    """El día de Bogotá de una columna de instantes, en SQL.

    `date_trunc('day', columna AT TIME ZONE 'America/Bogota')`: una medianoche
    local, sin zona. Sirve para ordenar y agrupar por día, no para mostrarla.
    Es lo mismo que `dia_de_bogota`, calculado por la base: la cola, el Resumen
    y los CSV ordenan con esta expresión y muestran con aquella función, y las
    dos tienen que cortar el día en el mismo sitio.
    """
    return func.date_trunc("day", func.timezone(ZONA_DE_BOGOTA, columna))
