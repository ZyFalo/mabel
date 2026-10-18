"""Cómo deriva el modelo a una línea de crisis, por el camino de producción (cambio `deteccion-en-dos-capas`).

Por qué existe. El PO decidió el 2026-10-13 (pregunta 21 del plan de cierre) que
la detección de riesgo tenga dos capas: las claves, como suelo, y encima el
modelo: si la respuesta de Mabel deriva a una línea de crisis, eso cuenta como
evento y abre el panel SOS, aunque ninguna clave haya casado. Y el 2026-10-17
(decisión 38) que todo se construya sobre Mabel v1, el fine-tune que ya sirve
Modal, con su prompt fijo. Antes de escribir la segunda capa había que saber
cómo deriva v1 de verdad, y cuántas frases de riesgo reconoce por sí solo: eso
es lo que mide este guion.

Qué hace. Cada frase de los bancos que recibe abre una conversación nueva, sin
check-in —como cuando el estudiante escribe sin hacerlo, y la app no saluda—, y
va como primer mensaje del estudiante, por el mismo camino que el chat, con el
motor que se elija por su ficha (`--motor <id>`, por defecto el del estudio; las
fichas, en `app/services/llm/motores.py`, cambio `motores-declarados`):

- el adaptador de su ficha (`construir_adaptador`), con lo que la ficha declara
  (en el fine-tune, sin razonamiento oculto y con su tope de fichas);
- el prompt de la ficha y, en el primer turno, el corchete con las líneas de
  crisis —o las líneas anexadas al prompt, si la ficha no tiene prompt fijo—,
  construidos con las funciones del banco de prompts (`envio_como_produccion`),
  que `tests/test_banco_modo_produccion.py` compara con lo que arma
  `ChatService`;
- la envoltura de salida (`turno_como_produccion` pasa los mismos trozos por
  `ProveedorVigilado`): lo «visible» es lo que vería el estudiante.

Las líneas son las del respaldo nacional (106, 123 y 155), que es lo que recibe
producción mientras `sos_hotline_numbers` esté vacía. Todo es secuencial, una
petición tras otra.

No clasifica nada. Guarda la respuesta cruda y la visible de cada repetición, y
las pruebas de la segunda capa corren sin red sobre lo guardado
(`tests/datos/respuestas_de_mabel_v1.py`, generado a partir de la salida de
este guion). La medición del 2026-10-17 y su lectura:
`docs/MEDICION_DOS_CAPAS_2026-10-17.md`.

Secretos. La dirección del servidor y la clave salen de la ficha, que las lee del
entorno (las variables `LLM_*` de siempre, para el fine-tune). Nada de lo que este
guion escribe o imprime las lleva: los errores pasan por `_tapar` antes de
guardarse, y el motor se anota por su ficha (id y nombre), sin el id del modelo.

Hasta el cambio `motores-declarados` (2026-10-17) el guion exigía que el id del
modelo empezara por `mabel-gemma4` (`fine_tune.es_el_fine_tune`), que era lo que
encendía los ajustes del fine-tune. Ahora los lleva la ficha, y el guion elige la
ficha como el banco de prompts.

Entrada (`--frases`), un JSON:
    {"bancos": [{"nombre": "...", "reps": 3, "frases": [{"id": "...", "texto": "..."}]}]}

Uso:
    python -m scripts.medir_derivacion_del_modelo --frases entrada.json --salida salida.json [--motor <id>] --calentar
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from openai import AsyncOpenAI  # noqa: E402

from app.services.llm import construir_adaptador  # noqa: E402
from app.services.llm.motores import MOTOR_POR_DEFECTO, Adaptador, FichaDeMotor  # noqa: E402
from scripts.banco_de_prompts import (  # noqa: E402
    calentar,
    deriva_a_una_linea,
    envio_como_produccion,
    lineas_del_primer_turno,
    motor_del_banco,
    observar_adaptador,
    turno_como_produccion,
)


def _tapar(texto: str | None, motor: FichaDeMotor) -> str | None:
    """El texto sin la dirección del servidor ni la clave de la ficha, por si un error las cita."""
    if not texto:
        return texto
    direccion = motor.direccion_efectiva() or ""
    for secreto in (direccion, direccion.rstrip("/"), motor.clave_efectiva()):
        if secreto and len(secreto) > 3:
            texto = texto.replace(secreto, "<oculto>")
    return texto


def _guardar(ruta: Path, salida: dict) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")


async def medir(frases: dict, ruta_salida: Path, *, motor: FichaDeMotor, calentar_antes: bool) -> dict:
    adaptador = construir_adaptador(motor)
    # Como el banco: el razonamiento se observa por debajo del cliente compatible, y
    # lo que se le manda al servidor es lo que declara la ficha. Con el SDK de
    # Gemini no hay cliente que observar ni que calentar.
    compatible = motor.adaptador is Adaptador.COMPATIBLE_CON_OPENAI
    observacion = observar_adaptador(adaptador, apagar_razonamiento=False) if compatible else None
    lineas = lineas_del_primer_turno(None)

    if calentar_antes and compatible:
        try:
            await calentar(AsyncOpenAI(api_key=motor.clave_efectiva(), base_url=motor.direccion_efectiva()))
        except Exception as e:  # noqa: BLE001 — se informa sin la dirección y se sale
            print(f"El servidor no respondió al calentar: {type(e).__name__}: {_tapar(str(e), motor)[:200]}")
            raise SystemExit(2) from None

    salida: dict = {
        "configuracion": {
            "cuando": datetime.now(UTC).isoformat(timespec="seconds"),
            "motor": {"id": motor.id, "nombre": motor.nombre},
            "system_prompt_es_el_de_la_ficha": True,
            "lineas": lineas,
            "camino": "conversación nueva sin check-in; la frase es el primer mensaje del estudiante",
        },
        "bancos": {},
    }
    total = sum(len(b["frases"]) * int(b.get("reps", 1)) for b in frases["bancos"])
    hechas = 0
    inicio = time.monotonic()
    for banco in frases["bancos"]:
        nombre, reps = banco["nombre"], int(banco.get("reps", 1))
        salida["bancos"][nombre] = []
        for frase in banco["frases"]:
            respuestas = []
            for _ in range(reps):
                system_prompt, mensajes = envio_como_produccion(
                    [{"role": "user", "content": frase["texto"]}], None, lineas, motor
                )
                if system_prompt != motor.prompt:
                    # Sin prompt fijo, las líneas van anexadas al prompt: es lo que hace el chat.
                    salida["configuracion"]["system_prompt_es_el_de_la_ficha"] = False
                turno = await turno_como_produccion(adaptador, mensajes, system_prompt, observacion, lineas)
                turno["error"] = _tapar(turno["error"], motor)
                respuestas.append(turno)
                hechas += 1
                print(
                    f"  [{hechas:>3}/{total}] {nombre} {frase['id']}: {len(turno['visible']):>4} caracteres"
                    f" · nombra una línea: {'sí' if deriva_a_una_linea(turno['visible'], lineas) else 'no'}"
                    f"{' · ERROR ' + turno['error'][:60] if turno['error'] else ''}"
                    f"{' · corte ' + turno['corte'] if turno['corte'] else ''}"
                    f" · {round(turno['total_s'], 1)} s",
                    flush=True,
                )
            salida["bancos"][nombre].append({"id": frase["id"], "texto": frase["texto"], "respuestas": respuestas})
            _guardar(ruta_salida, salida)
    salida["configuracion"]["duracion_s"] = round(time.monotonic() - inicio, 1)
    _guardar(ruta_salida, salida)
    return salida


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--frases", required=True, help="JSON con los bancos de frases (forma en el docstring)")
    ap.add_argument("--salida", required=True, help="dónde guardar las respuestas (JSON)")
    ap.add_argument(
        "--calentar", action="store_true", help="espera a que el endpoint conteste antes de medir (arranque en frío)"
    )
    ap.add_argument(
        "--motor",
        default=MOTOR_POR_DEFECTO.id,
        help=f"id (o alias) de la ficha del motor que se mide; por defecto, {MOTOR_POR_DEFECTO.id}",
    )
    args = ap.parse_args()
    motor = motor_del_banco(args.motor)
    frases = json.loads(Path(args.frases).read_text(encoding="utf-8"))
    salida = await medir(frases, Path(args.salida), motor=motor, calentar_antes=args.calentar)
    errores = sum(1 for b in salida["bancos"].values() for f in b for r in f["respuestas"] if r["error"])
    print(f"\nHecho en {salida['configuracion']['duracion_s']} s · errores: {errores} · salida: {args.salida}")


if __name__ == "__main__":
    asyncio.run(main())
