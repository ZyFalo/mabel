"""Límites de intentos (R-4 de la auditoría del 2026-09-20), en memoria.

Qué frenan
----------
- **El inicio de sesión**: 10 fallos por cuenta cada 15 minutos. Los correos
  institucionales son predecibles (nombre.apellido@academia…), así que sin
  límite se podían probar contraseñas contra una cuenta sin fin.
- **La recuperación de contraseña**: 5 por cuenta cada hora. Cada una envía
  un correo real.
- **Las llamadas al modelo**: 20 por minuto y 300 al día por estudiante,
  sumando mensajes y saludos. Sin tope, una sola cuenta podía gastar el
  presupuesto del modelo y dejar sin servicio a las demás.

Los umbrales los decidió el PO el 2026-09-23 sobre el uso real medido en
producción: el máximo de una persona fue 15 mensajes en un minuto y 51 en un
día, 9 fallos seguidos contra una misma cuenta y 3 recuperaciones en una
hora. Quedan holgados sobre eso.

Por cuenta, y no por IP
-----------------------
El backend no ve la IP del estudiante, sino la del proxy: delante están
Cloudflare y Railway, y todas las IP de la bitácora caen en 100.64.0.0/10.
Un límite por IP agruparía a desconocidos. El PO decidió no cambiar eso
(2026-09-23).

La clave de una cuenta es el correo tal como llega, ya normalizado por el
esquema, exista la cuenta o no: el límite se comporta igual en los dos casos
y no revela qué correos están registrados.

En memoria
----------
Producción corre UN proceso de uvicorn (ver el Dockerfile), así que un
contador en memoria ve todas las peticiones. Se reinicia con cada despliegue,
lo que como mucho le devuelve el margen a quien estaba bloqueado. Si algún
día hay más de un proceso o de una réplica, cada uno contará por su lado y el
límite real se multiplicará: entonces habrá que llevarlo a la base.

Sin cerrojos, pero con una regla para quien los usa: comprobar (`espera`) y
anotar (`anotar`) SIN un `await` de por medio. Los métodos de aquí no esperan
a nada, así que ese par es atómico en el bucle de eventos. Si se anota al
volver de la base —cuando ya se sabe que falló—, cien peticiones en paralelo
pasan todas la comprobación con el contador a cero. Por eso el inicio de
sesión anota ANTES de mirar la contraseña y borra la cuenta si acierta.

Lo que el límite NO evita: que alguien bloquee a propósito una cuenta ajena
tecleando mal su contraseña diez veces cada cuarto de hora. Es el precio de
limitar por cuenta sin ver la IP. Lo mitiga que recuperar la contraseña
desbloquee la cuenta, y un redespliegue vacía todos los contadores.

Los mensajes con señales de riesgo no pasan por aquí: pasan siempre y no
cuentan (decisión del PO, 2026-09-23; ver `session_router.send_message`).
"""

from __future__ import annotations

import math
import time
from collections import deque
from collections.abc import Callable
from datetime import timedelta

from fastapi import HTTPException, status

# A partir de cuántas claves distintas se barre lo caducado, y cada cuánto
# como mucho. Cada correo tecleado es una clave, y quien prueba correos al
# azar las acumula. Barrer es recorrerlas todas: hacerlo en cada anotación,
# con miles vivas, bloqueaba el único proceso para todo el mundo.
_BARRIDO = 10_000
_BARRIDO_CADA = 60.0
# Tope duro: por encima se olvida la clave más antigua. Así un aluvión de
# correos inventados no agota la memoria; a cambio, puede borrar el contador
# de una cuenta, pero cada clave que lo empuja cuesta una petición.
_MAXIMO_DE_CLAVES = 50_000


class Limite:
    """Como mucho `maximo` eventos por clave dentro de una ventana deslizante."""

    def __init__(self, maximo: int, ventana: timedelta, *, reloj: Callable[[], float] = time.monotonic) -> None:
        self.maximo = maximo
        self.ventana = ventana.total_seconds()
        self._reloj = reloj
        self._eventos: dict[str, deque[float]] = {}
        self._ultimo_barrido = float("-inf")

    def _vigentes(self, clave: str, ahora: float) -> deque[float] | None:
        cola = self._eventos.get(clave)
        if cola is None:
            return None
        while cola and cola[0] <= ahora - self.ventana:
            cola.popleft()
        if not cola:
            del self._eventos[clave]
            return None
        return cola

    def espera(self, clave: str) -> int | None:
        """Segundos hasta poder volver a intentarlo, o `None` si ya se puede."""
        ahora = self._reloj()
        cola = self._vigentes(clave, ahora)
        if cola is None or len(cola) < self.maximo:
            return None
        return max(1, math.ceil(cola[0] + self.ventana - ahora))

    def anotar(self, clave: str) -> None:
        ahora = self._reloj()
        if len(self._eventos) >= _BARRIDO and ahora - self._ultimo_barrido >= _BARRIDO_CADA:
            self._ultimo_barrido = ahora
            for otra in list(self._eventos):
                self._vigentes(otra, ahora)
        if clave not in self._eventos and len(self._eventos) >= _MAXIMO_DE_CLAVES:
            # El diccionario conserva el orden de inserción: la primera es la
            # clave que lleva más tiempo dentro.
            del self._eventos[next(iter(self._eventos))]
        self._eventos.setdefault(clave, deque()).append(ahora)

    def olvidar(self, clave: str) -> None:
        """Borra la cuenta de una clave: un inicio de sesión correcto la limpia."""
        self._eventos.pop(clave, None)

    def vaciar(self) -> None:
        """Olvida todo. Para las pruebas."""
        self._eventos.clear()


FALLOS_DE_INICIO = Limite(10, timedelta(minutes=15))
RECUPERACIONES = Limite(5, timedelta(hours=1))
LLAMADAS_POR_MINUTO = Limite(20, timedelta(minutes=1))
LLAMADAS_POR_DIA = Limite(300, timedelta(days=1))

TODOS = (FALLOS_DE_INICIO, RECUPERACIONES, LLAMADAS_POR_MINUTO, LLAMADAS_POR_DIA)


def cuanto(segundos: int) -> str:
    """`45` → «45 segundos»; `61` → «2 minutos»; `3601` → «2 horas». Siempre hacia arriba."""
    if segundos < 60:
        return "1 segundo" if segundos == 1 else f"{segundos} segundos"
    minutos = math.ceil(segundos / 60)
    if minutos < 60:
        return "1 minuto" if minutos == 1 else f"{minutos} minutos"
    horas = math.ceil(minutos / 60)
    return "1 hora" if horas == 1 else f"{horas} horas"


def demasiados(mensaje: str, segundos: int) -> HTTPException:
    """Un 429 con el mensaje en español y `Retry-After`."""
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=mensaje,
        headers={"Retry-After": str(segundos)},
    )


# El recordatorio del botón SOS, un solo texto (B4 del plan de cierre, cambio
# `deteccion-en-dos-capas`). Lo llevan los avisos que dejan al estudiante sin
# Mabel: el del límite de mensajes, aquí, y desde el 2026-10-17 todos los que
# cierran un turno sin respuesta (`chat_service._cierre_sin_respuesta`). El
# cliente lleva el mismo texto para cuando se corta la conexión
# (`frontend/src/constants/recordatorioDelSos.ts`), y
# `tests/test_recordatorio_del_sos.py` compara los dos.
RECORDATORIO_DEL_SOS = "Si necesitas ayuda ahora mismo, pulsa el botón SOS."


def comprobar_llamada_al_modelo(usuario_id: object) -> None:
    """Frena y anota una llamada al modelo: un mensaje o un saludo.

    El aviso recuerda el botón SOS a propósito: quien escribe muy seguido en
    una aplicación de bienestar puede estar pasándolo mal, y un límite no
    puede dejarlo sin salida.
    """
    clave = str(usuario_id)
    if (segundos := LLAMADAS_POR_DIA.espera(clave)) is not None:
        raise demasiados(
            f"Llegaste al límite de mensajes de hoy. Podrás seguir en {cuanto(segundos)}. {RECORDATORIO_DEL_SOS}",
            segundos,
        )
    if (segundos := LLAMADAS_POR_MINUTO.espera(clave)) is not None:
        raise demasiados(
            f"Estás escribiendo muy seguido. Espera {cuanto(segundos)} y vuelve a intentarlo. {RECORDATORIO_DEL_SOS}",
            segundos,
        )
    LLAMADAS_POR_MINUTO.anotar(clave)
    LLAMADAS_POR_DIA.anotar(clave)
