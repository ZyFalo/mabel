"""El modelo falso de las e2e (`frontend/e2e/modelo-falso.mjs`), en Python y dentro del proceso de la prueba.

Por qué así. Las respuestas de referencia tienen que pasar por el camino de
producción entero: la fábrica de motores, la ficha de Mabel v1, el adaptador
compatible con OpenAI y su cliente HTTP. La costura es la configuración, no el
código: la red apunta `LLM_BASE_URL` a este servidor y nada de la aplicación sabe
que no es Modal. Un refactor que mueva la fábrica o el adaptador no puede
desconectar este modelo sin que se note: el modelo de verdad no existe en la
máquina de la prueba, y el chat respondería con su aviso de fallo.

Responde lo mismo que el de las e2e, con las mismas marcas (el saludo, el título y
la derivación a una línea de crisis), para que una respuesta de referencia y una
e2e hablen del mismo modelo. Se escribe en Python y no se lanza el de Node porque
el job `postgres` del CI no instala Node, y porque un servidor en el mismo bucle de
eventos no deja nada encendido si la prueba cae.

Habla HTTP/1.1 lo justo: una petición por conexión, que cierra al responder. El
cliente de OpenAI y `httpx` lo aceptan; el streaming va delimitado por el cierre.
"""

from __future__ import annotations

import asyncio
import json
import re

MODELO = "mabel-falso"

# Las mismas que `modelo-falso.mjs`. Si cambian allí, no hace falta cambiarlas aquí:
# las referencias son de este modelo, no del de Node.
SALUDO = "Hola, soy Mabel. Gracias por contarme cómo llegas hoy. ¿Qué te gustaría conversar?"
TITULO = "Conversación de prueba"
MARCA_DE_DERIVACION = "[e2e:derivacion]"
DERIVACION = (
    "Lo que me cuentas es muy serio y me importa. ¿Estás en un lugar seguro ahora mismo? "
    "Si lo necesitas, llama a la Línea 106."
)

_CONTEXTO = re.compile(r"^\[Contexto de esta sesión[\s\S]*?\n\]\n\n")


def clasificar(mensajes: list[dict]) -> str:
    """`saludo`, `titulo` o `mensaje`, por las marcas que pone el backend (como en Node)."""
    ultimo = next((m.get("content") or "" for m in reversed(mensajes) if m.get("role") == "user"), "")
    if ultimo.rstrip().endswith("Título:"):
        return "titulo"
    if "Es el primer mensaje de esta sesión" in ultimo or "Genera un saludo breve" in ultimo:
        return "saludo"
    return "mensaje"


def sin_contexto(texto: str) -> str:
    return _CONTEXTO.sub("", texto, count=1)


def responder(tipo: str, mensajes: list[dict]) -> str:
    if tipo == "titulo":
        return TITULO
    if tipo == "saludo":
        return SALUDO
    del_estudiante = [m for m in mensajes if m.get("role") == "user"]
    ultimo = (del_estudiante[-1].get("content") or "") if del_estudiante else ""
    if MARCA_DE_DERIVACION in ultimo:
        return DERIVACION
    return f"Respuesta de prueba {len(del_estudiante)}: te leí «{sin_contexto(ultimo)[:60]}»."


def partir(texto: str) -> list[str]:
    """Palabra a palabra, con su espacio, como `partir` en Node."""
    return re.findall(r"\S+\s*", texto) or [texto]


def _trozo(ident: str, choices: list, **extra) -> bytes:
    cuerpo = {"id": ident, "object": "chat.completion.chunk", "created": 0, "model": MODELO, "choices": choices}
    cuerpo.update(extra)
    return f"data: {json.dumps(cuerpo, ensure_ascii=False)}\n\n".encode()


class ModeloFalso:
    """Un servidor compatible con OpenAI en `127.0.0.1`, en el bucle de eventos de quien lo arranca."""

    def __init__(self) -> None:
        self.registro: list[dict] = []
        self._servidor: asyncio.base_events.Server | None = None
        self.url = ""

    async def arrancar(self) -> str:
        self._servidor = await asyncio.start_server(self._atender, "127.0.0.1", 0)
        puerto = self._servidor.sockets[0].getsockname()[1]
        self.url = f"http://127.0.0.1:{puerto}/v1"
        return self.url

    async def parar(self) -> None:
        if self._servidor is not None:
            self._servidor.close()
            await self._servidor.wait_closed()

    async def _atender(self, lector: asyncio.StreamReader, escritor: asyncio.StreamWriter) -> None:
        try:
            cabecera = await lector.readuntil(b"\r\n\r\n")
            lineas = cabecera.decode("latin-1").split("\r\n")
            metodo, ruta, _ = lineas[0].split(" ", 2)
            largo = 0
            for linea in lineas[1:]:
                nombre, _, valor = linea.partition(":")
                if nombre.strip().lower() == "content-length":
                    largo = int(valor.strip())
            cuerpo = await lector.readexactly(largo) if largo else b""
            await self._responder(metodo, ruta.split("?", 1)[0], cuerpo, escritor)
            await escritor.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            escritor.close()

    async def _responder(self, metodo: str, ruta: str, cuerpo: bytes, escritor: asyncio.StreamWriter) -> None:
        if metodo == "GET" and ruta == "/v1/models":
            self.registro.append({"tipo": "sondeo"})
            self._json(escritor, 200, {"object": "list", "data": [{"id": MODELO, "object": "model"}]})
            return
        if metodo != "POST" or ruta != "/v1/chat/completions":
            self._json(escritor, 404, {"error": {"message": f"no existe {metodo} {ruta}"}})
            return
        peticion = json.loads(cuerpo or b"{}")
        mensajes = peticion.get("messages") if isinstance(peticion.get("messages"), list) else []
        tipo = clasificar(mensajes)
        self.registro.append({"tipo": tipo, "mensajes": mensajes})
        texto = responder(tipo, mensajes)
        palabras = partir(texto)
        usage = {
            "prompt_tokens": sum(len(partir(str(m.get("content") or ""))) for m in mensajes),
            "completion_tokens": len(palabras),
        }
        usage["total_tokens"] = usage["prompt_tokens"] + usage["completion_tokens"]
        ident = f"falso-{len(self.registro)}"
        if not peticion.get("stream"):
            self._json(
                escritor,
                200,
                {
                    "id": ident,
                    "object": "chat.completion",
                    "created": 0,
                    "model": MODELO,
                    "choices": [
                        {"index": 0, "message": {"role": "assistant", "content": texto}, "finish_reason": "stop"}
                    ],
                    "usage": usage,
                },
            )
            return
        escritor.write(
            b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncache-control: no-cache\r\n"
            b"connection: close\r\n\r\n"
        )
        escritor.write(
            _trozo(ident, [{"index": 0, "delta": {"role": "assistant", "content": ""}, "finish_reason": None}])
        )
        for palabra in palabras:
            escritor.write(_trozo(ident, [{"index": 0, "delta": {"content": palabra}, "finish_reason": None}]))
        escritor.write(_trozo(ident, [{"index": 0, "delta": {}, "finish_reason": "stop"}]))
        if (peticion.get("stream_options") or {}).get("include_usage"):
            escritor.write(_trozo(ident, [], usage=usage))
        escritor.write(b"data: [DONE]\n\n")

    @staticmethod
    def _json(escritor: asyncio.StreamWriter, estado: int, cuerpo: dict) -> None:
        datos = json.dumps(cuerpo, ensure_ascii=False).encode()
        razon = {200: "OK", 404: "Not Found"}.get(estado, "Error")
        escritor.write(
            f"HTTP/1.1 {estado} {razon}\r\ncontent-type: application/json\r\ncontent-length: {len(datos)}\r\n"
            "connection: close\r\n\r\n".encode()
            + datos
        )
