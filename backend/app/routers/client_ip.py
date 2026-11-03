"""La IP del cliente que las rutas anotan en la bitácora, leída en un solo sitio.

Es la de la CONEXIÓN (`request.client.host`) y no la de cabeceras como `X-Forwarded-For` o
`CF-Connecting-IP`, que escribe el cliente: una bitácora que las creyera dejaría que cualquiera
eligiera la IP que queda anotada. Detrás de Cloudflare y Railway la conexión es la del proxy
(100.64.0.0/10), así que `audit_logs.ip_address` no es la del estudiante; la decisión del PO del
2026-09-23 es que los límites van por cuenta y no por IP, y esto no la reabre. Pasar a leer las
cabeceras del proxy sería una decisión nueva, con su lista de proxies de confianza.

`tests/test_ip_del_cliente.py` vigila que nadie más lea `request.client`.
"""

from __future__ import annotations

from starlette.requests import Request


def client_ip(request: Request) -> str | None:
    """El host de la conexión de la petición, o `None` si el servidor no lo conoce (una prueba sin red)."""
    if request.client is None:
        return None
    return request.client.host
