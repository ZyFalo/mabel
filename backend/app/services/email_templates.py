"""Plantillas HTML del correo saliente.

Restricciones del medio, que explican por qué esto no se parece a nada del
frontend:

- **Tablas, no flexbox ni grid.** Outlook renderiza con el motor de Word.
- **Estilos en línea.** Gmail descarta gran parte de `<style>` y ningún
  cliente carga CSS externo.
- **Sin imágenes.** La mayoría de clientes las bloquean por defecto, así
  que un logotipo en `<img>` se ve como un hueco roto justo en el primer
  correo que alguien recibe de nosotros. La marca se dibuja con texto.
- **Fuentes del sistema.** `Nunito` y `Fraunces` no cargan de forma fiable
  por correo; se declaran primero y detrás va la pila de respaldo, que es
  lo que casi todo el mundo verá.
- **Dark mode** con `prefers-color-scheme`, que soportan Apple Mail y
  Outlook moderno. Los que no, ven la versión clara, que es legible igual.

Los colores salen del sistema de diseño (`frontend/src/index.css`), copiados
en literal porque un correo no puede leer variables CSS.

Cada plantilla devuelve `(asunto, html, texto)`. El texto plano no es un
adorno: los filtros antispam penalizan el HTML sin alternativa, y hay gente
que lee el correo en modo texto.

Todo valor que llega de fuera —nombres, correos y enlaces— pasa por `_html`
antes de entrar en el HTML (cambio `alcances-del-admin`, 2026-10-17): hasta
entonces el nombre entraba tal cual, y con el alta de revisión clínica ese
nombre lo escribe el administrador y el correo lo recibe otra persona. Los
textos fijos de cada plantilla no pasan por ahí: van escritos ya con sus
entidades, y algunos llevan marcas (`<strong>`) que el escapado rompería.
"""

from __future__ import annotations

import html
import textwrap

from app.core.institucion import INSTITUCION

# Sistema de diseño, en literal (ver docstring). El rojo es el tono de marca de
# la institución (`app/core/institucion.py`); el resto de la paleta es del producto.
ROJO = INSTITUCION.color_de_marca
PAPEL = "#faf8f7"
TINTA_900 = "#1a1110"
TINTA_600 = "#574c48"
TINTA_500 = "#6f6461"
TINTA_200 = "#e7e3e1"
TINTA_100 = "#f1ecea"
BLANCO = "#ffffff"
AVISO_FONDO = "#fffbeb"
AVISO_BORDE = "#fde68a"
AVISO_TEXTO = "#b45309"

# El pie de la versión en texto, igual en todos los correos.
# El primer párrafo se corta a 72 columnas como el resto del pie: con la institución
# de hoy sale en los mismos sitios que cuando estaba cortado a mano.
_PIE_EN_TEXTO = (
    "\n\n---\n"
    + textwrap.fill(
        f"Mabel es un asistente de apoyo psicoeducativo {INSTITUCION.de_la_larga}. "
        "No es un servicio de urgencias ni reemplaza la atención de un profesional.",
        width=72,
    )
    + """

Si estás pasando por un momento difícil: marca la Línea 106 para apoyo
psicológico, o la 123 si es una emergencia. Son gratuitas y atienden las
24 horas.

Este es un mensaje automático; no hace falta que respondas."""
)

_SANS = "'Nunito', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
_DISPLAY = "'Fraunces', Georgia, 'Times New Roman', serif"


def _html(texto: str) -> str:
    """Un texto para el HTML: escapado y en ASCII, con referencias numéricas.

    En ASCII como el resto de estas plantillas, que escriben sus tildes como
    entidades: «Andrés» sale como `Andr&#233;s`, que cualquier cliente pinta.
    """
    return html.escape(texto).encode("ascii", "xmlcharrefreplace").decode("ascii")


def _envoltorio(*, preheader: str, titulo: str, cuerpo: str) -> str:
    """Cabecera, marco y pie compartidos por todos los correos.

    El `preheader` es el texto que la bandeja de entrada enseña junto al
    asunto antes de abrir. Si no se define, los clientes cogen las primeras
    palabras del HTML, que suelen ser basura de maquetación.

    El pie lleva las líneas de crisis a propósito. Este es un servicio de
    salud mental: alguien puede abrir este correo en un mal momento, y las
    mismas líneas que ve en la aplicación tienen que estar aquí.
    """
    return f"""<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="es">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
<title>{_html(titulo)}</title>
<style>
  @media (max-width: 620px) {{
    .marco {{ width: 100% !important; }}
    .relleno {{ padding-left: 24px !important; padding-right: 24px !important; }}
    .boton a {{ display: block !important; }}
  }}
  @media (prefers-color-scheme: dark) {{
    .fondo {{ background-color: #17110f !important; }}
    .tarjeta {{ background-color: #211917 !important; border-color: #3d332f !important; }}
    .t-titulo, .t-fuerte {{ color: #faf8f7 !important; }}
    .t-cuerpo {{ color: #d6cecb !important; }}
    .t-tenue {{ color: #a29793 !important; }}
    .separador {{ border-color: #3d332f !important; }}
    .caja-url {{ background-color: #2b2220 !important; border-color: #3d332f !important; }}
    .t-url {{ color: #d6cecb !important; }}
    .marca {{ color: #e27470 !important; }}
    .aviso {{ background-color: #2e2413 !important; border-color: #6b5518 !important; }}
    .t-aviso {{ color: #f3c969 !important; }}
  }}
</style>
</head>
<body class="fondo" style="margin:0; padding:0; background-color:{PAPEL}; -webkit-font-smoothing:antialiased;">

<div style="display:none; font-size:1px; color:{PAPEL}; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden;">{_html(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="fondo" style="background-color:{PAPEL};">
  <tr>
    <td align="center" style="padding:32px 12px 48px 12px;">

      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" class="marco" style="width:600px; max-width:600px;">

        <!-- Marca -->
        <tr>
          <td align="center" style="padding:0 0 24px 0;">
            <span class="marca" style="font-family:{_DISPLAY}; font-size:26px; font-weight:700; color:{ROJO}; letter-spacing:-0.01em;">Mabel</span>
            <div class="t-tenue" style="font-family:{_SANS}; font-size:11px; color:{TINTA_500}; letter-spacing:0.08em; text-transform:uppercase; padding-top:4px;">{_html(INSTITUCION.nombre_largo)}</div>
          </td>
        </tr>

        <!-- Tarjeta -->
        <tr>
          <td class="tarjeta" style="background-color:{BLANCO}; border:1px solid {TINTA_200}; border-radius:16px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr><td style="height:4px; background-color:{ROJO}; border-radius:16px 16px 0 0; font-size:0; line-height:0;">&nbsp;</td></tr>
              <tr>
                <td class="relleno" style="padding:36px 40px 36px 40px;">
{cuerpo}
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Pie -->
        <tr>
          <td class="relleno" style="padding:28px 40px 0 40px;">
            <p class="t-tenue" style="margin:0 0 14px 0; font-family:{_SANS}; font-size:12px; line-height:1.6; color:{TINTA_500};">
              Mabel es un asistente de apoyo psicoeducativo. <strong class="t-fuerte" style="color:{TINTA_600};">No es un servicio de urgencias ni reemplaza la atenci&oacute;n de un profesional.</strong>
            </p>
            <p class="t-tenue" style="margin:0 0 14px 0; font-family:{_SANS}; font-size:12px; line-height:1.6; color:{TINTA_500};">
              Si est&aacute;s pasando por un momento dif&iacute;cil: marca la <strong class="t-fuerte" style="color:{TINTA_600};">L&iacute;nea 106</strong> para apoyo psicol&oacute;gico, o la <strong class="t-fuerte" style="color:{TINTA_600};">123</strong> si es una emergencia. Son gratuitas y atienden las 24 horas.
            </p>
            <p class="t-tenue" style="margin:0; font-family:{_SANS}; font-size:11px; line-height:1.6; color:{TINTA_500};">
              Este es un mensaje autom&aacute;tico; no hace falta que respondas. Lo recibes porque tienes una cuenta en Mabel con este correo.
            </p>
          </td>
        </tr>

      </table>

    </td>
  </tr>
</table>
</body>
</html>"""


def _boton(*, enlace: str, etiqueta: str) -> str:
    """Botón que sobrevive a Outlook.

    El bloque `<!--[if mso]>` dibuja el mismo botón en VML porque el motor
    de Word ignora `border-radius` y el `padding` de un `<a>`: sin esto, en
    Outlook de escritorio el botón aparece como un enlace suelto.
    """
    return f"""<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="boton">
  <tr>
    <td align="center" style="padding:4px 0 8px 0;">
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{enlace}" style="height:48px;v-text-anchor:middle;width:280px;" arcsize="23%" stroke="f" fillcolor="{ROJO}">
        <w:anchorlock/>
        <center style="color:#ffffff;font-family:sans-serif;font-size:15px;font-weight:bold;">{etiqueta}</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-- -->
      <a href="{enlace}" style="display:inline-block; background-color:{ROJO}; color:{BLANCO}; font-family:{_SANS}; font-size:15px; font-weight:700; line-height:48px; text-align:center; text-decoration:none; width:280px; border-radius:11px;">{etiqueta}</a>
      <!--<![endif]-->
    </td>
  </tr>
</table>"""


def recuperacion_de_contrasena(
    *,
    nombre: str | None,
    enlace: str,
    caduca_en_horas: int = 1,
) -> tuple[str, str, str]:
    """Correo de restablecimiento de contraseña.

    Devuelve `(asunto, html, texto)`.

    Dos decisiones de contenido que no son cosméticas:

    1. **Se dice cuánto dura el enlace.** Un enlace caducado sin aviso
       previo parece una aplicación rota; avisado, es una medida de
       seguridad que se entiende.
    2. **Se dice qué hacer si no fuiste tú**, y que no hace falta hacer
       nada. Un correo de recuperación que nadie pidió asusta, y la
       reacción natural —«me han entrado»— es peor que la realidad.
    """
    saludo = f"Hola, {nombre}" if nombre else "Hola"
    asunto = "Restablece tu contraseña de Mabel"
    preheader = f"El enlace caduca en {caduca_en_horas} hora. Si no lo pediste, puedes ignorar este mensaje."

    cuerpo = f"""<h1 class="t-titulo" style="margin:0 0 6px 0; font-family:{_DISPLAY}; font-size:26px; line-height:1.25; font-weight:700; color:{TINTA_900}; letter-spacing:-0.015em;">Restablece tu contrase&ntilde;a</h1>
<p class="t-cuerpo" style="margin:0 0 24px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">
  {_html(saludo)}: recibimos una solicitud para cambiar la contrase&ntilde;a de tu cuenta en Mabel. Pulsa el bot&oacute;n y elige una nueva.
</p>

{_boton(enlace=_html(enlace), etiqueta="Elegir contrase&ntilde;a nueva")}

<p class="t-tenue" style="margin:18px 0 8px 0; font-family:{_SANS}; font-size:12px; line-height:1.6; color:{TINTA_500};">
  &iquest;El bot&oacute;n no funciona? Copia esta direcci&oacute;n en tu navegador:
</p>
<!-- Enlace explícito, no texto suelto: Outlook detecta las URL en texto
     plano y las convierte en enlace con SU color por defecto —azul—, que
     pisa el de aquí y sobre fondo oscuro se lee mal. Siendo ya un <a> no
     hay nada que autodetectar, y de paso se puede pulsar. Visto en
     Outlook web el 2026-09-19. -->
<div class="caja-url" style="background-color:{TINTA_100}; border:1px solid {TINTA_200}; border-radius:8px; padding:12px 14px; margin:0 0 26px 0;">
  <a href="{_html(enlace)}" class="t-url" style="font-family:'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size:12px; line-height:1.5; color:{TINTA_600}; text-decoration:none; word-break:break-all;">{_html(enlace)}</a>
</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="aviso" style="background-color:{AVISO_FONDO}; border:1px solid {AVISO_BORDE}; border-radius:10px; margin:0 0 22px 0;">
  <tr>
    <td style="padding:14px 16px;">
      <p class="t-aviso" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.55; color:{AVISO_TEXTO};">
        <strong>El enlace caduca en {caduca_en_horas} hora.</strong> Despu&eacute;s tendr&aacute;s que pedir uno nuevo desde la pantalla de inicio de sesi&oacute;n.
      </p>
    </td>
  </tr>
</table>

<hr class="separador" style="border:0; border-top:1px solid {TINTA_200}; margin:0 0 18px 0;" />

<p class="t-tenue" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.6; color:{TINTA_500};">
  <strong class="t-fuerte" style="color:{TINTA_600};">&iquest;No fuiste t&uacute;?</strong> No tienes que hacer nada. Tu contrase&ntilde;a actual sigue funcionando y nadie puede cambiarla sin abrir este enlace.
</p>"""

    texto = (
        f"""{saludo}:

Recibimos una solicitud para cambiar la contraseña de tu cuenta en Mabel.

Abre esta dirección para elegir una nueva:
{enlace}

El enlace caduca en {caduca_en_horas} hora. Después tendrás que pedir uno
nuevo desde la pantalla de inicio de sesión.

¿No fuiste tú? No tienes que hacer nada. Tu contraseña actual sigue
funcionando y nadie puede cambiarla sin abrir ese enlace."""
        + _PIE_EN_TEXTO
    )

    return asunto, _envoltorio(preheader=preheader, titulo=asunto, cuerpo=cuerpo), texto


def aviso_de_cambio_de_correo(
    *,
    nombre: str | None,
    correo_nuevo: str,
    correo_anterior: str,
    para: str,
) -> tuple[str, str, str]:
    """Aviso de que un administrador cambió el correo de la cuenta.

    `para` vale `"nuevo"` o `"anterior"`: son dos mensajes distintos y por
    eso no se manda el mismo a los dos buzones. Al nuevo se le dice que a
    partir de ahora entra con esa dirección; al antiguo, que su cuenta ya
    no la usa —que es la señal que permite detectar un cambio no pedido—.

    Decisión del PO (2026-09-19): se avisa a los DOS. El antiguo rebotará a
    menudo, porque el motivo habitual del cambio es justamente que ese
    buzón ya no funciona; por eso los dos envíos van por separado y un
    fallo en uno no impide el otro.

    Ninguno de los dos correos lleva enlaces de acceso ni permite deshacer
    nada: si el cambio no fue pedido, la vía es escribir a la universidad.
    Un enlace de «revertir» en un correo sería una puerta trasera.
    """
    saludo = f"Hola, {nombre}" if nombre else "Hola"

    if para == "nuevo":
        asunto = "Tu cuenta de Mabel ahora usa este correo"
        preheader = "A partir de ahora inicias sesión con esta dirección."
        titulo = "Tu correo cambió"
        cuerpo_txt = (
            f"{saludo}:\n\n"
            f"Un administrador {INSTITUCION.de_la_larga} actualizó el correo "
            "de tu cuenta en Mabel.\n\n"
            f"A partir de ahora inicias sesión con: {correo_nuevo}\n"
            f"Antes usabas: {correo_anterior}\n\n"
            "Tu contraseña no cambió, y tus conversaciones, tu check-in y tu "
            "consentimiento siguen igual.\n\n"
            "Si no pediste este cambio, escribe a la universidad cuanto antes."
        )
        parrafo = (
            f"Un administrador {_html(INSTITUCION.de_la_larga)} actualiz&oacute; el "
            "correo de tu cuenta en Mabel. A partir de ahora inicias sesi&oacute;n con esta "
            "direcci&oacute;n."
        )
    else:
        asunto = "Tu cuenta de Mabel ya no usa este correo"
        preheader = "Si no pediste este cambio, avisa a la universidad."
        titulo = "Tu correo cambió"
        cuerpo_txt = (
            f"{saludo}:\n\n"
            f"Un administrador {INSTITUCION.de_la_larga} cambió el correo de tu "
            "cuenta en Mabel. Esta dirección ya no sirve para iniciar sesión.\n\n"
            f"Esta dirección: {correo_anterior}\n"
            f"Se cambió por: {correo_nuevo}\n\n"
            "Tu contraseña no cambió, y tus conversaciones siguen intactas.\n\n"
            "Si NO pediste este cambio, escribe a la universidad cuanto antes: "
            "alguien más podría estar usando tu cuenta."
        )
        parrafo = (
            f"Un administrador {_html(INSTITUCION.de_la_larga)} cambi&oacute; el correo "
            "de tu cuenta en Mabel. <strong>Esta direcci&oacute;n ya no sirve para iniciar "
            "sesi&oacute;n.</strong>"
        )

    cuerpo = f"""<h1 class="t-titulo" style="margin:0 0 6px 0; font-family:{_DISPLAY}; font-size:26px; line-height:1.25; font-weight:700; color:{TINTA_900}; letter-spacing:-0.015em;">{titulo}</h1>
<p class="t-cuerpo" style="margin:0 0 22px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">
  {_html(saludo)}: {parrafo}
</p>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="caja-url" style="background-color:{TINTA_100}; border:1px solid {TINTA_200}; border-radius:10px; margin:0 0 22px 0;">
  <tr><td style="padding:14px 16px;">
    <p class="t-tenue" style="margin:0 0 6px 0; font-family:{_SANS}; font-size:12px; color:{TINTA_500};">Correo anterior</p>
    <p class="t-url" style="margin:0 0 14px 0; font-family:'SFMono-Regular', Consolas, Menlo, monospace; font-size:13px; color:{TINTA_600}; word-break:break-all;">{_html(correo_anterior)}</p>
    <p class="t-tenue" style="margin:0 0 6px 0; font-family:{_SANS}; font-size:12px; color:{TINTA_500};">Correo nuevo</p>
    <p class="t-url" style="margin:0; font-family:'SFMono-Regular', Consolas, Menlo, monospace; font-size:13px; color:{TINTA_600}; word-break:break-all;">{_html(correo_nuevo)}</p>
  </td></tr>
</table>

<p class="t-cuerpo" style="margin:0 0 18px 0; font-family:{_SANS}; font-size:14px; line-height:1.6; color:{TINTA_600};">
  Tu contrase&ntilde;a no cambi&oacute;, y tus conversaciones, tu check-in y tu consentimiento siguen igual.
</p>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="aviso" style="background-color:{AVISO_FONDO}; border:1px solid {AVISO_BORDE}; border-radius:10px;">
  <tr><td style="padding:14px 16px;">
    <p class="t-aviso" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.55; color:{AVISO_TEXTO};">
      <strong>&iquest;No pediste este cambio?</strong> Escribe a la universidad cuanto antes.
    </p>
  </td></tr>
</table>"""

    texto = cuerpo_txt + _PIE_EN_TEXTO

    return asunto, _envoltorio(preheader=preheader, titulo=asunto, cuerpo=cuerpo), texto


def _cuerpo_de_aviso(*, titulo: str, parrafos: list[str], recuadro: str) -> str:
    """Título, párrafos y un recuadro de aviso, todo en texto que pasa por `_html`."""
    lineas = [
        f'<h1 class="t-titulo" style="margin:0 0 6px 0; font-family:{_DISPLAY}; font-size:26px; line-height:1.25; font-weight:700; color:{TINTA_900}; letter-spacing:-0.015em;">{_html(titulo)}</h1>'
    ]
    for parrafo in parrafos:
        lineas.append(
            f'<p class="t-cuerpo" style="margin:0 0 18px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">{_html(parrafo)}</p>'
        )
    lineas.append(
        f"""<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="aviso" style="background-color:{AVISO_FONDO}; border:1px solid {AVISO_BORDE}; border-radius:10px;">
  <tr><td style="padding:14px 16px;">
    <p class="t-aviso" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.55; color:{AVISO_TEXTO};">{_html(recuadro)}</p>
  </td></tr>
</table>"""
    )
    return "\n".join(lineas)


# Lo que ve cada rol, dicho para quien lo recibe. Lo comparten el aviso de
# cambio de rol y el correo del alta: tienen que decir lo mismo.
_LO_QUE_VE_REVISION_CLINICA = (
    "Cuando inicies sesión irás a la bandeja de eventos de seguridad: los avisos de riesgo de los "
    "estudiantes y, en cada uno, el nombre y el correo de la persona, para que Bienestar pueda "
    "contactarla. Cada vez que consultes quién está detrás de un evento queda registrado, con tu "
    "nombre y la fecha."
)
_LO_QUE_VE_ADMINISTRACION = (
    "Al iniciar sesión verás el panel: usuarios, reportes, métricas, configuración y bitácora. No "
    "verás quién está detrás de los eventos de seguridad: eso solo lo ve revisión clínica."
)
_SI_NO_LO_ESPERABAS = "¿No esperabas este cambio? Escribe a la universidad cuanto antes."

# Un caso por cambio de rol que hace el sistema: (asunto, preheader, título, párrafos).
# `{saludo}` se sustituye en el primer párrafo.
_CAMBIOS_DE_ROL = {
    "revision_concedida": (
        "Ahora tienes acceso de revisión clínica en Mabel",
        "Al entrar verás la bandeja de eventos de seguridad.",
        "Tienes acceso de revisión clínica",
        [
            "{saludo}: un administrador de Mabel le dio a tu cuenta el rol de revisión clínica.",
            _LO_QUE_VE_REVISION_CLINICA,
        ],
    ),
    "revision_retirada": (
        "Ya no tienes acceso de revisión clínica en Mabel",
        "Tu cuenta deja de ver la bandeja de eventos de seguridad.",
        "Tu acceso de revisión clínica terminó",
        [
            "{saludo}: un administrador de Mabel le quitó a tu cuenta el rol de revisión clínica. "
            "Desde ahora no verás la bandeja de eventos de seguridad ni el nombre de ningún estudiante.",
            "Lo que atendiste y lo que consultaste sigue registrado. Tu cuenta sigue existiendo, ahora "
            "como cuenta de estudiante.",
        ],
    ),
    "administracion_creada": (
        "Se creó tu cuenta de administración en Mabel",
        "Al entrar verás el panel de administración.",
        "Tienes una cuenta de administración",
        [
            "{saludo}: se creó una cuenta de administración de Mabel con este correo. Se configuró "
            "desde el servidor, no desde el panel.",
            _LO_QUE_VE_ADMINISTRACION,
            "La contraseña inicial te la da quien administra el servidor. Cámbiala al entrar, en "
            "«Cambiar contraseña», al pie del menú.",
        ],
    ),
    "administracion_concedida": (
        "Tu cuenta de Mabel ahora es de administración",
        "Al entrar verás el panel de administración.",
        "Tu cuenta ahora es de administración",
        [
            "{saludo}: tu cuenta en Mabel ahora es de administración. Se configuró desde el servidor, "
            "no desde el panel.",
            _LO_QUE_VE_ADMINISTRACION + " Entras con tu contraseña de siempre.",
        ],
    ),
}


def aviso_de_cambio_de_rol(*, nombre: str | None, cambio: str) -> tuple[str, str, str]:
    """Aviso a la persona cuyo rol cambió (decisión 17c del PO, 2026-10-13).

    `cambio` es una clave de `_CAMBIOS_DE_ROL`. Va a la cuenta afectada y a
    nadie más, y no lleva el motivo —es la justificación para la bitácora y
    puede contener datos internos— ni quién hizo el cambio. Tampoco enlaces:
    como el aviso de cambio de correo, si el cambio no se esperaba la vía es
    escribir a la universidad.
    """
    asunto, preheader, titulo, plantillas = _CAMBIOS_DE_ROL[cambio]
    saludo = f"Hola, {nombre}" if nombre else "Hola"
    parrafos = [plantillas[0].format(saludo=saludo), *plantillas[1:]]
    cuerpo = _cuerpo_de_aviso(titulo=titulo, parrafos=parrafos, recuadro=_SI_NO_LO_ESPERABAS)
    texto = "\n\n".join([*parrafos, _SI_NO_LO_ESPERABAS]) + _PIE_EN_TEXTO
    return asunto, _envoltorio(preheader=preheader, titulo=asunto, cuerpo=cuerpo), texto


def alta_de_revision_clinica(*, nombre: str | None, enlace: str, caduca_en_horas: int) -> tuple[str, str, str]:
    """Correo del alta de revisión clínica desde el panel (decisión 36, 2026-10-17).

    La cuenta ya existe, con el rol y sin una contraseña que nadie conozca: el
    enlace es la única forma de entrar. Dice cuánto dura, y qué hacer cuando
    caduque, porque la persona puede tardar en abrirlo.
    """
    saludo = f"Hola, {nombre}" if nombre else "Hola"
    asunto = "Te dieron acceso de revisión clínica en Mabel"
    preheader = f"Elige tu contraseña. El enlace caduca en {caduca_en_horas} horas."
    entrada = f"{saludo}: un administrador de Mabel creó una cuenta de revisión clínica con este correo. Para entrar, elige tu contraseña."
    caducidad = (
        f"El enlace caduca en {caduca_en_horas} horas. Después, pide uno nuevo con «¿Olvidaste tu "
        "contraseña?» en la pantalla de inicio de sesión."
    )
    si_no = (
        "¿No esperabas este correo? No tienes que hacer nada: sin elegir una contraseña, nadie puede "
        "entrar con esta cuenta. Si te preocupa, escribe a la universidad."
    )

    cuerpo = f"""<h1 class="t-titulo" style="margin:0 0 6px 0; font-family:{_DISPLAY}; font-size:26px; line-height:1.25; font-weight:700; color:{TINTA_900}; letter-spacing:-0.015em;">Elige tu contrase&ntilde;a</h1>
<p class="t-cuerpo" style="margin:0 0 24px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">{_html(entrada)}</p>

{_boton(enlace=_html(enlace), etiqueta="Elegir mi contrase&ntilde;a")}

<p class="t-tenue" style="margin:18px 0 8px 0; font-family:{_SANS}; font-size:12px; line-height:1.6; color:{TINTA_500};">
  &iquest;El bot&oacute;n no funciona? Copia esta direcci&oacute;n en tu navegador:
</p>
<div class="caja-url" style="background-color:{TINTA_100}; border:1px solid {TINTA_200}; border-radius:8px; padding:12px 14px; margin:0 0 26px 0;">
  <a href="{_html(enlace)}" class="t-url" style="font-family:'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size:12px; line-height:1.5; color:{TINTA_600}; text-decoration:none; word-break:break-all;">{_html(enlace)}</a>
</div>

<p class="t-cuerpo" style="margin:0 0 22px 0; font-family:{_SANS}; font-size:14px; line-height:1.6; color:{TINTA_600};">{_html(_LO_QUE_VE_REVISION_CLINICA)}</p>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="aviso" style="background-color:{AVISO_FONDO}; border:1px solid {AVISO_BORDE}; border-radius:10px; margin:0 0 22px 0;">
  <tr><td style="padding:14px 16px;">
    <p class="t-aviso" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.55; color:{AVISO_TEXTO};">{_html(caducidad)}</p>
  </td></tr>
</table>

<hr class="separador" style="border:0; border-top:1px solid {TINTA_200}; margin:0 0 18px 0;" />

<p class="t-tenue" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.6; color:{TINTA_500};">{_html(si_no)}</p>"""

    texto = (
        "\n\n".join(
            [entrada, f"Abre esta dirección para elegirla:\n{enlace}", _LO_QUE_VE_REVISION_CLINICA, caducidad, si_no]
        )
        + _PIE_EN_TEXTO
    )
    return asunto, _envoltorio(preheader=preheader, titulo=asunto, cuerpo=cuerpo), texto


def resumen_diario_de_eventos(
    *, nombre: str | None, pendientes: int, enlace: str, hora_de_envio: int
) -> tuple[str, str, str]:
    """El resumen diario a revisión clínica: cuántos eventos hay sin revisar (cambio `resumen-diario-al-revisor`).

    Devuelve `(asunto, html, texto)`. Lleva el recuento, el nombre de quien lo
    recibe —el suyo, no el de nadie más—, un enlace a la bandeja y los textos
    fijos de abajo, y **nada** del estudiante ni del evento: ni nombres, ni
    correos, ni mensajes, ni gravedad, ni día u hora. Es la fila 11 del plan de
    cierre; `tests/test_resumen_diario_al_revisor.py` busca en el correo
    generado cualquier cifra que no sea el recuento, la hora de envío y las del
    pie compartido. Quien necesite más, abre la bandeja: allí la consulta de la
    identidad queda registrada.

    El texto dice lo que el correo es y lo que no: llega una vez al día, no es
    una alerta en tiempo real, un evento puede esperar hasta un día, y el panel
    es la fuente. Es el riesgo que el PO aceptó (§3 del plan, fila 11); el
    correo no lo disimula ni promete más.

    `hora_de_envio` es la hora de Bogotá de la constante del guion, para que el
    texto no repita el número por su cuenta.
    """
    saludo = f"Hola, {nombre}" if nombre else "Hola"
    cantidad = (
        "1 evento de seguridad sin revisar" if pendientes == 1 else f"{pendientes} eventos de seguridad sin revisar"
    )
    asunto = f"Hay {cantidad} en Mabel"
    preheader = "Entra a la bandeja para ver los eventos. Este correo no trae datos de ningún estudiante."
    titulo = "Eventos de seguridad sin revisar"
    avisa = f"{saludo}: hay {cantidad} en la bandeja de Mabel."
    solo_cuenta = (
        "Este correo solo dice cuántos hay: no trae nombres, mensajes ni horas de ningún estudiante. "
        "Para ver los eventos y atenderlos, entra a la bandeja."
    )
    recuadro = (
        f"Este resumen llega una vez al día, a las {hora_de_envio}:00 (hora de Bogotá), y solo cuando hay "
        "eventos sin revisar. No es una alerta en tiempo real: un evento puede esperar hasta un día. "
        "El panel es la fuente: si no recibes este correo, no significa que no haya eventos."
    )

    cuerpo = f"""<h1 class="t-titulo" style="margin:0 0 6px 0; font-family:{_DISPLAY}; font-size:26px; line-height:1.25; font-weight:700; color:{TINTA_900}; letter-spacing:-0.015em;">{_html(titulo)}</h1>
<p class="t-cuerpo" style="margin:0 0 18px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">{_html(avisa)}</p>
<p class="t-cuerpo" style="margin:0 0 24px 0; font-family:{_SANS}; font-size:15px; line-height:1.65; color:{TINTA_600};">{_html(solo_cuenta)}</p>

{_boton(enlace=_html(enlace), etiqueta="Abrir la bandeja")}

<p class="t-tenue" style="margin:18px 0 8px 0; font-family:{_SANS}; font-size:12px; line-height:1.6; color:{TINTA_500};">
  &iquest;El bot&oacute;n no funciona? Copia esta direcci&oacute;n en tu navegador:
</p>
<div class="caja-url" style="background-color:{TINTA_100}; border:1px solid {TINTA_200}; border-radius:8px; padding:12px 14px; margin:0 0 26px 0;">
  <a href="{_html(enlace)}" class="t-url" style="font-family:'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size:12px; line-height:1.5; color:{TINTA_600}; text-decoration:none; word-break:break-all;">{_html(enlace)}</a>
</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="aviso" style="background-color:{AVISO_FONDO}; border:1px solid {AVISO_BORDE}; border-radius:10px;">
  <tr><td style="padding:14px 16px;">
    <p class="t-aviso" style="margin:0; font-family:{_SANS}; font-size:13px; line-height:1.55; color:{AVISO_TEXTO};">{_html(recuadro)}</p>
  </td></tr>
</table>"""

    texto = "\n\n".join([avisa, solo_cuenta, f"Abre la bandeja:\n{enlace}", recuadro]) + _PIE_EN_TEXTO
    return asunto, _envoltorio(preheader=preheader, titulo=asunto, cuerpo=cuerpo), texto
