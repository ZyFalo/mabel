"""③ 7.6 en producción: ¿alguna conexión del backend retiene una transacción mientras Mabel genera?

El usuario de solo lectura no ve el `state` de las conexiones de otro usuario
(no tiene `pg_read_all_stats`), pero sí `pg_locks`. Toda transacción abierta
tiene su `virtualxid`, así que una conexión de otro usuario con ese bloqueo
está dentro de una transacción en ese instante. Ojo: para un rol sin
privilegios, `backend_type` y `state` de las sesiones ajenas salen nulos, así
que no se puede filtrar por ellos (comprobado en local el 2026-09-26).
Con el arreglo de ③, eso dura milisegundos al principio y al final del turno;
sin él, dura toda la generación.

Muestrea cada 0,5 s durante los segundos que se le pasen (si no,
`DURACION_POR_DEFECTO`) o hasta que exista el archivo `PARAR`, avisa en vivo de
toda racha de más de 2 s y al final resume la racha más larga por conexión. Solo
metadatos: pid, tipo de bloqueo y hora.

Uso, con las variables PG* del usuario de solo lectura cargadas en una
subshell (nunca se imprimen), mientras alguien envía un mensaje de prueba:

    (set -a; . ~/.mabel/prod-readonly.env; set +a; python scripts/muestrear_transacciones.py 600)

Validado el 2026-09-26 contra un Postgres local, con un rol temporal sin
privilegios como `readonly`: avisa de una transacción de 5 s y calla ante
una de 0,6 s.
"""

import asyncio
import os
import sys
import time
from pathlib import Path

import asyncpg

DURACION_POR_DEFECTO = 600.0
# Para cortar antes de tiempo: crear este archivo (`touch`).
PARAR = Path(os.environ.get("MUESTREO_PARAR", "/tmp/parar-muestreo"))
UMBRAL_S = 2.0

CONSULTA = """
SELECT DISTINCT l.pid
FROM pg_locks l
JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.locktype = 'virtualxid'
  AND l.granted
  AND a.usename IS NOT NULL
  AND a.usename <> current_user
  AND a.datname = current_database()
"""


async def main() -> None:
    duracion = float(sys.argv[1]) if len(sys.argv) > 1 else DURACION_POR_DEFECTO
    c = await asyncpg.connect(
        host=os.environ["PGHOST"],
        port=int(os.environ["PGPORT"]),
        user=os.environ["PGUSER"],
        password=os.environ["PGPASSWORD"],
        database=os.environ["PGDATABASE"],
        timeout=20,
    )
    try:
        await c.execute("SET default_transaction_read_only = on")
        inicio = time.monotonic()
        abiertas: dict[int, float] = {}
        rachas: dict[int, float] = {}
        avisadas: set[int] = set()
        muestras = 0
        print(f"muestreando {duracion:.0f} s; para antes con: touch {PARAR}", flush=True)
        while time.monotonic() - inicio < duracion and not PARAR.exists():
            ahora = time.monotonic()
            pids = {f["pid"] for f in await c.fetch(CONSULTA)}
            muestras += 1
            for pid in pids:
                abiertas.setdefault(pid, ahora)
                dura = ahora - abiertas[pid]
                rachas[pid] = max(rachas.get(pid, 0.0), dura)
                if dura > UMBRAL_S and pid not in avisadas:
                    avisadas.add(pid)
                    modos = sorted(
                        {
                            f"{f['locktype']}:{f['mode']}"
                            for f in await c.fetch("SELECT locktype, mode FROM pg_locks WHERE pid = $1", pid)
                        }
                    )
                    print(
                        f"[{time.strftime('%H:%M:%S')}] AVISO: la conexión {pid} lleva {dura:.1f} s "
                        f"en una transacción ({', '.join(modos)})",
                        flush=True,
                    )
            for pid in list(abiertas):
                if pid not in pids:
                    del abiertas[pid]
                    avisadas.discard(pid)
            if muestras % 120 == 0:
                print(
                    f"[{time.strftime('%H:%M:%S')}] {muestras} muestras; racha más larga hasta ahora: "
                    f"{max(rachas.values(), default=0.0):.1f} s",
                    flush=True,
                )
            await asyncio.sleep(max(0.0, 0.5 - (time.monotonic() - ahora)))
        print(f"fin: {muestras} muestras en {time.monotonic() - inicio:.0f} s", flush=True)
        if not rachas:
            print("ninguna conexión del backend estuvo dentro de una transacción en ninguna muestra", flush=True)
        for pid, dura in sorted(rachas.items(), key=lambda x: -x[1]):
            print(f"  conexión {pid}: racha más larga {dura:.1f} s", flush=True)
    finally:
        await c.close()


# Tras la guarda: importarlo no conecta a ninguna base (`tests/test_los_guiones_se_importan.py`).
if __name__ == "__main__":
    asyncio.run(main())
