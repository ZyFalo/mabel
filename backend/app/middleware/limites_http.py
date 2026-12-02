"""El 429 de los límites de intentos (R-4): lo que se le dice a quien queda frenado.

Los límites viven en `app/core/limites.py`, sin nada de HTTP. Aquí se traduce un
freno a la respuesta: un 429 con el mensaje en español de cada camino y
`Retry-After` en segundos. Hasta el 2026-11-03 esto estaba en `core/`, el único
módulo del núcleo que importaba FastAPI (ARQ2-04b, cambio
`capas-y-transacciones`).

Los textos son los que decidió el PO el 2026-09-23, y
`tests/test_limites_de_intentos.py::TestElContratoDelFreno` los fija tal cual:
cambiar uno es cambiar lo que lee quien está bloqueado.
"""

from __future__ import annotations

import math

from fastapi import HTTPException, status

from app.core.limites import RECORDATORIO_DEL_SOS, admitir_llamada_al_modelo


def cuanto(segundos: int) -> str:
    """`45` → «45 segundos»; `61` → «2 minutos»; `3601` → «2 horas». Siempre hacia arriba.

    Decir «1 minuto» cuando faltan 61 segundos haría fallar el siguiente intento
    de quien obedece.
    """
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


def demasiados_inicios(segundos: int) -> HTTPException:
    """El inicio de sesión frenado: manda a recuperar la contraseña, que desbloquea la cuenta."""
    return demasiados(
        f"Demasiados intentos fallidos con este correo. Espera {cuanto(segundos)} o usa «¿Olvidaste tu contraseña?».",
        segundos,
    )


def demasiadas_recuperaciones(segundos: int) -> HTTPException:
    """La recuperación frenada: cada una envía un correo real.

    Empieza con la frase que cita el Manual de Usuario (§1.4), por decisión del
    equipo de desarrollo (2026-12-02), y sigue diciendo cuánto falta: el
    cliente muestra solo `detail` y no lee `Retry-After`, y el bloqueo puede
    durar una hora.
    """
    return demasiados(
        f"Espera un poco antes de pedir otro enlace. Podrás pedir uno nuevo en {cuanto(segundos)}; "
        "revisa también la carpeta de spam.",
        segundos,
    )


def demasiados_cambios_de_contrasena(segundos: int) -> HTTPException:
    """El cambio de contraseña frenado: comparte el límite del inicio de sesión."""
    return demasiados(
        f"Demasiados intentos con tu contraseña actual. Espera {cuanto(segundos)} o pulsa «¿No la recuerdas?».",
        segundos,
    )


def comprobar_llamada_al_modelo(usuario_id: object) -> None:
    """Admite una llamada al modelo (un mensaje o un saludo) o levanta su 429.

    El aviso recuerda el botón SOS a propósito: quien escribe muy seguido en una
    aplicación de bienestar puede estar pasándolo mal, y un límite no puede
    dejarlo sin salida.
    """
    frenada = admitir_llamada_al_modelo(usuario_id)
    if frenada is None:
        return
    limite, segundos = frenada
    if limite == "dia":
        raise demasiados(
            f"Llegaste al límite de mensajes de hoy. Podrás seguir en {cuanto(segundos)}. {RECORDATORIO_DEL_SOS}",
            segundos,
        )
    raise demasiados(
        f"Estás escribiendo muy seguido. Espera {cuanto(segundos)} y vuelve a intentarlo. {RECORDATORIO_DEL_SOS}",
        segundos,
    )
