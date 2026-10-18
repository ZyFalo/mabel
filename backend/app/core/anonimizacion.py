"""Los seudónimos de las exportaciones, en un solo sitio y con clave.

Qué arregla, y por qué no era un detalle
----------------------------------------
Hasta el 2026-09-21 esto era `sha256(str(valor))[:16]`, escrito cuatro veces
idénticas (`metrics_service`, `safety_events_service`, `reports_service` y
`audit_logs_router`). La intención era D-08: que los CSV no lleven
identificadores reales.

No lo conseguía. Un hash sin clave es **precalculable**, y el administrador
tiene por otro lado exactamente lo que hace falta para precalcularlo:
`GET /admin/users` le devuelve los UUID REALES de las cuentas junto al
`display_name` sin enmascarar, y está protegido por `require_admin`, la misma
guarda que las tres exportaciones. Así que no hay que romper el hash: basta
con hashear hacia delante los treinta identificadores que uno ya tiene y
construir la tabla inversa.

Medido contra la base de desarrollo el 2026-09-21: doce cuentas, doce hashes,
seis de seis eventos reidentificados en milisegundos. Y las cuatro
implementaciones producían el MISMO valor, así que la misma tabla cruzaba los
tres ficheros entre sí.

Lo que eso anulaba es D-29 entero. El administrador es operador técnico y no
debe ver quién está detrás de un evento de riesgo; el rol clínico sí, y cada
lectura suya queda auditada como `view_student_identity`. Con el hash viejo,
un administrador reconstruía persona ↔ evento de crisis, tipo y fecha sin
tocar ninguna ruta del rol clínico y sin dejar una sola línea en la bitácora.

Cómo se arregla
---------------
HMAC-SHA256 con una clave que solo vive en el despliegue. El seudónimo deja
de ser precalculable: quien tenga los UUID ya no puede generar la tabla,
porque le falta la clave. Y sigue siendo estable dentro de un mismo
despliegue, que es lo que el propósito legítimo necesitaba —poder cruzar
`user_id_hash` entre las pestañas de métricas para analizar el estudio sin
nombres—. Hasta el 2026-09-22 también con el CSV de eventos de seguridad; ya
no, ver «Espacios separados».

CONSECUENCIA QUE HAY QUE SABER: los CSV exportados ANTES de este cambio no se
cruzan con los de después. Son dos espacios de seudónimos distintos. Si el
análisis de la tesis ya usa exportaciones viejas, hay que volver a
descargarlas.

Espacios separados (R-1, 2026-09-22)
------------------------------------
La clave no bastaba. El CSV de la bitácora lleva el `id` de cada fila en
claro junto al seudónimo del actor, y `GET /admin/logs` devuelve esa misma
fila con el `actor_id` REAL: cruzando por `id`, el administrador obtenía la
tabla seudónimo ↔ UUID de todo estudiante que hubiera hecho algo. El CSV de
reportes hacía lo mismo, porque `GET /admin/reports` devuelve el
`reporter_id` completo. Y como todas las exportaciones compartían un único
espacio de seudónimos, esa tabla invertía también el `user_id_hash` del CSV
de eventos de seguridad: persona ↔ evento de crisis, otra vez.

La revisión de ese mismo día encontró dos tablas más, en las exportaciones
de investigación: la pestaña Estudio casa exacta con el CSV que el propio
administrador importa (correo, instrumento, fase, puntuación, fecha), y la
de Uso con el `last_session_at` que el listado de usuarios da de cada UUID.
(La pestaña Estudio y la importación se retiraron el 2026-10-18, cambio
`retiro-del-estudio`: queda la de Uso.)

La regla que lo cierra: **ninguna exportación que el administrador pueda
invertir comparte espacio con los eventos de seguridad**. La bitácora y los
reportes tienen cada uno el suyo; las pestañas de métricas se cruzan entre sí
en `INVESTIGACION`; y los eventos firman en `EVENTOS` —participante, sesión y
evento— en las dos exportaciones que los sacan: la de la cola de crisis y
Métricas → Seguridad. Lo que se pierde, por decisión del PO del 2026-09-22,
es cruzar los eventos de un participante con sus puntuaciones o sus
sesiones: es el precio de D-29.

`ambito` es obligatorio a propósito. El defecto consistía justo en que una
exportación nueva caía por defecto en el espacio de investigación; ahora
quien añada una tiene que decidir en cuál escribe.

Sobre la clave
--------------
`EXPORT_PSEUDONYM_KEY` si está puesta; si no, `JWT_SECRET`.

El respaldo existe para que nada se rompa hoy —ningún despliegue tiene aún la
variable nueva— pero la clave propia es la que hay que configurar, y por una
razón concreta: `JWT_SECRET` es un secreto de AUTENTICACIÓN con su propio
ciclo de rotación, y este proyecto tiene una rotación pendiente. El día que se
rote, TODOS los seudónimos cambian sin error, sin aviso y sin ninguna columna
que lo indique: el cruce entre el CSV de métricas y el de eventos deja de
casar en silencio, y nada distingue «este estudiante no tuvo eventos» de
«estos dos ficheros se exportaron con claves distintas». Lo mismo pasa entre
producción y pruebas, o en cualquier redespliegue que regenere el secreto.

Y hay una segunda razón: usar una misma clave para firmar sesiones y para
seudonimizar mezcla dos propósitos criptográficos, así que una debilidad
encontrada en cualquiera de los dos implicaría al otro.

La clave se comprueba EN CADA LLAMADA y no al importar: el cron de retención
importa `settings` sin necesitar JWT, y hacer que el import explote le
rompería el arranque por algo que no usa. Las exportaciones, además, la
validan ANTES de abrir el flujo de respuesta —ver `exigir_clave()`—, porque
fallar a mitad de un CSV ya enviado produce un fichero truncado con HTTP 200,
que es justo el silencio que este módulo quiere evitar.
"""

from __future__ import annotations

import hashlib
import hmac

from app.core.config import settings

# 16 caracteres hexadecimales, como antes: el formato de los CSV no cambia,
# solo deja de poder adivinarse. Con ~30 participantes, 64 bits de espacio
# sobran para que no haya colisiones.
_LONGITUD = 16

# Los espacios de seudónimos (ver «Espacios separados» arriba).
# `INVESTIGACION` es la cadena vacía a propósito: conserva el formato de
# antes, `HMAC(clave, valor)`, así que lo exportado para la tesis sigue
# cruzando con lo que se exporte después.
INVESTIGACION = ""
BITACORA = "bitacora"
REPORTES = "reportes"
EVENTOS = "eventos"


class ClaveDeAnonimizacionAusente(RuntimeError):
    """No hay clave con la que firmar los seudónimos.

    Se lanza en vez de degradar a un hash sin clave. Degradar en silencio
    devolvería exactamente el defecto que este módulo existe para cerrar, y
    nadie se enteraría hasta que alguien reidentificara a un estudiante.
    """


def _clave() -> str:
    """La clave del despliegue, con el respaldo documentado arriba."""
    return settings.EXPORT_PSEUDONYM_KEY or settings.JWT_SECRET


def exigir_clave() -> None:
    """Falla AHORA si no hay clave, antes de empezar a enviar nada.

    Las cuatro exportaciones la llaman antes de construir su
    `StreamingResponse`. Sin esto, la comprobación saltaría dentro del
    generador de filas —con las cabeceras ya enviadas y la fila de auditoría
    ya comprometida—, y el resultado sería un CSV que se corta a media
    descarga bajo un HTTP 200, con la bitácora registrando una exportación
    correcta. Un fichero truncado que parece bueno es peor que un error.
    """
    if not _clave():
        raise ClaveDeAnonimizacionAusente(
            "No hay clave con la que firmar los seudónimos de la exportación. "
            "Configura EXPORT_PSEUDONYM_KEY (o, en su defecto, JWT_SECRET) "
            "antes de exportar."
        )


def seudonimo(valor: object, *, ambito: str) -> str:
    """Identificador estable y NO precalculable para una exportación.

    `ambito` elige el espacio: el mismo valor da seudónimos distintos en
    `BITACORA`, `REPORTES`, `EVENTOS` e `INVESTIGACION`, y solo cruzan dentro
    del mismo.

    `None` devuelve cadena vacía, que es lo que los llamadores ya hacían con
    sus propias guardas (`_hash16(x) if x is not None else ""`). Antes,
    pasarle `None` sin guarda producía el hash del texto «None», un valor
    idéntico para todas las filas sin identificador: no era un seudónimo,
    era un grupo.
    """
    if valor is None:
        return ""
    clave = _clave()
    if not clave:
        raise ClaveDeAnonimizacionAusente(
            "No hay clave de seudonimización. Sin ella el seudónimo sería "
            "precalculable por cualquiera que tenga la lista de identificadores, "
            "que es justo lo que este módulo impide. Configura "
            "EXPORT_PSEUDONYM_KEY (o JWT_SECRET) antes de exportar."
        )
    mensaje = f"{ambito}:{valor}" if ambito else str(valor)
    return hmac.new(
        clave.encode("utf-8"),
        mensaje.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:_LONGITUD]
