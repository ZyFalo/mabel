"""De centinela de negocio a respuesta HTTP: la tabla de cada ruta y un solo traductor.

Los servicios lanzan `ValueError(<centinela>)` (`app/core/centinelas.py`) y la ruta decide qué código y
qué texto recibe el cliente. Antes cada ruta lo hacía a su manera —cadenas de `if "NOT_FOUND" in msg`
con la subcadena que le pareciera, y dos traductores idénticos para las conversaciones—; ahora cada ruta
declara su tabla `{centinela: (código, texto)}` y llama a `traducir_centinela`:

    except ValueError as e:
        traducir_centinela(e, SESIONES)
        raise

- El centinela se compara por **igualdad** con el texto de la excepción.
- Lo que la tabla no conoce **se relanza** (`raise` tras la llamada) y sale como un 500, que es lo que es: antes,
  tres rutas de conversaciones respondían un 403 «Acceso denegado» a cualquier `ValueError` que no reconocían, y
  un fallo propio se disfrazaba de falta de permisos.
- La tabla es la misma para todas las rutas que comparten un centinela, así que dos rutas no pueden contestar
  distinto ante el mismo fallo.

Los textos son los de siempre, con sus tildes (`tests/test_centinelas_de_error.py` los fija).
"""

from __future__ import annotations

from collections.abc import Mapping
from types import MappingProxyType

from fastapi import HTTPException

from app.core.centinelas import (
    ACCESS_DENIED,
    CANNOT_REPORT_OWN_MESSAGE,
    DUPLICATE_REPORT,
    MESSAGE_NOT_FOUND,
    SESSION_ENDED,
    SESSION_NOT_FOUND,
    TITLE_EMPTY,
)

Respuesta = tuple[int, str]
Tabla = Mapping[str, Respuesta]

# La conversación que no existe o es de otra persona: lo comparten el chat, la lectura de una conversación, el
# saludo, la valoración y el control de datos.
SESIONES: Tabla = MappingProxyType(
    {
        SESSION_NOT_FOUND: (404, "Sesión no encontrada"),
        ACCESS_DENIED: (403, "Acceso denegado"),
    }
)

# Escribir o cambiar algo en una conversación que ya terminó.
SESIONES_ABIERTAS: Tabla = MappingProxyType({**SESIONES, SESSION_ENDED: (409, "Sesión finalizada")})

# Cambiar el nombre, el cierre o el check-in de una conversación.
SESIONES_EDITABLES: Tabla = MappingProxyType(
    {**SESIONES_ABIERTAS, TITLE_EMPTY: (422, "El nombre no puede quedar vacío")}
)

# Reportar un mensaje.
REPORTES: Tabla = MappingProxyType(
    {
        MESSAGE_NOT_FOUND: (404, "Mensaje no encontrado"),
        ACCESS_DENIED: (403, "Acceso denegado"),
        CANNOT_REPORT_OWN_MESSAGE: (400, "Solo puedes reportar mensajes del asistente"),
        DUPLICATE_REPORT: (409, "Ya reportaste este mensaje"),
    }
)


def respuesta_del_centinela(error: ValueError, tabla: Tabla) -> Respuesta | None:
    """El `(código, texto)` de la tabla para este error, o `None` si no es uno de sus centinelas."""
    return tabla.get(str(error))


def traducir_centinela(error: ValueError, tabla: Tabla) -> None:
    """Lanza la `HTTPException` del centinela si la tabla lo conoce; si no, vuelve (la ruta relanza)."""
    respuesta = respuesta_del_centinela(error, tabla)
    if respuesta is not None:
        codigo, texto = respuesta
        raise HTTPException(status_code=codigo, detail=texto) from error
