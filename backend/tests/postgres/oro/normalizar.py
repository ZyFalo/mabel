"""Lo que cambia entre dos corridas sin que cambie el comportamiento, sustituido por marcadores estables.

Qué se sustituye y por qué así:

- **Ids.** Los sembrados, por su nombre (`<usuario:ana>`); los que nacen en la
  petición, por `<nuevo:N>`, numerados en el orden en que aparecen (claves de los
  objetos en orden alfabético, listas en su orden). Así, el id que devuelve un
  `POST` y el de la fila que escribió en la base se llaman igual. El id recortado
  a ocho cifras de la cola de revisión, `<sesion:ana-1|8>`.
- **Instantes** (fecha y hora, en cualquier sitio de un texto). Los sembrados, por
  su nombre (`<t:-3d 12:00:00|…>`, tres días antes de hoy a las 12:00 de Bogotá);
  los que nacen durante la petición, `<t:ahora|…>`; los que se calculan desde ese
  momento, `<t:ahora+72h|…>`. Detrás de la barra va la forma del texto con cada
  cifra cambiada por un 9 (`9999-99-99T99:99:99+99:99`): un cambio de formato
  también es un cambio de contrato. Las fracciones de segundo no cuentan: Pydantic
  las omite cuando valen cero.
- **Fechas solas** (`2026-10-31`), referidas a hoy en Bogotá (`<d:-3>`), solo
  cuando son el texto entero, una celda de un CSV o una cabecera: dentro de una
  frase suelen ser constantes («medido el 2026-09-26») y tienen que quedarse.
- **Tokens JWT**, por sus datos (`<jwt exp=<t:ahora+1d|epoch> role=student
  sub=<usuario:ana> ver=0>`): cambiar a quién o con qué versión se firma es comportamiento.
- **Hashes** de contraseña y de enlaces, por lo que se sabe de ellos (`<hash de
  «ClaveNueva2026!»>`).
- **La dirección del modelo falso**, que lleva un puerto libre.

Lo que no se sustituye se compara tal cual: seudónimos de los CSV (salen de ids y
de una clave fijos), firmas de los turnos sin historial (de la conversación, el rol
y el texto), números, textos. El orden de las listas es el que da la aplicación.
"""

from __future__ import annotations

import base64
import json
import math
import re
from datetime import UTC, date, datetime, timedelta

import bcrypt

from tests.postgres.oro.siembra import CLAVES_CONOCIDAS, Siembra

RE_UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
RE_JWT = re.compile(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
RE_INSTANTE = re.compile(
    r"(?<![\d.])(\d{4})-(\d{2})-(\d{2})([T ])(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?(?![\d.])"
)
RE_FECHA = re.compile(r"(?<![\d.:-])(\d{4})-(\d{2})-(\d{2})(?![\d:T])")
RE_BCRYPT = re.compile(r"^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$")
RE_HEX64 = re.compile(r"^[0-9a-f]{64}$")
RE_HEX8 = re.compile(r"^[0-9a-f]{8}$")

# Lo que la ventana de la petición admite por los lados: los sellos con segundos
# enteros (`%Y-%m-%dT%H:%M:%SZ`, el `exp` de un JWT) truncan hacia abajo.
HOLGURA = timedelta(seconds=2)


def _forma(texto: str) -> str:
    return re.sub(r"\d", "9", re.sub(r"\.\d+", "", texto))


def _duracion(minutos: int) -> str:
    signo = "+" if minutos >= 0 else "-"
    minutos = abs(minutos)
    if minutos and minutos % 1440 == 0:
        return f"{signo}{minutos // 1440}d"
    if minutos and minutos % 60 == 0:
        return f"{signo}{minutos // 60}h"
    return f"{signo}{minutos}m"


class Normalizador:
    """Normaliza una petición: su cuerpo y lo que escribió en la base comparten la numeración de lo nuevo."""

    def __init__(self, siembra: Siembra, desde: datetime, hasta: datetime, sustituciones: dict[str, str]) -> None:
        self.siembra = siembra
        self.desde = desde - HOLGURA
        self.hasta = hasta + HOLGURA
        self.sustituciones = sustituciones
        self.nuevos: dict[str, str] = {}
        self._claves_probadas: dict[str, str] = {}
        prefijos: dict[str, list[str]] = {}
        for ident, nombre in siembra.nombres_de_ids.items():
            prefijos.setdefault(ident[:8], []).append(nombre)
        self._prefijos = {p: nombres[0] for p, nombres in prefijos.items() if len(nombres) == 1}

    # --- Valores -------------------------------------------------------------------

    def valor(self, v):
        if isinstance(v, dict):
            salida = {}
            for clave in sorted(v, key=self.clave_de_orden):
                nueva = self.texto_entero(clave) if isinstance(clave, str) else clave
                while nueva in salida:  # dos claves que se normalizan igual no se pisan
                    nueva = f"{nueva}·"
                salida[nueva] = self.valor(v[clave])
            return salida
        if isinstance(v, list):
            return [self.valor(x) for x in v]
        if isinstance(v, str):
            return self.texto_entero(v)
        return v

    def texto_entero(self, texto: str) -> str:
        """Un texto que es un valor entero (un campo JSON, una celda): las fechas solas también cuentan."""
        if RE_BCRYPT.match(texto):
            return self.hash_de_clave(texto)
        if RE_HEX64.match(texto) and texto in self.siembra.hashes:
            return f"<{self.siembra.hashes[texto]}>"
        if RE_HEX8.match(texto) and texto in self._prefijos:
            # El id recortado que enseña la cola de revisión (`session_id_truncated`).
            return f"<{self._prefijos[texto]}|8>"
        if RE_FECHA.fullmatch(texto):
            return self.fecha(texto)
        return self.texto(texto)

    def texto(self, texto: str) -> str:
        """Un texto cualquiera: ids, tokens e instantes, estén donde estén."""
        for original, marcador in self.sustituciones.items():
            texto = texto.replace(original, marcador)
        texto = RE_JWT.sub(lambda m: self.jwt(m.group(0)), texto)
        texto = RE_UUID.sub(lambda m: self.id(m.group(0)), texto)
        return RE_INSTANTE.sub(lambda m: self.instante_en_texto(m), texto)

    def clave_de_orden(self, valor) -> str:
        """Para ordenar filas nuevas sin numerar nada: lo sembrado por su nombre, lo ya numerado por su número.

        Dos filas que solo se distinguen por lo que todavía no tiene número son iguales a
        efectos del texto final, así que da igual en qué orden queden.
        """

        def ver(v):
            if isinstance(v, dict):
                return {ver(k): ver(x) for k, x in v.items()}
            if isinstance(v, list):
                return [ver(x) for x in v]
            if isinstance(v, str):
                v = RE_UUID.sub(
                    lambda m: (
                        f"<{self.siembra.nombres_de_ids[m.group(0).lower()]}>"
                        if m.group(0).lower() in self.siembra.nombres_de_ids
                        else self.nuevos.get(m.group(0).lower(), "<id>")
                    ),
                    v,
                )
                return RE_INSTANTE.sub("<t>", v)
            return v

        return json.dumps(ver(valor), ensure_ascii=False, sort_keys=True, default=str)

    def texto_con_fechas(self, texto: str) -> str:
        """Una cabecera: ahí una fecha sola es un dato (el nombre de un CSV), no una constante."""
        return RE_FECHA.sub(lambda m: self.fecha(m.group(0)), self.texto(texto))

    # --- Cada tipo -------------------------------------------------------------------

    def id(self, crudo: str) -> str:
        crudo = crudo.lower()
        if crudo in self.siembra.nombres_de_ids:
            return f"<{self.siembra.nombres_de_ids[crudo]}>"
        if crudo not in self.nuevos:
            self.nuevos[crudo] = f"<nuevo:{len(self.nuevos) + 1}>"
        return self.nuevos[crudo]

    def instante(self, valor: datetime, forma: str, *, de_la_peticion: bool = False) -> str:
        """El nombre de un instante, en este orden: sembrado, de la petición, una cota del día, la petición ± horas.

        Una cota del día (la medianoche de Bogotá de una fecha, la cuenta en horas
        enteras desde `b0`) va antes que «la petición más N horas»: si no, una cota
        que cayera por azar a horas justas de la petición cambiaría de nombre según
        la hora a la que se corre. El `exp` de un JWT (`de_la_peticion`) siempre es
        la petición más algo.
        """
        if valor.tzinfo is None:
            valor = valor.replace(tzinfo=UTC)
        nombre = self.siembra.instantes.get(valor)
        if nombre is None and self.desde <= valor <= self.hasta:
            nombre = "ahora"
        if nombre is None and de_la_peticion:
            nombre = self._la_peticion_mas(valor, cada=1)
        if nombre is None and (valor - self.siembra.b0) % timedelta(hours=1) == timedelta(0):
            nombre = self._relativo_a_hoy(valor)
        if nombre is None:
            nombre = self._la_peticion_mas(valor, cada=60) or self._relativo_a_hoy(valor)
        return f"<t:{nombre}|{forma}>"

    def _la_peticion_mas(self, valor: datetime, *, cada: int) -> str | None:
        """`ahora±N` si el instante es la petición más un múltiplo de `cada` minutos.

        Si la petición tardó más de un minuto (una máquina muy cargada), caben varios
        desplazamientos; gana el más redondo (días, luego horas), que es el que escribe
        el código (`+72h`, `+24h`, `+7d`).
        """
        minimo = math.floor((valor - self.hasta).total_seconds() / 60)
        maximo = math.ceil((valor - self.desde).total_seconds() / 60)
        posibles = [
            m
            for m in range(minimo, maximo + 1)
            if m and m % cada == 0 and self.desde <= valor - timedelta(minutes=m) <= self.hasta
        ]
        if not posibles:
            return None
        mejor = max(posibles, key=lambda m: (m % 1440 == 0, m % 60 == 0, -abs(m)))
        return f"ahora{_duracion(mejor)}"

    def _relativo_a_hoy(self, valor: datetime) -> str:
        """Un instante que no se sembró ni nace ahora: lo calcula la aplicación desde el día (una cota)."""
        delta = valor - self.siembra.b0
        dias, resto = divmod(delta, timedelta(days=1))
        segundos = int(resto.total_seconds())
        horas, segundos = divmod(segundos, 3600)
        minutos, segundos = divmod(segundos, 60)
        micro = f".{resto.microseconds:06d}" if resto.microseconds else ""
        return f"{dias:+d}d {horas:02d}:{minutos:02d}:{segundos:02d}{micro}"

    def instante_en_texto(self, m: re.Match) -> str:
        crudo = m.group(0)
        anio, mes, dia, _, hora, minuto, segundo, fraccion, zona = m.groups()
        micro = int((fraccion or ".0")[1:].ljust(6, "0"))
        valor = datetime(int(anio), int(mes), int(dia), int(hora), int(minuto), int(segundo or 0), micro)
        if zona and zona != "Z":
            signo = 1 if zona[0] == "+" else -1
            cifras = zona[1:].replace(":", "")
            valor = valor.replace(tzinfo=UTC) - signo * timedelta(hours=int(cifras[:2]), minutes=int(cifras[2:]))
        return self.instante(valor.replace(tzinfo=UTC), _forma(crudo))

    def fecha(self, crudo: str) -> str:
        dias = (date.fromisoformat(crudo) - self.siembra.hoy).days
        return f"<d:{dias:+d}>"

    def jwt(self, crudo: str) -> str:
        try:
            datos = crudo.split(".")[1]
            datos += "=" * (-len(datos) % 4)
            reclamos = json.loads(base64.urlsafe_b64decode(datos))
        except (ValueError, IndexError):
            return "<jwt ilegible>"
        partes = []
        for clave in sorted(reclamos):
            valor = reclamos[clave]
            if clave in ("exp", "iat", "nbf") and isinstance(valor, int | float):
                texto = self.instante(datetime.fromtimestamp(int(valor), UTC), "epoch", de_la_peticion=True)
            else:
                texto = self.texto(str(valor))
            partes.append(f"{clave}={texto}")
        return f"<jwt {' '.join(partes)}>"

    def hash_de_clave(self, crudo: str) -> str:
        if crudo in self.siembra.hashes:
            return f"<{self.siembra.hashes[crudo]}>"
        if crudo not in self._claves_probadas:
            conocida = next((c for c in CLAVES_CONOCIDAS if bcrypt.checkpw(c.encode(), crudo.encode())), None)
            self._claves_probadas[crudo] = f"<hash de «{conocida}»>" if conocida else "<hash de una clave desconocida>"
        return self._claves_probadas[crudo]
