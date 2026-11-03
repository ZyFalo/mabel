"""Mide cuánto tarda en llegar el primer texto visible de una respuesta.

Por qué existe (tarea 4.4 de `costura-del-proveedor`, 2026-09-26). La envoltura
de salida del chat (`ProveedorVigilado`) retiene los últimos
`VENTANA_DE_RETENCION` caracteres antes de soltarlos, para que el filtro de
identidad corte antes de que el estudiante vea la frase. Eso retrasa el primer
texto de cada respuesta. Esto lo mide en vez de suponerlo: un modelo falso
escribe a ritmo fijo, sin red ni base de datos, y se cronometra
`ChatService.send_message` hasta el primer evento `token` y hasta el cierre.
El retraso esperado es la ventana dividida por el ritmo del modelo.

Medir antes y después es correrlo con el código de cada commit: `--raiz` apunta
al `backend/` de otra copia (por ejemplo, un `git archive` del commit anterior
extraído en /tmp). Sin `--raiz`, mide esta copia.

Mide también el coste de CPU de las guardas por trozo, sin esperas, si el código
medido tiene la envoltura.

Uso, desde `backend/`:
    .venv/bin/python -m scripts.medir_primer_texto
    DATABASE_URL=postgresql+asyncpg://x@localhost/x .venv/bin/python -m scripts.medir_primer_texto \
        --raiz /tmp/antes/backend
"""

from __future__ import annotations

import argparse
import asyncio
import statistics
import sys
import time
import uuid
from pathlib import Path
from types import SimpleNamespace

# Una respuesta corriente de Mabel, de unos 600 caracteres. Sin frases de
# identidad ni repeticiones: no tiene que cortarse, solo llegar.
RESPUESTA = (
    "Llevas semanas durmiendo mal y eso desgasta mucho más de lo que parece. Lo que describes tiene que ver con "
    "cómo el cuerpo procesa el cansancio sostenido, y se puede trabajar acompañada. En Bienestar UMB hay apoyo "
    "psicológico, y si en algún momento aprieta, está la Línea 106.\n\n"
    "Mientras tanto, a veces ayuda bajar un poco la exigencia de la noche: acostarte a la misma hora, dejar el "
    "celular lejos un rato antes y no pelearte con el sueño si no llega. ¿Desde cuándo te viene pasando esto, y "
    "qué es lo primero que se te viene a la cabeza cuando no puedes dormir?"
)


class ModeloARitmo:
    """Escribe `RESPUESTA` en trozos de `tamano` caracteres, `ritmo` trozos por segundo."""

    model_name = "modelo-a-ritmo"

    def __init__(self, tamano: int, ritmo: float) -> None:
        self.tamano = tamano
        self.pausa = 1 / ritmo

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        for i in range(0, len(RESPUESTA), self.tamano):
            await asyncio.sleep(self.pausa)
            yield RESPUESTA[i : i + self.tamano]


class _Db:
    async def commit(self) -> None:
        pass


class _Sesiones:
    def __init__(self, sesion) -> None:
        self.sesion = sesion
        self.db = _Db()

    async def get_by_id(self, session_id, include_hidden: bool = False):
        return self.sesion


class _Preferencias:
    async def get_by_user_id(self, user_id):
        # Sin historial: el envío no escribe nada y no hace falta un repositorio de mensajes.
        return SimpleNamespace(save_history=False, checkin_enabled=True)


async def una_respuesta(chat_service, tamano: int, ritmo: float) -> tuple[float, float]:
    sesion = SimpleNamespace(
        id=uuid.uuid4(), user_id=uuid.uuid4(), ended_at=None, topic_hint="Medición", checkin_payload=None, meta=None
    )
    servicio = chat_service.ChatService(
        session_repo=_Sesiones(sesion),
        message_repo=None,
        preference_repo=_Preferencias(),
        llm=ModeloARitmo(tamano, ritmo),
        guardrails=None,
        # Sin motor: el motor por defecto del registro (`motores.py`), el fine-tune.
    )
    inicio = time.perf_counter()
    primero = None
    async for evento in servicio.send_message(sesion.id, sesion.user_id, "No he podido dormir bien"):
        # Desde A-1 el servicio emite modelos y el primer texto es el primer `TokenEvent`; un
        # árbol de antes (`--raiz`) emitía el texto del evento.
        es_texto = '"token"' in evento if isinstance(evento, str) else getattr(evento, "token", None) is not None
        if primero is None and es_texto:
            primero = time.perf_counter() - inicio
    return primero, time.perf_counter() - inicio


async def coste_de_las_guardas(tamano: int, vueltas: int) -> float | None:
    """Microsegundos de CPU por trozo que añade la envoltura, sin esperas."""
    try:
        from app.services.llm.vigilancia import ProveedorVigilado
    except ImportError:
        return None

    class SinEspera:
        model_name = "sin-espera"

        async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
            for i in range(0, len(RESPUESTA), tamano):
                yield RESPUESTA[i : i + tamano]

    trozos = len(range(0, len(RESPUESTA), tamano))
    inicio = time.perf_counter()
    for _ in range(vueltas):
        async for _trozo in ProveedorVigilado(SinEspera()).generate_stream(messages=[], system_prompt=""):
            pass
    return (time.perf_counter() - inicio) / (vueltas * trozos) * 1e6


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raiz", default="", help="backend/ de otra copia cuyo código se mide")
    ap.add_argument("--ritmos", default="15,30,50", help="trozos por segundo del modelo falso, separados por comas")
    ap.add_argument("--tamano", type=int, default=4, help="caracteres por trozo")
    ap.add_argument("--repeticiones", type=int, default=5)
    args = ap.parse_args()

    raiz = Path(args.raiz).resolve() if args.raiz else Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(raiz))
    from app.services import chat_service

    print(f"código medido: {raiz}")
    print(f"respuesta de {len(RESPUESTA)} caracteres en trozos de {args.tamano} · {args.repeticiones} repeticiones\n")
    print(f"{'ritmo':>14} {'primer texto (mediana)':>24} {'respuesta entera (mediana)':>28}")
    for ritmo in (float(r) for r in args.ritmos.split(",")):
        primeros, totales = [], []
        for _ in range(args.repeticiones):
            primero, total = await una_respuesta(chat_service, args.tamano, ritmo)
            primeros.append(primero)
            totales.append(total)
        print(f"{ritmo:>9.0f} tr/s {statistics.median(primeros):>20.3f} s {statistics.median(totales):>24.3f} s")
    coste = await coste_de_las_guardas(args.tamano, vueltas=200)
    if coste is not None:
        print(f"\ncoste de las guardas: {coste:.1f} µs de CPU por trozo")


if __name__ == "__main__":
    asyncio.run(main())
