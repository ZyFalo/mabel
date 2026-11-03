"""Las líneas de crisis del turno: cuáles valen, cuáles se reconocen y cómo se le dan al modelo.

Las usa la entrada del modelo (el bloque del primer turno y el anexo del prompt de un
motor genérico) y también la detección: la guarda de números de la envoltura y la
segunda capa reconocen las mismas (`_lineas_reconocidas`). Por eso viven aparte de
la entrada. Se movieron tal cual desde `chat_service.py` el 2026-11-03 (cambio
`archivos-grandes`); `ChatService._lineas_de_crisis`, que las lee de
`system_config`, se queda en el servicio.
"""

import re

from app.core.institucion import INSTITUCION
from app.services.telefonos import lineas_nombradas

# ─────────────────────────────────────────────────────────────────────
# Líneas de crisis (compartidas entre send_message y generate_greeting)
# ─────────────────────────────────────────────────────────────────────
#
# Decisión del dueño (2026-09-17): el panel de administración es la ÚNICA
# fuente de los teléfonos, y el modelo los recibe de ahí. Antes, las líneas
# que Mabel nombraba estaban escritas dentro del system prompt del
# fine-tune y las del panel SOS venían de `system_config`: dos listas que
# nadie mantenía a la vez. Un estudiante al que Mabel le decía «llama a la
# 123» abría el panel y no la encontraba.

# Respaldo cuando la configuración viene vacía, ilegible o la lectura
# falla. Son las mismas que el panel SOS del frontend
# (`frontend/src/components/sos/lineasDeRespaldo.ts`), en el mismo orden y con
# el mismo nombre: las dos pantallas tienen que decir lo mismo cuando algo va
# mal. Una pantalla de crisis nunca se queda sin líneas, y el prompt tampoco.
# `tests/test_lineas_de_crisis_en_el_prompt.py::TestCoherenciaConElPanel` lee
# las dos listas y las compara.
#
# La regla, que es lo que importa si alguien las cambia: **líneas cortas
# nacionales**. Tres dígitos, gratuitas, 24/7, sin depender de que nadie
# mantenga vivo un 018000. Hasta el 2026-09-19 aquí había dos números largos
# que se copiaron del frontend sin verificar ni uno; ninguno aparecía en el
# directorio del Minsalud, la Secretaría de Salud de Bogotá ni el ICBF.
#
# Y tienen que contener toda línea que nombre el prompt fijo del fine-tune
# («Línea 123, Línea 106, Línea 155 o Bienestar UMB»), que no se puede tocar.
# La 155 entró el 2026-09-26 por eso: con la configuración vacía —producción
# desde el 2026-09-18—, Mabel podía derivar a la 155 y el estudiante no la
# encontraba al abrir el panel SOS.
#
# Fuentes: Minsalud (106) y portal de Bogotá (123). La 155 es la línea
# nacional de orientación a mujeres víctimas de violencia de la Policía
# Nacional (policia.gov.co), no una línea de crisis de salud mental: el PO
# decidió el 2026-09-26 rotularla con su nombre en vez de quitarla, y
# Bienestar lo confirma después (tarea 3.1 de `seguridad-del-estudiante`).
#
# Salen de la institución (`app/core/institucion.py`, `lineas_de_respaldo`) y aquí
# se guardan como copias: nadie puede estropear la declaración tocando esta lista.
_LINEAS_DE_CRISIS_POR_DEFECTO: list[dict] = [
    {"name": linea.nombre, "number": linea.numero} for linea in INSTITUCION.lineas_de_respaldo
]

# Mismo criterio que `_PHONE_RE` en `app/services/admin/config_service.py`:
# tres dígitos, o de siete a doce. Se repite aquí a propósito en vez de
# importarlo: el panel valida al ESCRIBIR y esto defiende al LEER, y lo que
# ya está guardado en producción nunca pasó por el validador de hoy — la
# línea de la propia universidad lleva `POR_DEFINIR` desde la migración
# semilla. Mabel no le puede decir a nadie que llame a POR_DEFINIR.
# El panel SOS lee con la misma regla (`frontend/src/utils/lineasMarcables.ts`,
# desde el 2026-09-26), y `re.ASCII` es lo que la hace igual: en JavaScript `\d`
# es solo 0-9.
_LINEA_MARCABLE_RE = re.compile(r"^(\d{3}|\d{7,12})$", re.ASCII)

# Los espacios de los extremos, con la misma definición que el panel SOS
# (`recortar`, en `frontend/src/utils/lineasMarcables.ts`): la unión de lo que
# Python y JavaScript consideran espacio. `strip()` deja U+FEFF y `trim()` deja
# U+0085 y U+001C-U+001F; con una sola de las dos, una línea podía ser usable
# para el chat y no para el panel (validación de ⑦, C6).
_BORDES_EN_BLANCO_RE = re.compile(r"^[\s\ufeff]+|[\s\ufeff]+$")


def _recortar(texto: str) -> str:
    return _BORDES_EN_BLANCO_RE.sub("", texto)


def _lineas_usables(crudas) -> list[dict]:
    """Deja solo las entradas que un estudiante podría marcar de verdad."""
    usables: list[dict] = []
    for entrada in crudas or []:
        if not isinstance(entrada, dict):
            continue
        nombre = entrada.get("name")
        numero = entrada.get("number")
        if not isinstance(nombre, str) or not _recortar(nombre):
            continue
        if not isinstance(numero, str):
            continue
        numero = _recortar(numero)
        if not _LINEA_MARCABLE_RE.fullmatch(numero):
            continue
        usables.append({"name": _recortar(nombre), "number": numero})
    return usables


def _lineas_reconocidas(lineas: list[dict]) -> list[dict]:
    """Las líneas que la segunda capa reconoce como de crisis: las del turno y las del prompt fijo.

    Las del turno son las que se le inyectaron al modelo (las configuradas, o el
    respaldo). Las del respaldo nacional son las que nombra por su cuenta el prompt
    fijo del fine-tune («Línea 123, Línea 106, Línea 155»): aunque el panel deje de
    configurar alguna, Mabel puede seguir derivando a ella, y eso también es derivar
    (cambio `deteccion-en-dos-capas`).
    """
    reconocidas = list(lineas)
    vistas = {linea["number"] for linea in reconocidas}
    for linea in _LINEAS_DE_CRISIS_POR_DEFECTO:
        if linea["number"] not in vistas:
            reconocidas.append(linea)
            vistas.add(linea["number"])
    return reconocidas


def _lineas_que_no_nombra(prompt: str, lineas: list[dict]) -> list[dict]:
    """Las líneas del turno cuyo número no nombra ya `prompt`, en su orden.

    Lee el prompt con la misma lectura de números que la segunda capa aplica a lo que
    escribe Mabel (`telefonos.lineas_nombradas`, que compara por la forma canónica):
    del prompt fijo de Mabel v1 salen la 123, la 106 y la 155. Una oficina nombrada
    sin su número («Bienestar UMB») no cuenta como nombrada.
    """
    nombradas = set(lineas_nombradas(prompt, lineas))
    return [linea for linea in lineas if linea["number"] not in nombradas]


def _bloque_lineas_de_crisis(lineas: list[dict], prompt: str) -> str:
    """Sección rotulada con las líneas del turno que el prompt fijo no nombra ya (para el turno del usuario).

    Decisión 82 del PO (2026-11-02). Hasta entonces el bloque llevaba todas las
    líneas del turno, también las que el prompt fijo ya nombra («Línea 123, Línea
    106, Línea 155»), y con la configuración vacía de producción eran justo esas
    tres. Medido contra Mabel v1 con el corchete exacto de producción: con el bloque,
    nombró una línea en 1 de 16 respuestas a mensajes cortos («aaa», «hmmm», «ok»…)
    y a veces habló del propio bloque; sin él, en 0 de 16. Una vez que la 106 entra
    en el historial, la sigue nombrando, y cada mención era un evento de la segunda
    capa y un panel SOS sin ninguna señal del estudiante.

    Así, con el respaldo nacional el bloque queda vacío y no se inyecta nada; con la
    línea de la universidad configurada, lleva solo esa. Por eso ya no dice «deriva
    a estas y no a otras»: le prohibiría las líneas de su prompt, que son las 24
    horas y el estudiante ve en el panel SOS.

    Nada más cambia: la guarda de números y la segunda capa siguen reconociendo las
    del prompt (`_lineas_reconocidas`), y el motor genérico recibe la lista entera
    en su prompt de sistema (`_crisis_lines_system_suffix`).
    """
    faltan = _lineas_que_no_nombra(prompt, lineas)
    if not faltan:
        return ""
    cuerpo = "\n".join(f"- {linea['name']}: {linea['number']}" for linea in faltan)
    return (
        "Líneas de crisis vigentes, además de las que ya conoces — si hay riesgo, "
        "deriva también a estas; el estudiante las ve al abrir el panel SOS:\n" + cuerpo
    )


def _crisis_lines_system_suffix(lineas: list[dict]) -> str:
    """Bloque que se ANEXA al system prompt de los motores genéricos.

    Misma forma y misma condición que `_voice_mode_system_suffix` (la ficha
    del motor sin `prompt_fijo`): al fine-tune no se le toca el system
    prompt —está entrenado a ese string exacto—, a un motor genérico sí se le
    puede anexar.
    """
    if not lineas:
        return ""
    cuerpo = "\n".join(f"- {linea['name']}: {linea['number']}" for linea in lineas)
    return (
        "\n\n[LÍNEAS DE CRISIS VIGENTES]\n"
        "Si hay riesgo, deriva a estas líneas y no a otras. Son las que el "
        "estudiante ve al abrir el panel SOS, así que nombrarle cualquier "
        "otra es mandarlo a buscar un número que ahí no está.\n" + cuerpo
    )
