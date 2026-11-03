# Consentimiento informado v3.2 — borrador para publicar

> **Publicado en producción como versión 3.4 el 2026-11-02.** El texto es el bloque «Texto para pegar en el panel» de este documento, con la línea de versión cambiada a «Versión 3.4». La 3.2 se publicó primero con el documento entero, notas internas incluidas, y la 3.3 fue un paso intermedio: las dos se archivaron sin que nadie las aceptara. Una versión publicada no se edita, así que la siguiente revisión del texto será la 3.5.

**Estado**: redactado el 2026-09-17 como 3.1, **realineado el 2026-10-17** con las decisiones del plan de cierre (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §2) y el **2026-10-18** con las del estudio (63 a 66: una sola encuesta final, fuera de la aplicación). **Se publica como 3.2**, porque la 3.1 ya está publicada: el borrador del 2026-09-17, con valores provisionales, lleva activo en producción desde el 2026-09-18. Este documento decía, por error, que no se había publicado; se comprobó en la base el 2026-11-01. **No es el texto definitivo**: faltan los cinco datos del PO, listados abajo.

## Por qué existe este documento

La v3.1 está **activa en producción** desde el 2026-09-18 con valores de relleno (la tabla de abajo) y con promesas que ya no son ciertas: la rúbrica y los dos cuestionarios del estudio. Además, desde entonces cambió lo que el sistema hace con los datos: qué modelo responde, cómo se detecta el riesgo, qué ve cada rol del equipo y cuánto duran las notas de Bienestar. Un consentimiento tiene que decir lo que el sistema hace el día en que se firma, ni más ni menos. Este documento es ese texto y, al final, la tabla que ata cada promesa a la línea de código que la cumple.

**No hace falta ningún SQL para activarla.** Una versión no se edita en sitio: se crea la 3.2 en `/admin/config` §01 y se publica, lo que archiva la 3.1 sola. El servidor **rechaza publicar** un texto que conserve marcadores en mayúsculas entre corchetes, y dice cuál.

## Qué falta (los cinco datos del PO, decisión 12)

Ya es real y verificable, por los documentos radicados ante el comité de ética el 28/11/2025 (`CCVI-GU-003-FM-001` y `FM-007`): el título del protocolo, el radicado `IS25103` y los tres investigadores.

| Dato | Dónde va | Lo que hay hoy (relleno) |
|---|---|---|
| Buzón de contacto real, que alguien lea | Puntos 9 y 11 | `mabel.ia@umb.edu.co` |
| Correo del comité de ética, que **no** puede ser el del equipo | Punto 11 | `comite.etica@umb.edu.co` |
| Plazo de conservación de los datos del estudio, el que fije el comité | Punto 10 | `cinco años tras la publicación de la tesis` |
| Acta de aval: número y fecha | Cabecera | «acta de aval pendiente de emisión» |
| Asesor que figura: Hans Walter Acero De La Parra (compromiso de confidencialidad) o Jader Jesús Jácome Solano (portada de la tesis) | Cabecera | Hans Walter Acero De La Parra |

El acta todavía no existe: el PDF que hay es el **formato en blanco**, sin número, fecha ni firma, y sin marcar si el estudio es «sin riesgo» o «con riesgo mínimo». El punto 8 afirma riesgo mínimo; esa casilla la marca el comité.

**La duda de método sobre la rúbrica quedó resuelta** (decisiones 63 y 64, 2026-10-18). El punto 7 decía que el equipo podría evaluar algunas respuestas de Mabel con una rúbrica, y el punto 6 lo preveía como única excepción a que nadie del equipo vea el contenido. Ya no hay rúbrica: la empatía la valoran los estudiantes en la encuesta final, y la aplicación deja de cargar resultados del estudio. Se quitaron la frase del punto 7 y la excepción del punto 6.

## Qué cambia respecto de la v3.1 publicada

Lo que la 3.1 ya cambiaba respecto de la 3.0 se mantiene:
1. **Eliminar la cuenta.** La bitácora conserva un identificador interno de la cuenta, que ya no se puede resolver a ninguna persona, sin correo, nombre ni IP.
2. **«Conocer qué datos tuyos existen».** La exportación entrega perfil, consentimiento, preferencias y recuentos, no el texto de las conversaciones.
3. **Conservación**, en puntos separados por plazo y base legal.

Lo que entra con la 3.2:

4. **Quién responde (punto 4).** El estudio va con el modelo propio, Mabel v1, servido en Modal (decisión 38). Gemini queda como respaldo que el administrador activa si Modal falla (decisión 31). Antes el texto decía que todo iba a Google, que era lo cierto en septiembre.
5. **La detección en dos capas (punto 5, decisión 21).** También cuenta como señal que Mabel recomiende una línea de crisis.
6. **Bienestar no vigila en tiempo real (punto 5, decisiones 11 y 44).** Revisa en su horario y recibe un resumen por la mañana cuando hay eventos sin revisar. Un evento grave puede esperar hasta un día; el texto lo dice y manda al SOS.
7. **Qué ve quien administra (puntos 5 y 6).** Ve que hubo un evento y su día, sin identidad, sin hora y sin conversación (decisiones 15, 16, 32 y 33). Del check-in no ve nada (decisión 35).
8. **El check-in (punto 3, decisión 35).** Se usa en la conversación y, para quien participa en el estudio, entra en las cifras de la tesis sin nombre, una sola vez, al cierre.
9. **Las notas de Bienestar (puntos 5 y 10, decisión 18).** Se borran a los 180 días, o antes si se elimina la cuenta.
10. **Lo que guarda el navegador (punto 3).** La lista de conversaciones para verla sin conexión, que se borra al salir, al entrar otra cuenta o al borrar las conversaciones.
11. **Borrar todo el historial (puntos 8 y 9).** Ahora existe de verdad: «Borrar todas mis conversaciones», en Ajustes → Mis datos (decisión 39).
12. **Los reportes (punto 6).** Quien administra lee el motivo y el comentario de un reporte, que escribe el estudiante, pero no la conversación.
13. **El estudio (puntos 6 y 7, decisiones 63 a 66).** En vez de dos cuestionarios y una rúbrica, una sola encuesta al terminar el piloto, en Google Forms, de unos cinco minutos, que registra el correo de quien responde y no pregunta por problemas personales ni por lo conversado. Responderla es voluntario y aparte del alcance que se elige en el punto 7: el formulario lleva su propio texto de presentación, y lo que se envía es lo único que la tesis usa de él. El punto 6 ya no tiene excepción: nadie del equipo ve el contenido de las conversaciones.
14. **Los nombres de las dos opciones (punto 7).** Los que el estudiante lee al elegir en la pantalla de consentimiento: «Solo para acompañarte» y «También para el estudio de la universidad». El texto seguía con los anteriores, «Solo uso» y «Uso + mejora anónima», que la pantalla retiró porque la primera sonaba a renuncia y la segunda no nombraba el estudio.

**Sale el antiguo punto 8, «Lo que ya recogimos antes de esta versión».** Contaba a quienes firmaron la v1.0 o la v2.0 lo que aquel texto no decía. Con la limpieza completa de producción antes del estudio (decisión 5), nadie que firme la 3.2 en el estudio habrá usado una versión anterior. Si la limpieza no se hiciera, ese punto tiene que volver tal cual estaba (historial de git, este documento antes del 2026-10-17, cuando se llamaba CONSENTIMIENTO_v3.1.md). Los puntos siguientes se renumeran.

---

## Texto para pegar en el panel

**Título**: `Consentimiento informado para participar en Mabel IA`
**Versión**: `3.2`

```
CONSENTIMIENTO INFORMADO

Proyecto: Implementación en la Nube de una IA con Tecnología NLP, Entrenada
Internamente para el apoyo de Salud Mental Estudiantil en la UMB (Mabel IA)
Institución: Universidad Manuela Beltrán (UMB), Bogotá, Colombia
Radicado del protocolo: IS25103
Investigadores: William Andrés Peña Vargas, Santiago Enrique Amézquita Gómez
y Samith Shekina Amariles Nieto — estudiantes de Ingeniería de Software
Asesor académico: Hans Walter Acero De La Parra
Aval del comité de ética: protocolo radicado ante el Comité de Ética de la
Unidad Académica; acta de aval pendiente de emisión
Versión 3.2 — en vigor desde el día de su publicación


1. POR QUÉ TE PEDIMOS ESTO

Te invitamos a usar Mabel IA y, si quieres, a que tu uso ayude a un estudio de
la Universidad Manuela Beltrán. Antes de decidir, lee esto con calma. Puedes
preguntar lo que quieras antes de aceptar, y puedes decir que no sin que eso
te traiga ninguna consecuencia académica ni de ningún otro tipo.


2. QUÉ ES MABEL, Y QUÉ NO ES

Mabel es un programa de computador que conversa contigo sobre tu bienestar
emocional. Está pensada para acompañarte y darte información útil.

Mabel NO es una psicóloga, NO es un tratamiento y NO reemplaza la atención de
un profesional de la salud. No emite diagnósticos. Si estás pasando por algo
que necesita atención profesional, búscala: en la universidad, en tu EPS, o
llamando a las líneas que aparecen en la aplicación.

Si en algún momento estás en peligro, abre el botón SOS de la aplicación: ahí
están siempre las líneas de ayuda vigentes. Si la aplicación no pudiera
mostrártelas, marca la Línea 106, de apoyo psicológico, o la 123 si es una
emergencia: son gratuitas, atienden las 24 horas y funcionan desde cualquier
teléfono.


3. QUÉ DATOS SE RECOGEN

- Tu correo institucional y el nombre que elijas mostrar.
- Lo que escribes o dictas en tus conversaciones con Mabel, y lo que ella
  responde, siempre que tengas activada la opción de guardar historial. Si la
  desactivas, tus conversaciones no se guardan: tu navegador las recuerda solo
  mientras las tienes abiertas.
- Tus respuestas al check-in emocional, si decides responderlo. Mabel las usa
  para conversar contigo. Si participas en el estudio (punto 7), entran
  también en las cifras de la tesis, sin tu nombre, una sola vez, al cierre.
  Ningún panel del equipo las muestra.
- Tus preferencias de uso y datos técnicos básicos (fechas de conexión,
  tiempos de respuesta del sistema).

Para que puedas ver tu lista de conversaciones sin conexión, tu navegador
guarda una copia temporal de ella. Se borra cuando cierras sesión, cuando
otra cuenta entra en ese mismo navegador y cuando borras todas tus
conversaciones.

Lo que le cuentas a Mabel sobre tu estado emocional es, según la Ley 1581 de
2012, un DATO SENSIBLE. Eso significa dos cosas: que recibe protección
reforzada, y que NO ESTÁS OBLIGADO A ENTREGARLO. Puedes usar Mabel contando
solo lo que quieras contar, y puedes desactivar el guardado de tu historial
en Ajustes en cualquier momento.


4. QUIÉN PROCESA TUS CONVERSACIONES

Para responderte, Mabel envía el texto de tu conversación a su modelo de
inteligencia artificial. Es un modelo propio del proyecto, que funciona en
servidores alquilados a la empresa Modal Labs, en Estados Unidos, fuera de
Colombia. Si ese servicio falla, el equipo puede pasar mientras tanto a un
modelo de respaldo operado por Google (Google LLC), también fuera de
Colombia. En los dos casos hay una transferencia internacional de datos en
los términos de la Ley 1581 de 2012, y al aceptar este documento la
autorizas expresamente.

Si usas el modo de voz en el navegador Chrome, el audio de lo que dictas
también se envía a Google para convertirlo en texto. Si prefieres evitarlo,
escribe en lugar de dictar.

Si en el futuro el proyecto cambia de proveedor de inteligencia artificial, se
publicará una versión nueva de este documento y se te pedirá aceptarla antes
de seguir usando Mabel.


5. QUÉ PASA SI EL SISTEMA DETECTA UNA SEÑAL DE RIESGO

Mabel revisa automáticamente tus mensajes en busca de expresiones asociadas a
riesgo emocional. También cuenta como señal que sea Mabel quien te recomiende
llamar a una línea de crisis. Cuando eso pasa:

- Se te muestran de inmediato las líneas de ayuda en pantalla.
- Queda registrado un evento interno con la fecha, el tipo de señal y las
  palabras que la activaron. NO se guarda una copia aparte de tu mensaje en
  ese registro, y a los 30 días se borra también la referencia que permitía
  localizar el mensaje original.
- Personal de Bienestar Universitario de la UMB, y solo ese personal, puede
  ver tu nombre y tu correo junto a ese evento, para poder comunicarse
  contigo si lo considera necesario. Cada vez que alguien consulta tu
  identidad queda registrado quién fue y cuándo. Las notas que ese personal
  escriba sobre el evento se borran a los 180 días, o antes si eliminas tu
  cuenta.
- Quien administra el sistema ve que hubo un evento y de qué día, pero no
  quién eres, ni la hora, ni de qué conversación salió.

Bienestar NO vigila la aplicación en tiempo real: revisa los eventos en su
horario y recibe cada mañana un aviso cuando hay eventos sin revisar. Puede
pasar hasta un día antes de que alguien vea el tuyo. Si estás en peligro, no
esperes a que te contacten: abre el botón SOS y llama.

Estos eventos sirven para que el sistema funcione y para el seguimiento de
Bienestar, con todos los estudiantes. En la tesis solo entran, sin tu nombre
y como cifras, los de quienes eligen participar en el estudio (punto 7).

Esta revisión es automática y no es infalible: puede pasar por alto señales
reales y puede activarse sin que estés en riesgo.


6. QUIÉN PUEDE VER TUS CONVERSACIONES

El contenido de tus conversaciones con Mabel NO se muestra en ningún panel
administrativo, a ninguna persona del equipo, en ningún rol. Quienes
administran el sistema ven recuentos, fechas y tu correo parcialmente oculto,
nunca lo que escribiste. Tampoco se evalúan respuestas de Mabel de tus
conversaciones: no hay ninguna excepción.

Si reportas una respuesta de Mabel, el equipo lee el motivo y el comentario
que escribas en el reporte, pero no la conversación.

El personal de Bienestar descrito en el punto 5 ve tu identidad junto a un
evento de riesgo, pero tampoco ve el texto de tus mensajes.


7. LA PARTE VOLUNTARIA: EL ESTUDIO

Al final de este documento eliges entre dos opciones. Las dos te dan acceso
completo a Mabel; la diferencia está en si tus datos alimentan el estudio.

  SOLO PARA ACOMPAÑARTE
  Tus datos se usan únicamente para que Mabel funcione contigo. No entran en
  ningún análisis, ni en las métricas del estudio, ni en la tesis.

  TAMBIÉN PARA EL ESTUDIO DE LA UNIVERSIDAD
  Además de lo anterior, autorizas que tus datos, sin tu nombre ni tu correo,
  se incluyan en los análisis agregados del estudio y en los resultados de la
  tesis. Nunca se publicará nada que permita identificarte.

Elegir «Solo para acompañarte» no limita en nada tu acceso a Mabel, y puedes
cambiar de opinión después: si lo eliges más tarde, tu historial deja de
contar para la investigación, también lo anterior.

Al terminar el piloto, el equipo te invitará a responder una encuesta breve,
de unos cinco minutos, en Google Forms. Pregunta qué te pareció Mabel: si fue
fácil de usar y útil, cómo te trató y qué mejorarías. No pregunta
por tus problemas ni por lo que conversaste. Responderla es voluntario, y
aparte de la opción que elijas aquí: el formulario te explica antes de empezar
qué recoge. Registra el correo con el que respondes, para que conste que eres
estudiante de la UMB; ese correo no se publica, las respuestas se analizan en
conjunto y sin tu nombre, y Google procesa lo que envías en el formulario.


8. RIESGOS Y BENEFICIOS

Esta investigación es de RIESGO MÍNIMO según la Resolución 8430 de 1993.

El riesgo principal es que hablar de tu estado emocional puede resultarte
incómodo o remover cosas difíciles. Puedes detener la conversación cuando
quieras, y en cualquier momento tienes a un clic las líneas de ayuda.

No recibirás pago ni calificación por participar. El beneficio esperado es
tener un espacio de acompañamiento disponible, y contribuir a que la
universidad entienda mejor cómo apoyar la salud mental de sus estudiantes.


9. TUS DERECHOS

Conforme a la Ley 1581 de 2012 y al Decreto 1377 de 2013, puedes en cualquier
momento y de forma gratuita:

- Conocer qué datos tuyos existen y cómo se están usando. Desde Ajustes → Mis
  datos puedes descargar, en JSON o CSV, tu perfil, tu consentimiento, tus
  preferencias y cuántas conversaciones, mensajes y reportes tienes. Si
  quieres además una copia del contenido de tus conversaciones, pídela al
  correo del punto 11 y se te entregará.
- Corregirlos si están equivocados o incompletos.
- Revocar esta autorización o pedir que tus datos se eliminen.
- Presentar quejas ante la Superintendencia de Industria y Comercio.

Desde Ajustes puedes, tú mismo y sin pedir permiso: desactivar el guardado de
tu historial, borrar conversaciones concretas, borrar todas tus
conversaciones de una vez, revocar este consentimiento o eliminar tu cuenta
por completo.

Al eliminar tu cuenta se borran de forma definitiva tus conversaciones, tus
check-ins, tus preferencias y tus datos de cuenta, y también las notas que
Bienestar haya escrito sobre tus eventos. Se conserva un registro técnico de
qué acciones ocurrieron y cuándo —sin tu nombre, sin tu correo y sin tu
dirección de conexión—, porque la ley exige poder demostrar que el
tratamiento de datos se hizo correctamente.

Retirarte del estudio o eliminar tu cuenta NO tiene ninguna consecuencia
académica ni afecta tu relación con la universidad.


10. CUÁNTO TIEMPO SE CONSERVAN TUS DATOS

- Tus conversaciones: mientras tengas la cuenta activa y mantengas activado el
  guardado de historial. Si lo desactivas, las borras o eliminas tu cuenta,
  desaparecen.
- Los eventos de riesgo del punto 5: se conservan para que Bienestar pueda
  hacer seguimiento, y a los 30 días pierden la referencia al mensaje que los
  originó. Si eliminas tu cuenta, dejan de estar asociados a ti.
- Las notas de Bienestar sobre esos eventos: 180 días desde que se escribe
  cada una, o hasta que elimines tu cuenta, si es antes.
- Los datos del estudio, ya agregados y sin identificarte: cinco años tras
  la publicación de la tesis, con fines de verificación académica.


11. A QUIÉN PREGUNTAR

Para cualquier duda sobre el proyecto, o para ejercer los derechos del punto
9, escribe a mabel.ia@umb.edu.co.

Para dudas sobre tus derechos como participante, escribe al comité de ética:
comite.etica@umb.edu.co.


12. DECLARACIÓN

Al marcar la casilla de aceptación declaro que:

- He leído este documento y he podido resolver mis dudas.
- Entiendo que Mabel es un programa de computador y no reemplaza la atención
  de un profesional de la salud.
- Entiendo que Bienestar no vigila la aplicación en tiempo real y que, si
  estoy en peligro, debo usar el botón SOS.
- Entiendo que mis conversaciones se procesan en servidores fuera de
  Colombia, los del modelo de Mabel y, si ese falla, los de Google, y lo
  autorizo.
- Elijo libremente el alcance que autorizo entre las dos opciones del
  punto 7, y sé que participar es voluntario y que puedo retirarme cuando
  quiera, sin consecuencias.
```

---

## Cada promesa, contra lo que hace el código

Esta tabla es la razón de ser del documento: que no vuelva a haber un texto que dice una cosa y un sistema que hace otra. Las filas marcadas con † dependen de cambios del plan de cierre que entran a la vez que este texto (A4 `sesion-y-cabeceras`, B1 `deteccion-en-dos-capas`, B3 `resumen-diario-al-revisor` y el retiro del estudio de la decisión 63): antes de publicar, comprobar que están desplegados.

| Punto | Lo que promete | Dónde se cumple |
|---|---|---|
| 2 | Las líneas del SOS son las vigentes | `system_config.sos_hotline_numbers` → panel SOS y bloque de líneas del prompt; respaldo 106/123/155 en `services/chat/lineas_de_crisis.py` |
| 3 | Sin historial no se guarda la conversación | `save_history=false`: el servidor no guarda mensajes; el cliente firma los turnos en memoria (`app/core/firma_de_turnos.py`) |
| 3 | El check-in, en la tesis sin nombre y al cierre; ningún panel lo muestra | `backend/scripts/checkins_de_la_tesis.py`; `tests/test_checkin_fuera_del_panel.py` |
| 3 | † La copia del navegador se borra al salir, al entrar otra cuenta y al borrar todas las conversaciones | Purga de las cachés de la API (A4, grupos 3 y 5) |
| 4 | El modelo propio en Modal; Google solo como respaldo | `system_config.llm_provider_active` (`mabel_gemma4` → Modal; `gemini` → Google), elegido por el administrador en Configuración |
| 5 | † También cuenta que Mabel recomiende una línea de crisis | Segunda capa de detección (B1) |
| 5 | No se guarda copia del mensaje en el evento | `safety_events.payload` guarda `message_id`, no contenido |
| 5 | A los 30 días se borra la referencia | `scripts/redact_old_message_ids.py`, `RETENTION_DAYS = 30`, cron diario |
| 5 | Cada consulta de identidad queda registrada | `view_student_identity` en `audit_logs` |
| 5 | † Las notas de Bienestar se borran a los 180 días y al eliminar la cuenta | `scripts/redact_old_message_ids.py` y los dos caminos de borrado (A4, grupo 9) |
| 5 | Quien administra ve el día, sin identidad, hora ni conversación | `services/admin/safety_events_service.py` (A2 y A3a); `tests/test_eventos_sin_llaves.py`, `tests/test_eventos_sueltos.py` |
| 5 | † Aviso a Bienestar cada mañana con eventos sin revisar | Servicio cron del resumen diario, 7:00 de Bogotá (B3) |
| 5 | En la tesis, solo los eventos de quien participa | `backend/scripts/cifras_de_seguridad_de_la_tesis.py` |
| 6 | Ningún panel muestra el contenido | `tests/test_admin_no_message_content.py` lo impide en los esquemas |
| 6 | Del reporte se ve el motivo y el comentario, no la conversación | `services/admin/reports_service.py` (D-03) |
| 7 | «Solo para acompañarte» no limita el acceso, y elegirlo después saca lo anterior | `research_eligibility_repository.py` (hasta el 2026-11-03, `consent_eligibility.py`): el último alcance elegido decide el estudio, no el acceso |
| 6, 7 | † La aplicación no carga resultados del estudio ni evalúa respuestas de Mabel | Sin la página «Cargar datos del estudio», sin la pestaña Estudio y sin las tablas `survey_responses` y `empathy_ratings` (decisión 63; cliente y servidor salen juntos) |
| 9 | La exportación entrega perfil, consentimiento, preferencias y recuentos | `account_service.export_data` |
| 9 | † Borrar todas las conversaciones desde Ajustes | `DELETE /users/me/messages` con «CONFIRMAR» (A4, grupo 5) |
| 9 | Al eliminar, se conserva qué pasó y cuándo, no quién | `audit_service.anonimizar_bitacora` |
| 10 | Las conversaciones desaparecen al borrar la cuenta | `DELETE /users/me`, CASCADE sobre sesiones y mensajes |

## Antes de publicar

1. **Sustituir los datos que siguen de relleno** por los reales (tabla de arriba). El servidor no protege aquí: no hay marcadores que detectar, así que un valor de relleno se publica sin una sola queja.
2. **Comprobar las filas †** de la tabla anterior en producción.
3. Publicar **fuera del horario de uso**: es un cambio de estado global y nadie recibe aviso. Quien tenga sesión abierta pasa por la pantalla de nueva versión en su siguiente petición, sin perder acceso, historial ni elegibilidad.
4. **Radicar la enmienda ante el comité** (`CCVI-GU-003-FM-006`). El formato de aval dice que «cualquier cambio de fondo en el protocolo y/o consentimientos … se considera una enmienda», y tiene una casilla literal: «Requiere nuevo consentimiento informado: SÍ/NO — relacione la versión anterior y fecha del nuevo». Esta es un SÍ.
5. **No hace falta esperar al comité para publicarla.** El mismo formato dice: «cuando la enmienda involucre la seguridad del sujeto de investigación, esta debe ser aplicada inmediatamente, de acuerdo al concepto y previa aprobación del asesor o investigador principal». Decirle al estudiante que Bienestar no vigila en tiempo real, quién procesa sus conversaciones y qué ve cada rol es seguridad del sujeto. El camino limpio: visto bueno del asesor por escrito → publicar → radicar la enmienda en paralelo.
6. **No hay marcha atrás desde el panel**: no se puede reactivar una versión archivada. Una errata en la 3.2 se corrige con una 3.3, y todos vuelven a firmar.
7. **Si se cambia el motor activo a Gemini durante el estudio** (Configuración → Modelo de lenguaje), el punto 4 ya lo cubre: no hace falta otra versión.
