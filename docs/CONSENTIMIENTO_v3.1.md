# Consentimiento informado v3.1 — borrador para publicar

**Estado**: redactado el 2026-09-17, **valores provisionales quemados el 2026-09-18** para dejar una base cargable. Sin marcadores: el servidor lo acepta. **No es el texto definitivo** — cinco valores son de relleno y están listados abajo. No publicado.

## Por qué existe este documento

La v3.0 está **activa en producción** desde el 2026-09-15 con cinco marcadores sin rellenar. Es un texto legalmente completo salvo por esos huecos, así que lo que hace falta no es reescribirlo sino cerrarlo — y, de paso, corregir tres frases que prometían más de lo que el sistema cumplía.

No existe forma de editar una versión en sitio: el camino es crear la 3.1 en `/admin/config` §01, publicarla (eso archiva la 3.0 sola) y listo. Desde el 2026-09-17 el servidor **rechaza publicar** un texto que conserve marcadores en mayúsculas entre corchetes, así que si se te olvida rellenar uno, no se publica: te lo dice y lo nombra.

## Qué es real y qué sigue siendo de relleno

Actualizado el 2026-09-18 con los documentos radicados ante el comité de ética el 28/11/2025 (`CCVI-GU-003-FM-001` y `FM-007`).

**Ya es real y verificable:**

| Dato | Valor | De dónde sale |
|---|---|---|
| Título del protocolo | «Implementación en la Nube de una IA con Tecnología NLP…» | Formato de aval y compromiso de confidencialidad |
| Radicado | `IS25103` | Ambos formatos |
| Investigadores | Peña Vargas, Amézquita Gómez, Amariles Nieto (estudiantes) | Compromiso de confidencialidad, firmado |
| Asesor | Hans Walter Acero De La Parra | Compromiso de confidencialidad |

**Sigue siendo de relleno — sustituir antes de que un estudiante lo lea:**

| Dónde | Lo que hay | Lo que debe decir |
|---|---|---|
| Puntos 8, 10 y 12 | `mabel.ia@umb.edu.co` | Un buzón real que alguien lea: por ahí se piden copias y borrados |
| Punto 12 | `comite.etica@umb.edu.co` | El correo real del comité, que **no** puede ser el del equipo |
| Punto 11 | `cinco años tras la publicación de la tesis` | El plazo que fije el comité |

**El acta de aval no existe todavía.** El PDF descargado es el **formato en blanco**: sin número de acta, sin fecha de sesión, sin firma del coordinador y sin marcar si el estudio es «sin riesgo» o «con riesgo mínimo» —el punto 9 de este texto ya afirma riesgo mínimo, y esa casilla la marca el comité, no nosotros—. Por eso la cabecera dice «radicado… acta pendiente», que es exactamente lo que se puede sostener hoy.

**Conflicto por resolver**: el compromiso de confidencialidad nombra asesor a Hans Walter Acero De La Parra; la portada de la tesis nombra a Jader Jesús Jácome Solano. En la cabecera puse el del documento firmado ante el comité. Confirmar cuál corresponde.

## Qué cambia respecto de la v3.0

**Tres frases que no eran exactas**, corregidas contra lo que el código hace hoy:

1. **Eliminar la cuenta.** La v3.0 decía que se borra todo. Es casi cierto: desde el 2026-09-17 la bitácora deja de guardar correo, nombres e IP, pero conserva un identificador interno de la cuenta —un número que ya no se puede resolver a ninguna persona dentro del sistema, porque la fila del usuario no existe—. La 3.1 lo dice.
2. **«Conocer qué datos tuyos existen».** La exportación entrega perfil, consentimiento, preferencias y cuántas conversaciones, mensajes y reportes hay; **no** el texto de las conversaciones. La 3.1 lo acota. *(Si algún día se amplía la exportación para incluirlas, esta frase vuelve a la forma general.)*
3. **Conservación.** La v3.0 mezclaba en un solo punto dos plazos con bases legales distintas. La 3.1 los separa y añade el que faltaba: los eventos de riesgo pierden la referencia al mensaje a los 30 días.

**Y tres añadidos de forma**: fecha de entrada en vigor, retención de los eventos de riesgo, y una nota sobre qué ocurre si cambia el proveedor del modelo.

**Y un punto nuevo, el 8: lo ya recogido.** Medido en producción el 2026-09-17: **nueve de los diez estudiantes reales tienen como consentimiento vigente un texto que no menciona ni el envío a Google ni la detección de riesgo** —siete firmaron la v2.0, que son diez caracteres de relleno, y dos la v1.0—. Volver a firmar autoriza de ahí en adelante, no lo que ya se recogió, y el sistema no tiene una casilla aparte para preguntarlo. El punto 8 lo resuelve sin código: lo cuenta en claro y ata la salida a un control que ya existe —elegir «Solo uso» excluye del estudio todo el historial del estudiante, incluido el anterior, porque la elegibilidad mira el último alcance elegido y no la versión firmada—.

---

## Texto para pegar en el panel

**Título**: `Consentimiento informado para participar en Mabel IA`
**Versión**: `3.1`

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
Versión 3.1 — en vigor desde el día de su publicación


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
  responde, siempre que tengas activada la opción de guardar historial.
- Tus respuestas al check-in emocional, si decides responderlo.
- Tus preferencias de uso y datos técnicos básicos (fechas de conexión,
  tiempos de respuesta del sistema).

Lo que le cuentas a Mabel sobre tu estado emocional es, según la Ley 1581 de
2012, un DATO SENSIBLE. Eso significa dos cosas: que recibe protección
reforzada, y que NO ESTÁS OBLIGADO A ENTREGARLO. Puedes usar Mabel contando
solo lo que quieras contar, y puedes desactivar el guardado de tu historial
en Ajustes en cualquier momento.


4. QUIÉN PROCESA TUS CONVERSACIONES

Para responderte, Mabel envía el texto de tu conversación a un modelo de
inteligencia artificial operado por Google (Google LLC), cuyos servidores
están fuera de Colombia. Esto constituye una transferencia internacional de
datos en los términos de la Ley 1581 de 2012, y al aceptar este documento la
autorizas expresamente.

Si usas el modo de voz en el navegador Chrome, el audio de lo que dictas
también se envía a Google para convertirlo en texto. Si prefieres evitarlo,
escribe en lugar de dictar.

Si en el futuro el proyecto cambia de proveedor de inteligencia artificial, se
publicará una versión nueva de este documento y se te pedirá aceptarla antes
de seguir usando Mabel.


5. QUÉ PASA SI EL SISTEMA DETECTA UNA SEÑAL DE RIESGO

Mabel revisa automáticamente los mensajes en busca de expresiones asociadas a
riesgo emocional. Si encuentra alguna:

- Se te muestran de inmediato las líneas de ayuda en pantalla.
- Queda registrado un evento interno con la fecha, el tipo de señal y las
  palabras que la activaron. NO se guarda una copia aparte del contenido de
  tu mensaje en ese registro, y a los 30 días se borra también la referencia
  que permitía localizar el mensaje original.
- Personal de Bienestar Universitario de la UMB, y solo ese personal, puede
  ver tu nombre y tu correo junto a ese evento, para poder comunicarse
  contigo si lo considera necesario. Cada vez que alguien consulta tu
  identidad queda registrado quién fue y cuándo.

Esta revisión es automática y no es infalible: puede pasar por alto señales
reales y puede activarse sin que estés en riesgo.


6. QUIÉN PUEDE VER TUS CONVERSACIONES

El contenido de tus conversaciones con Mabel NO se muestra en ningún panel
administrativo, a ninguna persona del equipo, en ningún rol. Quienes
administran el sistema ven recuentos, fechas y tu correo parcialmente oculto,
nunca lo que escribiste.

El personal de Bienestar descrito en el punto 5 ve tu identidad junto a un
evento de riesgo, pero tampoco ve el texto de tus mensajes.


7. LA PARTE VOLUNTARIA: EL ESTUDIO

Al final de este documento eliges entre dos opciones. Las dos te dan acceso
completo a Mabel; la diferencia está en si tus datos alimentan el estudio.

  SOLO USO
  Tus datos se usan únicamente para que Mabel funcione contigo. No entran en
  ningún análisis, ni en las métricas del estudio, ni en la tesis.

  USO + MEJORA ANÓNIMA
  Además de lo anterior, autorizas que tus datos, sin tu nombre ni tu correo,
  se incluyan en los análisis agregados del estudio y en los resultados de la
  tesis. Nunca se publicará nada que permita identificarte.

Elegir «Solo uso» no limita en nada tu acceso a Mabel, y puedes cambiar de
opinión después.

Si participas en el estudio, se te pedirá responder dos cuestionarios breves
—uno al empezar y otro al terminar— y algunas de las respuestas de Mabel
podrán ser evaluadas por personas del equipo con una rúbrica de calidad. Esas
evaluaciones miran la respuesta de Mabel, no a ti.


8. LO QUE YA RECOGIMOS ANTES DE ESTA VERSIÓN

Si empezaste a usar Mabel con una versión anterior de este consentimiento,
hay algo que tienes que saber: aquel texto no te explicaba todo lo que te
explica este. No decía que tus conversaciones se procesan en servidores de
Google fuera de Colombia, ni que un detector automático las revisa buscando
señales de riesgo, ni que ante una señal grave el equipo de Bienestar puede
conocer tu identidad para contactarte. Todo eso ya funcionaba así desde el
principio. Te lo decimos ahora porque tienes derecho a saberlo y a decidir
con esa información delante.

Lo que ya conversaste sigue guardado. Si aceptas este documento, lo que dice
vale también para eso. Y si prefieres que no, tienes tres salidas, ninguna
con consecuencias:

  QUE NO ENTRE EN EL ESTUDIO
  Elige «Solo uso» en el punto 7. Tu historial deja de contar para la
  investigación, también lo anterior a esta versión.

  QUE DESAPAREZCA
  Desde Ajustes puedes borrar conversaciones concretas o todo tu historial,
  cuando quieras y sin pedirle permiso a nadie.

  QUE TE EXPLIQUEMOS QUÉ HAY
  Escribe a mabel.ia@umb.edu.co y te contamos qué se guardó de
  ti y qué se hizo con ello.

Si empiezas a usar Mabel ahora, este punto no te afecta.


9. RIESGOS Y BENEFICIOS

Esta investigación es de RIESGO MÍNIMO según la Resolución 8430 de 1993.

El riesgo principal es que hablar de tu estado emocional puede resultarte
incómodo o remover cosas difíciles. Puedes detener la conversación cuando
quieras, y en cualquier momento tienes a un clic las líneas de ayuda.

No recibirás pago ni calificación por participar. El beneficio esperado es
tener un espacio de acompañamiento disponible, y contribuir a que la
universidad entienda mejor cómo apoyar la salud mental de sus estudiantes.


10. TUS DERECHOS

Conforme a la Ley 1581 de 2012 y al Decreto 1377 de 2013, puedes en cualquier
momento y de forma gratuita:

- Conocer qué datos tuyos existen y cómo se están usando. Desde Ajustes → Mis
  datos puedes descargar, en JSON o CSV, tu perfil, tu consentimiento, tus
  preferencias y cuántas conversaciones, mensajes y reportes tienes. Si
  quieres además una copia del contenido de tus conversaciones, pídela al
  correo del punto 12 y se te entregará.
- Corregirlos si están equivocados o incompletos.
- Revocar esta autorización o pedir que tus datos se eliminen.
- Presentar quejas ante la Superintendencia de Industria y Comercio.

Desde Ajustes puedes, tú mismo y sin pedir permiso: desactivar el guardado de
tu historial, borrar conversaciones concretas, borrar todo tu historial,
revocar este consentimiento o eliminar tu cuenta por completo.

Al eliminar tu cuenta se borran de forma definitiva tus conversaciones, tus
check-ins, tus preferencias y tus datos de cuenta. Se conserva un registro
técnico de qué acciones ocurrieron y cuándo —sin tu nombre, sin tu correo y
sin tu dirección de conexión—, porque la ley exige poder demostrar que el
tratamiento de datos se hizo correctamente.

Retirarte del estudio o eliminar tu cuenta NO tiene ninguna consecuencia
académica ni afecta tu relación con la universidad.


11. CUÁNTO TIEMPO SE CONSERVAN TUS DATOS

- Tus conversaciones: mientras tengas la cuenta activa y mantengas activado el
  guardado de historial. Si lo desactivas o borras tu cuenta, desaparecen.
- Los eventos de riesgo del punto 5: se conservan para que Bienestar pueda
  hacer seguimiento, y a los 30 días pierden la referencia al mensaje que los
  originó. Si eliminas tu cuenta, dejan de estar asociados a ti.
- Los datos del estudio, ya agregados y sin identificarte: cinco años tras
  la publicación de la tesis, con fines de verificación académica.


12. A QUIÉN PREGUNTAR

Para cualquier duda sobre el proyecto, o para ejercer los derechos del punto
10, escribe a mabel.ia@umb.edu.co.

Para dudas sobre tus derechos como participante, escribe al comité de ética:
comite.etica@umb.edu.co.


13. DECLARACIÓN

Al marcar la casilla de aceptación declaro que:

- He leído este documento y he podido resolver mis dudas.
- Entiendo que Mabel es un programa de computador y no reemplaza la atención
  de un profesional de la salud.
- Entiendo que mis conversaciones se procesan en servidores de Google fuera
  de Colombia, y lo autorizo.
- Entiendo que participar es voluntario y que puedo retirarme cuando quiera,
  sin consecuencias.
- Elijo libremente el alcance que autorizo entre las dos opciones del
  punto 7.
```

---

## Cada promesa, contra lo que hace el código

Esta tabla es la razón de ser del documento: que no vuelva a haber un texto que dice una cosa y un sistema que hace otra.

| Punto | Lo que promete | Dónde se cumple |
|---|---|---|
| 2 | Las líneas del SOS son las vigentes | `system_config.sos_hotline_numbers` → panel SOS y, desde el 2026-09-17, también el prompt del modelo |
| 3 | Puedes desactivar el guardado de historial | Ajustes → Privacidad; con scope `solo_uso` el backend **borra**, no oculta |
| 4 | El texto viaja a Google | `LLM_PROVIDER` en producción resuelve a Gemini |
| 5 | No se guarda copia del mensaje en el evento | `safety_events.payload` guarda `message_id`, no contenido |
| 5 | A los 30 días se borra la referencia | `scripts/redact_old_message_ids.py`, `RETENTION_DAYS = 30`, cron diario |
| 5 | Cada consulta de identidad queda registrada | `view_student_identity` en `audit_logs` |
| 6 | Ningún panel muestra el contenido | `tests/test_admin_no_message_content.py` lo impide en los esquemas |
| 7 | «Solo uso» no limita el acceso | `consent_eligibility.py`: el scope decide el estudio, no el acceso |
| 10 | La exportación entrega perfil, consentimiento, preferencias y conteos | `account_service.export_data` |
| 10 | Al eliminar, se conserva qué pasó y cuándo, no quién | `audit_service.anonimizar_bitacora` (2026-09-17; desde el 2026-09-22 también cuando borra un administrador) |
| 11 | Las conversaciones desaparecen al borrar la cuenta | `DELETE /users/me`, CASCADE sobre sesiones y mensajes |

## Antes de publicar

1. **Sustituir los tres valores que siguen de relleno** por los reales (tabla de arriba). El servidor ya no te protege aquí: no hay marcadores que detectar, así que un valor de relleno se publica sin una sola queja.
2. Publicar **fuera del horario de uso**: es un cambio de estado global, y nadie recibe aviso —se enteran porque la aplicación les corta a media conversación—. Medido el 2026-09-17, pasarán por la pantalla de nueva versión **los diez** estudiantes reales: dos vienen de la v1.0, siete de la v2.0 y uno de la v3.0, que también queda archivada. No pierden acceso, ni historial, ni elegibilidad. Con diez personas, avisarles antes cuesta un mensaje.
3. Después de publicar, comprobar en `/admin/metrics` que los participantes elegibles siguen siendo **siete**. Publicar no los mueve: el cálculo mira el último alcance elegido, no la versión firmada. Lo que sí puede moverlos es que alguien elija «Solo uso» al volver a firmar.
4. **Radicar la enmienda ante el comité** (`CCVI-GU-003-FM-006`). El formato de aval es explícito: «cualquier cambio de fondo en el protocolo y/o consentimientos … se considera una enmienda» y debe someterse a aprobación. El formato tiene una casilla literal: «Requiere nuevo consentimiento informado: SÍ/NO — relacione la versión anterior y fecha del nuevo». Esta enmienda es un SÍ de manual.
5. **Pero no hace falta esperar al comité para publicarla.** El mismo formato dice: «cuando la enmienda involucre la seguridad del sujeto de investigación, esta debe ser aplicada inmediatamente, de acuerdo al concepto y previa aprobación del asesor o investigador principal». Informar a diez estudiantes de que sus conversaciones viajan a Google y de que un detector las revisa es seguridad del sujeto. El camino limpio es: visto bueno del asesor por escrito → publicar → radicar la enmienda en paralelo.
6. **No hay marcha atrás desde el panel**: no existe forma de reactivar una versión archivada. Una errata en la 3.1 se corrige con una 3.2, y los diez vuelven a firmar.
