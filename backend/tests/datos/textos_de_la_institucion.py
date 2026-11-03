"""Los textos del servidor que nombran a la universidad, todos a la vez (cambio `institucion-en-un-sitio`).

Los usa `tests/test_institucion_en_un_sitio.py` de dos maneras:

- contra los archivos de `tests/datos/` (el texto de hoy, capturado del código
  anterior al cambio): `TestLosTextosNoCambian`;
- en un subproceso donde `INSTITUCION` es otra, para comprobar que todo lo que
  nombra a la universidad lee el archivo: `TestUnaInstitucionDistinta`.

Por eso importa los módulos de la aplicación dentro de la función: un subproceso
sustituye `INSTITUCION` antes de llamarla.
"""

from __future__ import annotations

# Argumentos fijos: lo que importa es el texto, no el dato.
NOMBRE = "Ana"
ENLACE = "https://ejemplo.invalid/restablecer?token=abc123"
CORREO_NUEVO = "ana.nueva@ejemplo.invalid"
CORREO_ANTERIOR = "ana.vieja@ejemplo.invalid"


def textos_que_nombran_a_la_universidad() -> dict[str, str]:
    """Cada texto, con su nombre. Los correos van en `<nombre>/asunto`, `/texto` y `/html`."""
    from app.services import email_templates as correos
    from app.services.chat.entrada_del_modelo import _voice_mode_system_suffix
    from app.services.llm import prompts, vigilancia

    textos: dict[str, str] = {
        "prompt_fijo_mabel_v1": prompts.MABEL_GEMMA4_SYSTEM_PROMPT,
        "prompt_generico": prompts.MABEL_GENERICO_SYSTEM_PROMPT,
        "frase_de_identidad": vigilancia.FRASE_DE_IDENTIDAD,
        "sufijo_del_modo_voz": _voice_mode_system_suffix(),
    }

    correos_de_prueba = {
        "recuperacion_de_contrasena": correos.recuperacion_de_contrasena(
            nombre=NOMBRE, enlace=ENLACE, caduca_en_horas=1
        ),
        "cambio_de_correo_al_nuevo": correos.aviso_de_cambio_de_correo(
            nombre=NOMBRE, correo_nuevo=CORREO_NUEVO, correo_anterior=CORREO_ANTERIOR, para="nuevo"
        ),
        "cambio_de_correo_al_anterior": correos.aviso_de_cambio_de_correo(
            nombre=NOMBRE, correo_nuevo=CORREO_NUEVO, correo_anterior=CORREO_ANTERIOR, para="anterior"
        ),
        "cambio_de_rol_concedido": correos.aviso_de_cambio_de_rol(nombre=NOMBRE, cambio="revision_concedida"),
        "cambio_de_rol_retirado": correos.aviso_de_cambio_de_rol(nombre=NOMBRE, cambio="revision_retirada"),
        "alta_de_revision_clinica": correos.alta_de_revision_clinica(nombre=NOMBRE, enlace=ENLACE, caduca_en_horas=72),
        "resumen_diario": correos.resumen_diario_de_eventos(
            nombre=NOMBRE, pendientes=3, enlace=ENLACE, hora_de_envio=7
        ),
    }
    for nombre, (asunto, html, texto) in correos_de_prueba.items():
        textos[f"{nombre}/asunto"] = asunto
        textos[f"{nombre}/texto"] = texto
        textos[f"{nombre}/html"] = html
    return textos
