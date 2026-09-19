"""Envío de correo saliente contra la API de Resend.

Por qué httpx y no el SDK oficial de Resend
-------------------------------------------
El `send_async` del SDK está construido sobre httpx y exige instalar el
extra `resend[async]`, así que httpx entra en el proyecto de cualquier
forma. Lo que decide es otra cosa: el SDK guarda la clave en un **global de
módulo** (`resend.api_key`). Eso obliga a parchear estado global en cada
prueba y pelea con la inyección de dependencias que usa todo el backend.
Con httpx el cliente se inyecta, y la suite lo sustituye por un
`MockTransport` — sin red, sin globales, igual que el resto de baterías
prueban sin base de datos.

La superficie que necesitamos es un POST. No hay abstracción que ahorrar.

Garantía de diseño: **esto nunca rompe el flujo que lo llama.**
Un fallo de correo no puede costarle a un estudiante su petición de
recuperación, ni convertir un registro en un 500. `send()` devuelve el id
del correo o `None`, y jamás levanta.

Seguridad: el cuerpo del correo lleva el token de recuperación en claro.
Por eso aquí **no se registra nunca** ni el HTML, ni el texto, ni la URL.
Quien tenga acceso a los logs no puede tomar la cuenta de nadie.
"""

from __future__ import annotations

import logging

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

RESEND_API_URL = "https://api.resend.com/emails"


def _enmascarar(email: str) -> str:
    """`ana.perez@academia.umb.edu.co` → `an…@academia.umb.edu.co`.

    Los logs sirven para saber si el envío salió, no para reconstruir quién
    pidió recuperar su contraseña. El dominio se conserva porque es lo
    único con valor operativo (distinguir un rebote institucional de uno
    externo); la parte local, no.
    """
    local, _, dominio = email.partition("@")
    if not dominio:
        return "«dirección sin dominio»"
    visible = local[:2] if len(local) > 2 else local[:1]
    return f"{visible}…@{dominio}"


class EmailService:
    """Cliente mínimo de Resend.

    `client` se inyecta para las pruebas. En producción se crea uno por
    petición: el volumen es de decenas de correos en todo el piloto, así
    que un cliente compartido con su pool no compra nada y sí añade un
    ciclo de vida que mantener.
    """

    def __init__(
        self,
        *,
        client: httpx.AsyncClient | None = None,
        api_key: str | None = None,
        sender: str | None = None,
        reply_to: str | None = None,
        timeout_ms: int | None = None,
    ) -> None:
        self._client = client
        self.api_key = settings.RESEND_API_KEY if api_key is None else api_key
        self.sender = settings.EMAIL_FROM if sender is None else sender
        self.reply_to = settings.EMAIL_REPLY_TO if reply_to is None else reply_to
        self.timeout_s = (settings.EMAIL_TIMEOUT_MS if timeout_ms is None else timeout_ms) / 1000

    @property
    def enabled(self) -> bool:
        """Sin clave no se envía. No es un error: es el estado de local y
        de la suite, y era el de producción hasta hoy."""
        return bool(self.api_key)

    async def send(
        self,
        *,
        to: str,
        subject: str,
        html: str,
        text: str,
        idempotency_key: str | None = None,
    ) -> str | None:
        """Devuelve el id del correo enviado, o `None` si no se envió.

        `None` cubre los dos casos —no hay clave configurada, o el envío
        falló— a propósito: quien llama no puede hacer nada distinto en uno
        u otro. Lo que sí cambia es lo que queda en el log.
        """
        if not self.enabled:
            logger.info(
                "correo no enviado a %s: RESEND_API_KEY sin configurar",
                _enmascarar(to),
            )
            return None

        cuerpo = {
            "from": self.sender,
            "to": [to],
            "subject": subject,
            "html": html,
            "text": text,
        }
        if self.reply_to:
            cuerpo["reply_to"] = self.reply_to

        cabeceras = {"Authorization": f"Bearer {self.api_key}"}
        if idempotency_key:
            # Evita que un doble clic en «Enviar instrucciones» mande dos
            # correos. Resend deduplica por esta cabecera.
            cabeceras["Idempotency-Key"] = idempotency_key

        propio = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self.timeout_s)
        try:
            respuesta = await client.post(RESEND_API_URL, json=cuerpo, headers=cabeceras)
            if respuesta.status_code >= 400:
                # El cuerpo del error de Resend describe el problema (dominio
                # sin verificar, remitente inválido, límite diario) y no
                # contiene el correo que intentábamos mandar.
                logger.error(
                    "Resend rechazó el envío a %s: HTTP %s — %s",
                    _enmascarar(to),
                    respuesta.status_code,
                    respuesta.text[:300],
                )
                return None
            email_id = respuesta.json().get("id")
            logger.info("correo enviado a %s (id %s)", _enmascarar(to), email_id)
            return email_id
        except Exception as exc:  # noqa: BLE001 — aquí no se escapa nada
            # Timeout, DNS, TLS, JSON malformado: da igual. El flujo que
            # llama tiene que seguir. Se registra el tipo, no el contenido.
            logger.error(
                "no se pudo enviar el correo a %s: %s: %s",
                _enmascarar(to),
                type(exc).__name__,
                exc,
            )
            return None
        finally:
            if propio:
                await client.aclose()
