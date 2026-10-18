"""⑤ 7.6: las latencias reales del fine-tune en producción, para revisar los cortes de la espera.

Qué mide. `messages.latency_ms` de las respuestas de Mabel en un rango de
fechas. Es el turno ENTERO (desde que llega el mensaje hasta que termina la
respuesta), no la primera palabra, que es lo que miden los cortes de
`frontend/src/constants/llmWait.ts`. Con el razonamiento apagado (grupo 9 de
`seguridad-del-estudiante`) generar la respuesta añade pocos segundos, así que
el total es una cota superior de la primera palabra: si el total cabe en un
corte, la primera palabra también.

Caliente o frío. Cada respuesta empezó en `created_at - latency_ms`. Si en los
`HUECO_DE_FRIO_S` segundos anteriores no terminó ninguna otra respuesta, el
modelo probablemente llevaba dormido más de lo que Modal lo mantiene, y se
cuenta como arranque en frío. Es una aproximación: las conversaciones sin
historial no guardan mensajes, así que su actividad no se ve y alguna respuesta
caliente puede contarse como fría.

El saludo no entra en ninguna cifra (cambio `saludo-con-latido`): no responde a
ningún mensaje, y su espera es sobre todo la del arranque. Se reconoce por su
marca, `meta.greeting = true`. Sí cuenta como actividad: un saludo que despertó
el modelo hace caliente a la respuesta siguiente. Hasta el 2026-10-17 entraba
en las cifras, y la medición base del 21 al 27 de septiembre se hizo así.

Solo agregados y metadatos: horas, duraciones, modelo, proveedor y corte. Nunca
contenido. Uso, con las variables PG* del usuario de solo lectura cargadas en
una subshell (nunca se imprimen):

    (set -a; . ~/.mabel/prod-readonly.env; set +a; \\
     python scripts/medir_latencias_del_estudio.py --desde 2026-10-08 --hasta 2026-10-15)

Las fechas son días de Bogotá; `--hasta` es inclusivo.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import statistics
from collections import Counter
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import asyncpg

BOGOTA = ZoneInfo("America/Bogota")
# Modal apaga el contenedor tras unos 5 minutos sin tráfico (docs/DEPLOY_RUNBOOK.md).
HUECO_DE_FRIO_S = 300

# Los cortes de `frontend/src/constants/llmWait.ts` al 2026-09-27, para comparar.
CORTES_CALIENTE = {"careful": 5, "slow": 14, "unusual": 20, "stalled": 45}
CORTES_FRIO = {"stillWaking": 60, "usualMin": 139, "usualMax": 201, "cap": 240}
# Criterio de éxito de la tesis (CLAUDE.md): mediana en caliente ≤ 20 s.
CRITERIO_MEDIANA_S = 20

CONSULTA = """
SELECT created_at, latency_ms,
       coalesce(meta->>'model', '-') AS modelo,
       coalesce(meta->>'provider', '-') AS proveedor,
       meta->>'corte' AS corte,
       coalesce((meta->>'greeting') = 'true', false) AS saludo
FROM messages
WHERE role = 'assistant' AND latency_ms IS NOT NULL
  AND created_at >= $1 AND created_at < $2
ORDER BY created_at
"""


def _percentil(valores: list[float], p: float) -> float:
    ordenados = sorted(valores)
    if len(ordenados) == 1:
        return ordenados[0]
    posicion = (len(ordenados) - 1) * p
    abajo = int(posicion)
    arriba = min(abajo + 1, len(ordenados) - 1)
    return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (posicion - abajo)


def _resumen(nombre: str, segundos: list[float]) -> None:
    if not segundos:
        print(f"{nombre}: ninguna respuesta")
        return
    print(
        f"{nombre}: n={len(segundos)} · mediana {statistics.median(segundos):.1f} s · "
        f"p90 {_percentil(segundos, 0.9):.1f} s · máximo {max(segundos):.1f} s"
    )


def clasificar(filas: list[tuple[datetime, int, bool]]) -> tuple[list[float], list[float], int]:
    """Separa las duraciones (s) de las respuestas en calientes y frías según el hueco anterior.

    Cada fila es `(created_at, latency_ms, saludo)`. El saludo no entra en
    ninguna de las dos listas, pero su final cuenta como actividad del modelo
    para la respuesta siguiente. Devuelve también cuántos saludos dejó fuera.
    """
    calientes: list[float] = []
    frias: list[float] = []
    saludos = 0
    finales_anteriores: list[datetime] = []
    for creada, latencia_ms, saludo in filas:
        if saludo:
            saludos += 1
        else:
            inicio = creada - timedelta(milliseconds=latencia_ms)
            previos = [f for f in finales_anteriores if f <= inicio]
            hueco = (inicio - max(previos)).total_seconds() if previos else None
            (frias if hueco is None or hueco > HUECO_DE_FRIO_S else calientes).append(latencia_ms / 1000)
        finales_anteriores.append(creada)
    return calientes, frias, saludos


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    hoy = datetime.now(BOGOTA).date()
    parser.add_argument("--desde", type=date.fromisoformat, default=hoy - timedelta(days=7))
    parser.add_argument("--hasta", type=date.fromisoformat, default=hoy)
    args = parser.parse_args()
    desde = datetime.combine(args.desde, datetime.min.time(), BOGOTA)
    hasta = datetime.combine(args.hasta + timedelta(days=1), datetime.min.time(), BOGOTA)

    conexion = await asyncpg.connect(
        host=os.environ["PGHOST"],
        port=int(os.environ["PGPORT"]),
        user=os.environ["PGUSER"],
        password=os.environ["PGPASSWORD"],
        database=os.environ["PGDATABASE"],
        timeout=20,
    )
    try:
        await conexion.execute("SET default_transaction_read_only = on")
        filas = await conexion.fetch(CONSULTA, desde, hasta)
    finally:
        await conexion.close()

    calientes, frias, saludos = clasificar([(f["created_at"], f["latency_ms"], f["saludo"]) for f in filas])
    print(f"Respuestas de Mabel del {args.desde} al {args.hasta} (días de Bogotá): {len(filas) - saludos}")
    print(
        f"Saludos fuera de las cifras: {saludos} (no responden a ningún mensaje; sí cuentan como actividad del modelo)"
    )
    if not filas:
        return
    print("Modelo y proveedor:", dict(Counter((f["modelo"], f["proveedor"]) for f in filas)))
    print("Cortes:", dict(Counter(f["corte"] or "ninguno" for f in filas)))

    _resumen("Caliente (turno entero)", calientes)
    _resumen(f"Frío probable (sin respuestas en los {HUECO_DE_FRIO_S} s anteriores)", frias)

    if calientes:
        p90 = _percentil(calientes, 0.9)
        print(
            f"Cortes en caliente: {CORTES_CALIENTE}. "
            f"La p90 del turno entero ({p90:.1f} s) acota la de la primera palabra."
        )
        mediana = statistics.median(calientes)
        cumple = "cumple" if mediana <= CRITERIO_MEDIANA_S else "NO cumple"
        print(f"Criterio de la tesis (mediana ≤ {CRITERIO_MEDIANA_S} s en caliente): {cumple} ({mediana:.1f} s).")
        print(
            f"Por encima de «stalled» ({CORTES_CALIENTE['stalled']} s): "
            f"{sum(s > CORTES_CALIENTE['stalled'] for s in calientes)}"
        )
    if frias:
        print(f"Cortes en frío: {CORTES_FRIO}.")
        print(
            f"Por encima de «usualMax» ({CORTES_FRIO['usualMax']} s): {sum(s > CORTES_FRIO['usualMax'] for s in frias)}"
        )
        print(f"Por encima del tope ({CORTES_FRIO['cap']} s): {sum(s > CORTES_FRIO['cap'] for s in frias)}")


if __name__ == "__main__":
    asyncio.run(main())
