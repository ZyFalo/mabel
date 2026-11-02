"""La institución a la que sirve esta instalación, en un solo sitio (cambio `institucion-en-un-sitio`, 2026-10-18).

Es el único archivo del servidor que puede escribir el nombre de la universidad:
`tests/test_institucion_en_un_sitio.py` falla si «UMB», «Manuela» o «Beltrán»
aparecen en otra cadena de `backend/app`. Todo lo que necesite decirla (los
prompts, la frase de identidad, los correos, los patrones de detección, el
dominio por defecto del correo) la compone con `INSTITUCION`.

El PO lo pidió así (adicional 1 del plan de cierre): «una plataforma de salud ...
de (por el momento) la Universidad Manuela Beltrán, pero que sea fácilmente
adaptable y ajustable a cualquier universidad en el futuro». Por eso la
institución NO se configura desde el panel: es parte del despliegue, como las
fichas de los motores, y vive en el código con su prueba.

Hay un archivo hermano en el cliente, `frontend/src/constants/institucion.ts`,
con los mismos campos (más el escudo y los créditos de la portada).
`frontend/src/constants/__pruebas__/institucion.test.ts` lee este archivo y
falla si los dos divergen.

Qué NO está aquí, porque es de Colombia y no de la universidad: las leyes que
cita el consentimiento, las líneas nacionales del prompt fijo, `es-CO` y la zona
horaria de Bogotá. `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` los enumera con su
archivo, y dice qué hacer para adaptar la plataforma, paso a paso.

Una declaración mala impide arrancar, nombrando el campo (`Institucion.__post_init__`).
No importa nada de la aplicación: `Settings` lo lee para su valor por defecto y
no puede haber un ciclo.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# Tres dígitos (las líneas cortas nacionales) o de siete a doce (un fijo o un celular): la misma regla que el
# panel al guardar (`config_service._PHONE_RE`), el chat al leer y el panel SOS. `re.ASCII`, como los otros.
_NUMERO_MARCABLE = re.compile(r"^(\d{3}|\d{7,12})$", re.ASCII)
_COLOR = re.compile(r"^#[0-9a-f]{6}$")
_DOMINIO = re.compile(r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")


@dataclass(frozen=True)
class LineaDeCrisis:
    """Una línea de ayuda: el rótulo que ve el estudiante y el número que marca."""

    nombre: str
    numero: str


def _plegar(texto: str) -> str:
    """Minúsculas y sin tildes: cómo lee el texto el filtro de identidad y la segunda capa de detección."""
    sin_tildes = "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")
    return sin_tildes.lower()


@dataclass(frozen=True)
class Institucion:
    """Todo lo propio de la universidad que el servidor necesita saber."""

    # La sigla: «UMB».
    nombre_corto: str
    # Cómo se lee la sigla en voz alta («u eme b»): lo usa el sufijo del modo voz de los motores genéricos, para que
    # el modelo la escriba en letras y la voz del navegador no la lea como una palabra.
    nombre_corto_hablado: str
    # «Universidad Manuela Beltrán».
    nombre_largo: str
    # El que les corresponde a los dos nombres: «la» (Universidad) o «el» (Instituto, Colegio, Politécnico…).
    articulo: str
    # El servicio al que Mabel deriva cuando hace falta apoyo psicológico: «Bienestar UMB».
    oficina_de_bienestar: str
    # Los dominios de correo que pueden registrarse como estudiantes: el valor por defecto de la variable de entorno
    # `INSTITUTIONAL_EMAIL_DOMAINS`, que manda si el despliegue la define (D-24). En minúsculas y sin arroba.
    dominios_de_correo: tuple[str, ...]
    # El tono de marca, `#rrggbb` en minúsculas: el de los correos. El cliente lo declara en su archivo, y una prueba
    # ata los dos y el CSS (`--mabel-600`).
    color_de_marca: str
    # Lo que se enseña y se nombra cuando la configuración del panel está vacía. Son líneas NACIONALES (106, 123 y
    # 155), las que nombra el prompt fijo de Mabel v1: no son de la universidad, pero son el valor por defecto de
    # una instalación y quien la adapte a otro país las cambia aquí. La línea de la propia universidad no está: no
    # tiene un número que el código pueda saber; la carga el administrador desde el panel.
    lineas_de_respaldo: tuple[LineaDeCrisis, ...]

    def __post_init__(self) -> None:
        for campo in ("nombre_corto", "nombre_corto_hablado", "nombre_largo", "oficina_de_bienestar"):
            valor = getattr(self, campo)
            if not isinstance(valor, str) or not valor.strip() or valor != valor.strip():
                _mal(campo, "tiene que ser un texto no vacío y sin espacios en los extremos")

        if self.articulo not in ("el", "la"):
            _mal("articulo", f"tiene que ser «el» o «la», y es {self.articulo!r}")

        if not isinstance(self.dominios_de_correo, tuple) or not self.dominios_de_correo:
            _mal("dominios_de_correo", "tiene que ser una tupla con al menos un dominio")
        for dominio in self.dominios_de_correo:
            if not isinstance(dominio, str) or not _DOMINIO.fullmatch(dominio):
                _mal(
                    "dominios_de_correo",
                    f"{dominio!r} no es un dominio: en minúsculas, sin arroba, sin espacios y con un punto al menos",
                )
        if len(set(self.dominios_de_correo)) != len(self.dominios_de_correo):
            _mal("dominios_de_correo", f"repite un dominio: {self.dominios_de_correo!r}")

        if not isinstance(self.color_de_marca, str) or not _COLOR.fullmatch(self.color_de_marca):
            _mal("color_de_marca", f"tiene que ser #rrggbb en minúsculas, y es {self.color_de_marca!r}")

        if not isinstance(self.lineas_de_respaldo, tuple) or not self.lineas_de_respaldo:
            _mal("lineas_de_respaldo", "tiene que ser una tupla con al menos una línea")
        for linea in self.lineas_de_respaldo:
            if not isinstance(linea, LineaDeCrisis) or not isinstance(linea.nombre, str) or not linea.nombre.strip():
                _mal("lineas_de_respaldo", f"una línea sin nombre: {linea!r}")
            if not isinstance(linea.numero, str) or not _NUMERO_MARCABLE.fullmatch(linea.numero):
                _mal(
                    "lineas_de_respaldo",
                    f"el número de «{linea.nombre}» no se puede marcar ({linea.numero!r}): "
                    "tres dígitos, o de siete a doce",
                )

    @property
    def nombre_corto_plegado(self) -> str:
        """La sigla como la lee el filtro: «umb»."""
        return _plegar(self.nombre_corto)

    @property
    def corta_con_articulo(self) -> str:
        """«la UMB»."""
        return f"{self.articulo} {self.nombre_corto}"

    @property
    def larga_con_articulo(self) -> str:
        """«la Universidad Manuela Beltrán»."""
        return f"{self.articulo} {self.nombre_largo}"

    def _de(self, nombre: str) -> str:
        # «de» + «el» es «del», nunca «de el».
        return f"del {nombre}" if self.articulo == "el" else f"de la {nombre}"

    @property
    def de_la_corta(self) -> str:
        """«de la UMB» (o «del ITM»)."""
        return self._de(self.nombre_corto)

    @property
    def de_la_larga(self) -> str:
        """«de la Universidad Manuela Beltrán» (o «del Instituto Tecnológico Metropolitano»)."""
        return self._de(self.nombre_largo)


def _mal(campo: str, motivo: str) -> None:
    raise ValueError(f"institución mal declarada (`app/core/institucion.py`): `{campo}` {motivo}")


# ─────────────────────────────────────────────────────────────────────
# La institución de esta instalación
# ─────────────────────────────────────────────────────────────────────
#
# Para adaptar la plataforma a otra universidad, ver `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`: este archivo, su
# hermano del cliente, las imágenes del escudo, el CSS y una advertencia sobre el prompt fijo de Mabel v1.

INSTITUCION = Institucion(
    nombre_corto="UMB",
    nombre_corto_hablado="u eme b",
    nombre_largo="Universidad Manuela Beltrán",
    articulo="la",
    oficina_de_bienestar="Bienestar UMB",
    dominios_de_correo=("academia.umb.edu.co",),
    color_de_marca="#a51916",
    lineas_de_respaldo=(
        LineaDeCrisis("Línea 106 — Apoyo psicológico", "106"),
        LineaDeCrisis("Línea 123 — Emergencias", "123"),
        LineaDeCrisis("Línea 155 — Mujeres víctimas de violencia", "155"),
    ),
)
