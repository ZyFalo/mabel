"""Los dominios del correo institucional (cambio `institucion-en-un-sitio`, D4).

El valor por defecto sale del archivo de la institución, la variable de entorno `INSTITUTIONAL_EMAIL_DOMAINS`
manda sobre él, y el endpoint público le dice al cliente los dominios que el servidor acepta de verdad.
Sin red ni base de datos.
"""

from __future__ import annotations

import httpx

from app.core.config import Settings, settings
from app.core.institucion import INSTITUCION
from app.main import app


class TestLosDominios:
    def test_el_valor_por_defecto_sale_de_la_institucion(self, monkeypatch):
        monkeypatch.delenv("INSTITUTIONAL_EMAIL_DOMAINS", raising=False)
        sin_entorno = Settings(_env_file=None)

        assert sin_entorno.INSTITUTIONAL_EMAIL_DOMAINS == ",".join(INSTITUCION.dominios_de_correo)
        assert sin_entorno.institutional_email_domains_list == list(INSTITUCION.dominios_de_correo)

    def test_la_variable_de_entorno_manda(self, monkeypatch):
        monkeypatch.setenv("INSTITUTIONAL_EMAIL_DOMAINS", "otra.edu.co, Mas.edu.co")
        con_entorno = Settings(_env_file=None)

        assert con_entorno.institutional_email_domains_list == ["otra.edu.co", "mas.edu.co"]

    async def test_el_endpoint_enseña_los_dominios_que_acepta_el_servidor(self, monkeypatch):
        monkeypatch.setattr(settings, "INSTITUTIONAL_EMAIL_DOMAINS", "a.edu.co, B.edu.co")
        transporte = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
            respuesta = await cliente.get("/api/v1/system-config/institution")

        assert respuesta.status_code == 200
        assert respuesta.json() == {"email_domains": ["a.edu.co", "b.edu.co"]}, (
            "el endpoint tiene que enseñar lo que `Settings` acepta (la variable de entorno puede cambiarlo), "
            "no lo que dice el archivo"
        )

    async def test_el_endpoint_es_publico(self):
        """La pantalla de registro lo pide antes de entrar: ni cabecera de autorización ni cookie."""
        transporte = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
            respuesta = await cliente.get("/api/v1/system-config/institution")

        assert respuesta.status_code == 200, respuesta.text
        assert respuesta.json() == {"email_domains": list(INSTITUCION.dominios_de_correo)}
