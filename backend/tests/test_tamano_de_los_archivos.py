"""Ningún archivo del servidor crece sin que se vea (A-7, cambio `archivos-grandes`).

Qué protege. La auditoría del 2026-09-20 midió `chat_service.py` en 1 017 líneas; el
24 tenía 1 242, el 27 tenía 1 499 y el 2026-11-03, 1 918. Un archivo grande no se
rompe un día: crece una línea a la vez, cada cambio con su buena razón, y ninguna
revisión ve la línea que lo hace imposible de leer. El corazón del chat, con las
guardas de seguridad del estudiante, era el que más crecía.

El trinquete, el mismo del cliente (`frontend/src/test/tamano-de-los-archivos.test.ts`):
pasar de 600 líneas exige una entrada en `TECHOS`, con su techo y su motivo, y un
archivo de la tabla no puede superar el suyo. Subir un techo es una decisión que se
toma en el mismo commit que hace crecer el archivo, y queda escrita. Una entrada que
sobra (el archivo ya no existe o bajó de 600) tiene que salir de la tabla: así la tabla
solo guarda deuda viva. Y un techo holgado deja crecer el archivo sin que nadie lo vea:
no puede estar más de 20 líneas por encima de lo que el archivo mide.

Cuenta como `wc -l` (los saltos de línea) los `.py` de `backend/app`.
"""

from __future__ import annotations

from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

UMBRAL = 600
HOLGURA = 20

# Los archivos que pasan de 600 líneas, con su techo y por qué.
# Un techo solo baja; subirlo se hace en el commit que lo necesita, diciendo por qué.
TECHOS: dict[str, tuple[int, str]] = {
    "services/chat_service.py": (
        1086,
        "La orquestación del turno (enviar y reintentar, con el prefiltro, la envoltura, el posfiltro, la "
        "segunda capa, el guardado y el cierre), del saludo y del título comparte el estado del turno; partir "
        "`send_message` en fases las obligaría a pasarse media docena de valores (decisión 15 de "
        "`archivos-grandes`). Ya salieron el ciclo de vida y las funciones puras (1 918 a 1 086).",
    ),
    "services/admin/metrics_service.py": (
        1111,
        "Las cinco superficies de Métricas y su exportación en una clase; se parte en este mismo cambio "
        "(tarea 3.5 de `archivos-grandes`).",
    ),
    "services/admin/users_service.py": (
        1107,
        "El listado, la ficha, las acciones sobre la cuenta y los roles en una clase; se parte en este mismo "
        "cambio (tarea 3.7 de `archivos-grandes`).",
    ),
    "services/llm/vigilancia.py": (
        906,
        "La envoltura de las guardas de salida (freno de bucles, identidad, números y lectura tras el corte) "
        "comparte el estado del stream; fuera de la lista de este cambio, el trinquete impide que crezca.",
    ),
    "services/telefonos.py": (
        788,
        "La lectura de teléfonos de la guarda de números y de la segunda capa (decisión 55), con sus reglas y "
        "su ventana; fuera de la lista de este cambio, el trinquete impide que crezca.",
    ),
    "services/admin/config_service.py": (
        759,
        "Los valores de `system_config` que edita el panel, con su validación, y el estado del sistema; fuera "
        "de la lista de este cambio, el trinquete impide que crezca.",
    ),
    "schemas/admin.py": (
        654,
        "Los contratos de las respuestas del panel (⑨), un modelo por respuesta; fuera de la lista de este "
        "cambio, el trinquete impide que crezca.",
    ),
}


def _lineas(ruta: Path) -> int:
    return ruta.read_text(encoding="utf-8").count("\n")


def _tamanos() -> dict[str, int]:
    return {ruta.relative_to(APP).as_posix(): _lineas(ruta) for ruta in sorted(APP.rglob("*.py"))}


def test_la_lectura_del_codigo_funciona():
    # Si la búsqueda se rompiera en silencio, «nadie pasa del umbral» sería una mentira.
    tamanos = _tamanos()
    assert len(tamanos) > 100
    assert tamanos.get("main.py", 0) > 100


def test_ningun_archivo_supera_su_techo():
    tamanos = _tamanos()
    pasados = [
        f"{archivo} tiene {tamanos[archivo]} líneas y su techo es {techo}"
        for archivo, (techo, _) in TECHOS.items()
        if tamanos.get(archivo, 0) > techo
    ]
    assert not pasados, (
        "Un archivo con techo no crece. Si hay un motivo, se sube el techo en el mismo commit y se escribe "
        "por qué; si no, parte lo nuevo en otro módulo:\n" + "\n".join(pasados)
    )


def test_ningun_archivo_sin_techo_pasa_del_umbral():
    sin_techo = [f"{archivo} ({n} líneas)" for archivo, n in _tamanos().items() if n > UMBRAL and archivo not in TECHOS]
    assert not sin_techo, (
        f"Pasan de {UMBRAL} líneas sin una entrada en TECHOS. Lo normal es partirlos por responsabilidades; "
        "si no se puede, se añade su techo con el motivo:\n" + "\n".join(sin_techo)
    )


def test_la_tabla_no_guarda_techos_de_mas():
    tamanos = _tamanos()
    sobran = [archivo for archivo in TECHOS if tamanos.get(archivo, 0) <= UMBRAL]
    assert not sobran, f"No existen o ya no pasan de {UMBRAL} líneas: se retiran de TECHOS: {sobran}"


def test_cada_techo_dice_por_que_y_no_esta_por_encima_de_lo_que_el_archivo_mide():
    tamanos = _tamanos()
    errores = []
    for archivo, (techo, motivo) in TECHOS.items():
        if len(motivo.strip()) <= 20:
            errores.append(f"{archivo}: falta el motivo")
        if techo - tamanos.get(archivo, 0) > HOLGURA:
            errores.append(
                f"{archivo}: el techo ({techo}) está más de {HOLGURA} líneas por encima de su tamaño "
                f"({tamanos.get(archivo, 0)}); bájalo"
            )
    assert not errores, "\n".join(errores)
