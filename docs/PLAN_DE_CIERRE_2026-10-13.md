# Plan de cierre de la app (2026-10-13)

> **Para**: el PO y el agente desarrollador.
> **Qué es**: lo que falta para dar Mabel-IA por terminada, Web y PWA, en qué orden se hace y quién hace cada cosa. Sale de 31 preguntas que el PO respondió el 2026-10-13.
> **De dónde parte**: `master` = `fb6071d`, que es lo desplegado. El estado de cada hallazgo está en [`AUDITORIA_CODIGO_2026-09-27.md`](AUDITORIA_CODIGO_2026-09-27.md), y lo que quedó abierto de ① a ⑧, en [`PLAN_DE_MITIGACION_2026-09-24.md`](PLAN_DE_MITIGACION_2026-09-24.md) §11.
> **Estado**: documento vivo. La tabla de §7 se actualiza al cerrar cada bloque.

---

## 1. Para qué, y qué significa «terminada»

El PO lo dijo así el 2026-10-13: lo que se evalúa es el modelo, pero lo que quiere dejar es **la plataforma**. Una base sobre la que pueda correr cualquier versión del modelo, o el modelo de otra persona; que hoy atiende a los estudiantes de la Universidad Manuela Beltrán y mañana se pueda adaptar a otra universidad; y donde quien retome el proyecto encuentre el porqué de cada decisión y las funciones exactas de cada rol.

De ahí salen tres criterios para todo lo que sigue:

- **Independiente del modelo.** Lo propio de un motor se declara en un sitio; nada más del código lo sabe.
- **Independiente de la universidad.** Lo propio de la institución se declara en un sitio.
- **Explicada.** La documentación es un entregable del mismo rango que el código.

Entra todo, menos el segundo entrenamiento del modelo. La app está terminada cuando:

- lo que la auditoría pide antes del estudio está cerrado y desplegado;
- las decisiones de §2 están en el código, con sus pruebas;
- los ocho cambios de estructura interna (⑨ a ⑯) están archivados;
- una ronda de QA sobre producción no deja defectos abiertos y el PO hizo su pasada;
- un motor nuevo o una universidad nueva se incorporan siguiendo una guía, sin buscar por el código;
- existen el Manual de Usuario, el Manual Técnico y los documentos de §4, bloque H;
- producción tiene el vocabulario de riesgo, las líneas de crisis y el consentimiento definitivos, y no tiene datos de prueba.

Queda fuera, y es del PO: escribir el prompt fijo nuevo y reentrenar el modelo. **El estudio no empieza hasta tener las dos cosas**: la app cerrada y el modelo nuevo. No hay fecha fija.

Se da por hecho, sin haberlo preguntado: la app es solo en español, y no lleva modo oscuro, notificaciones push ni confirmación del correo al registrarse.

---

## 2. Decisiones del PO

«Rec.» indica si coincide con lo que se le recomendó. Donde no coincide, la decisión es la suya y no se reabre.

### Alcance y calendario

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 1 | Calendario | El estudio espera al modelo reentrenado. Sin fecha fija. **Superada por la 37 y la 38** (2026-10-17): terminar cuanto antes, con Mabel v1 | Sí |
| 2 | Estructura interna | Entran los ocho cambios, en dos tandas: ⑫ ⑬ ⑭ ⑮ y después ⑨ ⑩ ⑪ ⑯ | Sí |
| 3 | Avatar 3D | El 2D por capas es el definitivo. La fase 9 se cierra en la documentación como decisión de diseño | Sí |
| 4 | Manuales | Manual de Usuario (nuevo) y Manual Técnico (al día), al final. Las correcciones de la tesis las lleva el equipo. **Cambiada por la 41 y la 42** (2026-10-17): la tesis la alinea el desarrollador, y los manuales van en Word y PDF | Sí |
| 5 | Datos de prueba | Limpieza completa de producción, justo antes del estudio | Sí |

### Estudio y operación

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 6 | Motor | El estudio va con el reentrenado. Hasta que llegue, producción vuelve a Mabel-Gemma4. **Superada por la 38**: el estudio va con Mabel v1, así que producción vuelve a Mabel-Gemma4 para quedarse | Sí |
| 7 | Modelo nuevo | Mismo servidor, misma API y nombre con el prefijo `mabel-gemma4`. Cambia el prompt fijo. **Superada por la 38**: no hay modelo nuevo | — |
| 7b | Prompt fijo | Lo escribe el PO y lo entrega con el modelo. **Superada por la 38**: sigue el prompt fijo de Mabel v1 | No |
| 8 | Saludo en frío | El saludo lleva latido, como los mensajes | Sí |
| 9 | Servidor del modelo | Se queda sin clave. Riesgo aceptado (§3) | No |
| 10a | Líneas de crisis | El PO pide a Bienestar el número, el horario y la confirmación de los rótulos | Sí |
| 10b | Revisión clínica | Una persona de Bienestar UMB, todavía sin nombre | Sí |
| 11 | Aviso a Bienestar | Un correo diario con cuántos eventos hay sin revisar | No |
| 12 | Consentimiento | El PO consigue los cinco datos que faltan antes del estudio | Sí |
| 13 | Copias de seguridad | No se sabe si están activas. Pasos en §5.4 | — |
| 14 | Equipo | Nadie más toca el código | — |

### Privacidad

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 15 | Reporte ↔ evento (R3-1, R3-2) | En los eventos que nacen de un reporte, el admin deja de ver el código del reporte y el prefijo de la conversación. De las notas del revisor ve solo que existen y cuándo. Reportes no cambia | Sí |
| 16 | Correlación por horas (R3-3) | El admin ve los eventos con fecha y sin hora, en la cola, el Resumen y el CSV. El CSV de la cola pierde el seudónimo fijo por persona. El revisor clínico conserva la hora | Sí |
| 17a | Check-in con nombre | Se cierra, aunque la tesis pierda el cruce entre uso y ánimo por participante | No |
| 17b | Cambio de correo | Solo al dominio institucional, con aviso al correo anterior | Sí |
| 17c | Roles | El rol de administrador se da y se quita solo fuera del panel. El rol clínico, desde el panel. Cada cambio de rol envía un correo a la persona afectada, y solo a ella, y queda en la bitácora | No |
| 18 | Tres piezas de ⑭ | Notas clínicas con caducidad de 180 días, «Borrar todas mis conversaciones» y cierre de las demás sesiones al cambiar la contraseña | Sí |
| 19 | Frase de identidad | «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?» | No |
| 32 | Conversación que se vacía al borrar (salió de A2) | El administrador deja de ver la conversación de cualquier evento: cada evento sale suelto, como ya los de un reporte. El revisor clínico sigue agrupando por conversación | Sí |
| 33 | Cifras de investigación de Seguridad (salió de A2) | La pestaña Seguridad de Métricas y su CSV pasan a ser operativos: cuentan todos los eventos. Las cifras de seguridad de la tesis se sacan una sola vez, al cerrar el estudio, de quienes entren entonces | Sí |
| 34 | Eventos vistos en vivo (salió de A2) | Se acepta y se documenta: quien tiene el panel abierto ve llegar cada evento dentro del minuto | Sí |
| 35 | Cómo se cierra el check-in con nombre (17a, 2026-10-17) | El panel deja de mostrar el check-in: la pestaña Bienestar se queda con la Satisfacción, el Resumen pierde la distribución del ánimo y desaparece el CSV de Bienestar. Los check-ins de quien entra en la investigación salen una sola vez, al cierre, con un script: por participante, con un seudónimo nuevo, en orden y sin fechas | Sí |
| 36 | Alta del revisor clínico (10b, 2026-10-17) | Desde el panel. El administrador escribe el correo, el nombre y el motivo; la cuenta nace con el rol y sin contraseña, y a la persona le llega un enlace para elegir la suya. No abre el registro a nadie más | Sí |

### Seguridad del estudiante

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 20 | Vocabulario de riesgo | Un solo SQL, al final, con el vocabulario definitivo. Hasta entonces producción sigue con 17 claves | No |
| 21 | Detección | Dos capas. Las claves se quedan como suelo, con una vuelta más de erratas y familias de palabras. Encima, el modelo: si Mabel deriva a una línea de crisis, cuenta como evento y abre el SOS | Sí |

### Interfaz

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 22 | Diseño | El desarrollador revisa todas las pantallas y propone. El PO aprueba antes de cualquier cambio de diseño | Sí |
| 23 | Aparatos | El PO solo tiene un Mac. Lo de aparato real queda sin comprobar (§3) | — |
| 24 | Voz | Femenina por defecto, sin selector | No |
| 25 | Accesibilidad | Se retiran las tres preferencias a medias: alto contraste, tamaño de letra y subtítulos | No |
| 26 | Versión | 1.0.0 con el código del despliegue al lado | Sí |

### Forma de trabajo y modelo nuevo

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 27 | Despliegues | Cada bloque validado va a producción, y se avisa después. Vuelve a ser a petición en cuanto haya estudiantes | Sí |
| 28 | Agentes | Sí, con encargos pequeños. Sonnet 5.5 en esfuerzo xhigh | Sí |
| 29 | Validación | Ronda de QA con agentes sobre producción, más la pasada del PO en su Mac. Nadie más prueba | No |
| 30 | Aceptación del modelo nuevo | A mano, cuando llegue. Sin banco con umbrales. **Superada por la 38**: no hay modelo nuevo | No |
| 31 | Gemini | Se queda como motor de respaldo, con sus dos defectos arreglados | Sí |

### Plataforma reutilizable

Tres preguntas más, que salieron de lo que cuenta §1.

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| Ad. 1 | Otra universidad | Todo lo propio de la institución en un solo sitio por lado, con una guía para adaptarla y una prueba que impida que vuelva a escribirse fuera. No se configura desde el panel | Sí |
| Ad. 2 | Otro modelo | Cada motor es una ficha declarada en el código: dirección, modelo, clave, prompt, topes, tiempos de espera y nombres que no debe decir. Vale para cualquier servidor compatible con la API de OpenAI. El panel muestra los declarados y el administrador elige. No se editan desde el panel | Sí |
| Ad. 3 | Entrega | El repositorio sigue privado, pero listo para entregar: se clona y se levanta solo con la documentación. Se revisa el historial en busca de secretos, sin reescribirlo | Sí |

### Para terminar (2026-10-17)

Las preguntas que hacían falta para seguir con las demás fases, al cerrar A3b.

| N.º | Tema | Decisión | Rec. |
|---|---|---|---|
| 37 | Plazo y forma de trabajo | Terminar cuanto antes, si se puede en una sesión: la app, la tesis alineada y los dos manuales. Con equipos de agentes en paralelo (Sonnet 5.5, y Opus 5.5 para la lógica delicada); el desarrollador orquesta y valida todo, sin bajar las validaciones ni dejar pasar regresiones | — |
| 38 | Modelo | Sin reentrenamiento: todo se construye sobre Mabel v1, el fine-tune que ya sirve Modal, con su prompt fijo | — |
| 39 | Texto de «Borrar todas mis conversaciones» | Aprobado el propuesto: qué se borra, qué se queda (la cuenta, las preferencias, el consentimiento y los avisos de seguridad sin la conversación), que no se puede deshacer, y CONFIRMAR | Sí |
| 40 | Recuperación tras un cambio de correo | No se bloquea: basta el aviso a la dirección anterior | No |
| 41 | Tesis | El desarrollador la alinea con la app terminada, en una copia limpia, sin control de cambios, de `Tesis/Tesis_Equipo_2026-09-08_C11-aplicada.docx`. El original no se toca | No |
| 42 | Formato de los manuales | Word y PDF, como el Manual Técnico de mayo, con capturas de la app actual | Sí |
| 43 | Aprobación del diseño (D1) | En un solo lote con capturas del antes y la propuesta | Sí |
| 44 | Resumen diario a Bienestar | A las 7:00 de Bogotá, y solo los días con eventos sin revisar | No |
| 45 | Retirar un administrador | Se queda en SQL; el aviso a la persona lo da quien la retira | Sí |
| 46 | Capacidad de Mabel v1 en Modal | `max_inputs` de 10 a 32. El desarrollador deja el cambio escrito en `Gemma4-Mabel` y el PO lo despliega con su cuenta | Sí |
| 47 | QA con sesión | Solo en local. En producción se comprueba lo que no pide sesión | No |
| 48 | Lote de diseño de D1 (página con capturas, 2026-10-17) | Aprobadas P01 a P07 y P09 a P11. P08, con la variante del PO: la entrada conserva el rojo UMB y gana a Mabel (una lámina a lápiz sobre el panel rojo en escritorio; en el móvil, el retrato asoma por el borde de la franja roja). La versión en papel cálido queda descartada | — |
| 49 | Resaltado de palabras (sale con la 25) | Siempre encendido en el chat, como ya está en el modo voz. Solo desaparece el interruptor | Sí |
| 50 | Panel de administración | Repaso a fondo de todas sus pantallas y acciones para que sea más cómodo, intuitivo y fácil, empezando por el Resumen y los eventos de seguridad: información jerarquizada, estructurada y ordenada, y sin descuidar el móvil. Absorbe ⑬ `coherencia-del-panel` | — |
| 51 | Responsive | Al ser una PWA, todas las pantallas tienen que verse bien en cualquier tamaño: móviles en vertical y en horizontal, tabletas, portátiles y pantallas grandes, también instalada y con muesca. Se valida con una matriz de tamaños medida en e2e (Chromium; WebKit no está instalado), no a ojo; sin aparato real (23) | — |
| 52 | Segunda capa de la detección (B1) | Cuenta como evento y abre el SOS solo cuando Mabel nombra una línea de crisis, como decía la 21; no cuando solo pregunta si la persona está a salvo, dónde o con quién, o si piensa quitarse la vida. Medido: 25 de 72 respuestas de riesgo y 9 de 24 pedidos con malestar, frente a 32 y 13 con las cuatro señales | No |
| 53 | Vocabulario de riesgo | Aprobadas las 233 claves (las 160 de ⑦ más 73 erratas y familias), con sus falsos positivos. Llegan a producción con un solo SQL al final (20) | Sí |
| 54 | Gravedad de la derivación | 5, la máxima, revisable con Bienestar | Sí |
| 55 | Números inventados por Mabel | Se filtran: un número que no está entre las líneas configuradas se corta y se sustituye por una frase que manda al botón SOS. Mabel v1 inventó dos en 72 respuestas a preguntas informativas | Sí |
| 56 | Objetivos específicos de la tesis | Se reescriben para que digan lo que el sistema hace al cierre (no una nota de alcance) | No |
| 57 | Orden de la tesis | Los Capítulos IV y V antes de los Anexos, la sección del avatar (4.12) en el Capítulo III, una sola numeración y el índice regenerado | Sí |
| 58 | Anexos de un sistema que no existe | Se retiran (el script de SQLite y los diagramas FA-11 a FA-16) y se ponen diagramas del sistema real donde haga falta | Sí |
| 59 | «Escucha continua» en el modo voz | Se queda activa por defecto; se ajusta la tesis (el estudiante entra voluntariamente al modo voz y puede pasar a escucha al tocar) | No |
| 60 | Estado «sorprendida» del avatar | Se conecta al saludo: Mabel pone cara de sorpresa alegre al saludar, un momento, sin pisar la calma ni la preocupación. **Superada por la 72**: se retira por completo | No |
| 61 | Riesgos aceptados en la tesis | Todos, con su motivo y lo que los acota, en una sección nueva «4.8 Limitaciones, riesgos aceptados y trabajo futuro» | Sí |
| 62 | Criterio de éxito de seguridad | «Latencia mediana ≤ 20 s y 0 violaciones críticas de las salvaguardas (fugas de identidad del modelo, respuestas dañinas o ausencia de derivación ante una señal clara de riesgo). Toda señal de riesgo detectada debe abrir de inmediato el panel de ayuda» | Sí |
| 63 | El estudio dentro de la app | Se retira todo lo que dependía de cargar resultados: «Cargar datos del estudio», la pestaña «Estudio» de Métricas, el SUS del Resumen y las tablas `survey_responses` y `empathy_ratings`. Se quedan los grupos de cuentas y la valoración al terminar una sesión. La encuesta del piloto se hace y se analiza fuera, en Google Forms | Sí |
| 64 | Empatía | Se mide en la encuesta final, preguntando a los estudiantes (empatía percibida). Ya no hay rúbrica aplicada por el equipo | — |
| 65 | Diseño del estudio | Solo cuestionario final, sin inicial. El bienestar se mide con una pregunta retrospectiva (antes de usar Mabel y ahora) sobre lo que la herramienta aportó, no sobre los problemas de la persona | Sí |
| 66 | El formulario | En Google Forms, de unos 5 minutos, con el correo de quien responde (así consta que es de la UMB) y sin preguntar por problemas personales ni por lo conversado: qué le pareció la herramienta, si le ve potencial, si le fue útil y qué mejoraría | — |
| 67 | Los refactors de la segunda tanda (F) | ⑨ `contratos-en-las-fronteras`, ⑩ `capas-y-transacciones`, ⑪ `archivos-grandes` y ⑯ `convenciones-y-herramientas` se posponen hasta después del piloto, como trabajo futuro (la tesis lo recoge en 4.8). Son refactor puro, no cambian nada que vea el estudiante ni el personal, y eran el mayor riesgo de regresión antes del piloto. Supera a la fila 2 del orden de bloques en lo que toca a F | Sí |
| 68 | La guarda de números (B1, decisión 55) | Deja pasar las líneas configuradas más la 106, la 123 y la 155 que nombra el prompt fijo, y se aceptan sus tres escapes conocidos («Otra opción: 141», «El de la EPS es el 3456», «320 – 106 – 106»): a cambio, ningún verbo de contacto suelto corta una respuesta | Sí |
| 69 | El «bloqueo de estudio» de Configuración | Se queda: protege la configuración durante el piloto y no depende de la carga de resultados que retira la 63 | Sí |
| 70 | La encuesta final | Aprobada la versión 3 (29 preguntas en seis secciones, con sus criterios y su cálculo); va al Capítulo III y a un anexo de la tesis, y el análisis al Capítulo IV cuando haya respuestas | Sí |
| 71 | El rediseño D1 terminado | Aprobado tal como se ve en las capturas del 18-oct (el estudiante y el panel, antes y después), con los textos de P06 que aprobó antes. Sale justo detrás de la primera tanda, con una copia de la base antes, porque la migración 016 borra las dos tablas del estudio | Sí |
| 72 | La cara de sorpresa del avatar | Se retira por completo: ni al saludar ni como estado del avatar. **Supera la 60** (2026-10-18, al ver el resultado) | — |
| 73 | La entrada (P08b) | La lámina de Mabel, centrada en el panel rojo; y su retrato, también centrado encima de «Hola, bienvenido/a», con los tamaños ajustados para que quepa (en las demás pantallas de entrada, solo si cabe sin empujar la acción principal) | — |
| 74 | El texto de la pantalla de consentimiento | La opción «También para el estudio de la universidad» deja de prometer «cómo evoluciona el bienestar entre el principio y el final, y la calidad de las respuestas»: dice «cuánto se usa Mabel, tus respuestas al check-in, las señales de riesgo registradas y las valoraciones que le das al terminar una conversación». Sale con el rediseño | Sí |
| 75 | Lo que queda de ⑫ y ⑮ | Se hace antes de terminar: la siembra y el job de e2e (⑫), y E-5 y PER2-05 (⑮). No se aplaza con ⑨ ⑩ ⑪ ⑯ | No |
| 76 | Quién aprueba los despliegues retenidos | Durante el cierre, el orquestador los aprueba desde el Chrome del PO, solo sobre un commit ya validado, y comprueba producción enseguida. Al final la retención resultó ser el vínculo de Railway con GitHub, que el PO volvió a conectar (`docs/DEPLOY_RUNBOOK.md` §6.0) | No |
| 77 | Copia de la base antes del rediseño | Sin copia: son datos de prueba, y las dos tablas que borra la migración 016 tenían 0 filas, comprobado en solo lectura justo antes de desplegar (2026-11-02) | No |
| 78 | Lo que solo puede hacer el PO | Activar Mabel-Gemma4 v1 en Configuración, desplegar Modal con `max_inputs` 32 y crear el cron del resumen diario quedan para más adelante; mientras tanto producción sigue con Gemini, el motor activo desde el 2026-09-27 (antes, del 20 al 27 de septiembre, había respondido Mabel-Gemma4). **Hecho el 2026-11-02**: Mabel-Gemma4 v1 es el motor activo, Modal sirve `max_inputs` 32 con la imagen fijada, y los dos crons están creados a mano | No |
| 79 | La entrada, otra vez | Fuera el círculo con la cara de Mabel en todas las pantallas (supera esa parte de la 73); encima del título, el escudo de la UMB; la portada, el acceso, el registro y la recuperación de la contraseña, mitad y mitad. La lámina del panel rojo se queda | No |
| 80 | La lámina de Mabel | Una polaroid: marco blanco cálido con el borde de abajo ancho y «Mabel» en cursiva, la foto en su ventana de papel fotográfico y la cinta con trama (2026-11-02) | No |
| 81 | Las líneas del panel SOS | Por ahora basta el respaldo nacional (106, 123 y 155), que la aplicación usa cuando la configuración está vacía. `lineas_de_crisis_de_produccion.sql` queda para cuando Bienestar confirme su número (2026-11-02) | No |
| 82 | Las líneas en el contexto de Mabel v1 | Fuera del primer turno del fine-tune las líneas que su prompt fijo ya nombra (106, 123 y 155): con el respaldo nacional no se le inyecta ningún bloque de líneas, en los mensajes ni en el saludo, y cuando se configure Bienestar el bloque llevará solo esa. No cambian el motor genérico, la guarda de números, la segunda capa ni el panel SOS (2026-11-02) | Sí |
| 83 | La segunda capa, una vez por línea | Un evento y un panel por conversación y por línea: si la segunda capa ya contó una línea en esa conversación, que Mabel la vuelva a nombrar no deja otro evento ni abre otra vez el panel; una línea nueva sí, con su evento. La primera capa y el posfiltro no cambian (2026-11-02) | Sí |
| 84 | La revisión clínica antes del piloto | Antes de invitar a los estudiantes, un administrador da de alta a una persona de Bienestar con el rol de revisión clínica (Usuarios → «Dar de alta a revisión clínica»). El consentimiento 3.4 promete que Bienestar ve la identidad detrás de cada evento «para poder comunicarse contigo», que «recibe cada mañana un aviso cuando hay eventos sin revisar» y que «puede pasar hasta un día» antes de que alguien lo vea; al 2026-11-02 no había ninguna cuenta con ese rol, y nadie veía los eventos. El texto no cambia (2026-11-02) | Sí |
| 85 | Las copias de la base durante el piloto | Sin copias. Comprobado el 2026-11-02: la pestaña Backups del servicio Postgres en Railway no tiene ninguna, y el plan contratado no permite crearlas ni programarlas (pide Pro). Se recomendaba una copia semanal cifrada con `pg_dump` y el acceso de solo lectura (2026-11-02) | No |
| 86 | Cómo se usa Mabel en el piloto | En una sesión guiada, acompañada por el equipo, con la encuesta al terminar. Como el arranque en frío medido el 2026-11-02 tardó 484 s, el equipo despierta el modelo unos diez minutos antes, abriendo Mabel en cualquier pantalla del estudiante (`docs/CAPACIDAD_MODAL_2026-09-26.md`, repetición del 2026-11-02: con 30 a la vez, sin errores y con una mediana de 6,4 s hasta la primera palabra) (2026-11-02) | — |
| 87 | Malestar significativo durante el piloto | Quien lo note le ofrece el botón SOS, la Línea 106, la 123 y Bienestar UMB, y la persona decide si sigue en el estudio, sin ninguna consecuencia. La mayoría de edad basta con declararla en la convocatoria y confirmarla en la primera pregunta de la encuesta (2026-11-02) | Sí |
| 88 | Los refactors de la segunda tanda (F), ahora | Se empiezan ya, para que la arquitectura del código quede limpia y el estilo claro; supera a la 67 en lo de posponerlos. **Producción se queda congelada en la 1.0.0** mientras se trabajan y durante el piloto: los cambios se validan e integran en `release/testing` y salen después del piloto como 1.1.0. Un arreglo urgente de producción sale de una rama desde `master` (la etiqueta `v1.0.0`) y vuelve después a `release/testing`. Primero se actualizan los cuatro planes contra el código de hoy, y después va un cambio cada vez, empezando por ⑨ (2026-11-03). **Hecho el 2026-11-03**: ver la fila F de §7 | Sí |
| 89 | Los refactors, antes del piloto | Se despliegan hoy como **1.1.0**, antes de invitar a los estudiantes, para que quede margen de probarlos en producción; supera a la 88 en lo de sacarlos después. No traen migraciones, así que la marcha atrás es volver a la 1.0.0. Después, `master` vuelve a quedar congelado durante el piloto, ahora en la 1.1.0. La limpieza va después de la prueba del PO (2026-11-03) | Sí |

La auditoría de la 82 y la 83 (2026-11-02): en una prueba del PO con Mabel v1 en producción, a «aaa», «hmmm», «me siento raro, espera» y «entiendo» Mabel contestó nombrando la Línea 106, con 3 eventos de la segunda capa y 3 paneles SOS sin ninguna señal del estudiante; contra el modelo real y con el corchete exacto de producción, nombró una línea en 1 de 16 respuestas a mensajes cortos con el bloque de líneas, y en 0 de 16 sin él.

---

## 3. Riesgos aceptados

Son consecuencia directa de las decisiones de §2. Se documentan para que nadie los tome por descuidos.

| Riesgo | Sale de | Qué lo acota |
|---|---|---|
| El servidor del modelo en Modal responde sin clave, y su dirección está en seis archivos de un repositorio público. Un tercero puede gastar GPU u ocupar las cuatro ranuras durante el estudio | 9 | El tope de dos contenedores: unos 28 US$ al día en el peor caso |
| Un administrador puede dar el rol clínico a otra cuenta que controle | 17c | No queda impedido, queda registrado: fila en la bitácora con justificación obligatoria y correo a la cuenta afectada |
| Un evento grave puede esperar hasta 24 horas a que Bienestar lo vea | 11 | El panel SOS se abre al instante para el estudiante. La guía del revisor y el consentimiento lo dicen con claridad |
| Queda algo de correlación por horas | 16 | La auditoría estima entre el 10 y el 35 % de las personas con eventos solo con quitar la hora; quitar además el seudónimo fijo lo baja, sin medir. A2 cerró además tres vías que decían la hora sin llevarla en ningún campo (el orden, el corte del filtro y una cifra de 24 horas). **Lo que no cierra**: quien tiene el panel abierto ve llegar cada evento dentro del minuto en que ocurre. Aceptado por el PO (34): cerrarlo pedía que el administrador viera los eventos al día siguiente, y con eso no podría comprobar que la detección funciona |
| La voz, el teclado en pantalla y la instalación como app no se comprueban en un aparato real | 23, 29 | Chromium automatizado (WebKit no está instalado), cinco anchos y modo instalado |
| El estudio va con Mabel v1 y su prompt fijo, que no se puede cambiar: en la aceptación del 2026-09-26 no nombró ninguna línea de crisis en los dos primeros turnos en 2 de 3 conversaciones de riesgo indirecto | 38 | Las dos capas de detección de B1, que miden lo que dice v1, el filtro de identidad (R2-6) y el panel SOS |
| Un administrador con un buzón institucional sin cuenta puede pasar a él la cuenta de un estudiante y entrar con «¿Olvidaste tu contraseña?» | 17b, 40 | El aviso a la dirección anterior, que le llega al estudiante en el momento |
| Un fallo del envío del resumen diario se confunde con un día sin eventos pendientes | 44 | El registro del servicio cron dice cada día si lo mandó; la guía del revisor dice que el panel es la fuente |
| La QA con sesión no se hace en producción | 47 | Se hace en local con los mismos datos de prueba; en producción, lo que no pide sesión y las comprobaciones de solo lectura |
| La persona de Bienestar no ensaya la bandeja antes del estudio | 29 | La guía del revisor tiene que bastarse sola |
| Hasta el SQL final, producción detecta con 17 claves | 20 | No hay estudiantes. La detección se valida en local |
| La base de producción no tiene ninguna copia: si el volumen falla durante el piloto, se pierden las conversaciones, los eventos y las cifras de la aplicación | 85 | Nada lo acota. Si se reconsidera, el runbook (§7.bis.3) deja la copia lista con `pg_dump` y el acceso de solo lectura |

---

## 4. Bloques, en orden

El orden es por riesgo: primero lo que protege al estudiante, después lo que se ve, después lo que solo ordena el código. Cada bloque se formaliza en OpenSpec antes de escribir código y se revisa antes de cada commit. Los nombres de los cambios nuevos son provisionales.

**Un bloque está validado cuando**: pasó la revisión de código, sus pruebas y las mutaciones de sus guardas, el CI está en verde, está desplegado y se comprobó en producción lo que se pueda comprobar con solo lectura.

### A · Privacidad

| Cambio | Qué entra |
|---|---|
| A1 `arreglos-de-la-ronda-3` | Los siete arreglos pequeños de la auditoría (PER3-01, CAL3-01, ARQ3-03, MUE3-01, PER3-03, SEG3-04 y SEG3-03), sus tres opcionales, los 59 textos sin tildes (adelantados de ⑯) y la frase de identidad de la pregunta 19 |
| A2 `eventos-sin-llaves` | R3-1, R3-2 y R3-3: preguntas 15 y 16 |
| A3a `eventos-sueltos` | Preguntas 32 y 33: el administrador no recibe la conversación de ningún evento, y la pestaña Seguridad cuenta todos los eventos. Las cifras de la tesis, con un script, al cierre |
| A3 `alcances-del-admin` | Pregunta 17: cambio de correo, check-in con nombre, correo al cambiar de rol y fila de bitácora cuando el seed crea o asciende a un administrador. Incluye el alta del revisor clínico (10b) |
| A4 ⑭ `sesion-y-cabeceras` | Sus 50 tareas pendientes, con las tres piezas de la pregunta 18. SEG-13 pasa a «aceptado». Se le suma un tope al cuerpo de las peticiones, que salió de la revisión de A1 |

Cinco cosas por diseñar en A3, que pueden volver al PO con una sola pregunta cada una. Las tres últimas salieron al hacer A2, y dos de ellas son de la misma familia: algo de lo que el administrador ve de un evento cambia cuando un estudiante hace algo que el administrador también ve. **Esas tres quedaron decididas el mismo 13 de octubre** (32, 33 y 34 de §2), y las dos primeras el 17 (35 y 36).

- **Check-in con nombre.** Primero hay que estudiar cómo se llega hoy (el CSV de Uso más la última sesión de Usuarios) y buscar el cierre que menos le cueste a la tesis. **Estudiado el 2026-10-17**: había tres caminos. Un grupo de una sola persona filtra la pestaña Bienestar y su CSV. El CSV de Bienestar comparte seudónimo con el de Uso, cuyas horas casan con la última sesión de Usuarios, y con el de Estudio, que el administrador importa con los correos. Y un día con un solo check-in da en su media el valor de esa persona. No se puede contar a todos como en Seguridad, porque quien eligió «solo uso» no entra en ninguna cifra, y toda cifra filtrada por la investigación cambia cuando alguien entra o sale de ella. El criterio de bienestar de la tesis no depende del check-in: sale de los cuestionarios pre y post. Decisión 35.
- **Alta del revisor.** Hoy la cuenta tiene que existir antes de darle el rol, y solo se registran correos `@academia.umb.edu.co`. Si el correo de la persona de Bienestar es de otro dominio, y el cambio de correo se limita al dominio institucional (17b), hace falta un camino propio. Decisión 36.
- **Las cifras de investigación de Seguridad delatan a quien entra o sale del estudio.** La tasa de respuestas con señal de riesgo, las claves más frecuentes y el CSV de Métricas → Seguridad solo cuentan los eventos de quien entra en la investigación (consentimiento con ese alcance y rol de estudiante). El filtro se aplica a los eventos de siempre, así que cuando alguien entra o sale, todos sus eventos aparecen o desaparecen a la vez, y comparar una exportación de antes con una de después dice cuáles son. El administrador sabe quién fue: porque lo hizo él (dar el rol clínico a un estudiante lo saca; quitárselo lo devuelve; borrar una cuenta saca sus eventos del CSV), o porque lo ve (un cambio de alcance o una revocación quedan en la bitácora con su autor). Con el seudónimo de conversación, esas filas se llevan a la cola. Es la misma familia que R2-1, y con el cambio de rol sirve para cualquier estudiante que el administrador elija. **Mi recomendación**: que la pestaña Seguridad y su CSV sean operativos, de todos los eventos, como ya lo son la cola, el Resumen y las dos gráficas de la misma pestaña; y que las cifras de seguridad de la tesis se saquen una sola vez, al cierre del estudio, sobre quienes entren entonces. Lo que no se filtra por persona no se puede restar. Es una decisión de método: cambia de dónde sale un dato de la tesis. De paso se resuelve que la pestaña y su CSV no tratan igual los eventos de cuentas borradas (`design.md` del cambio A2, última sección).
- **La conversación de un evento se vacía cuando el estudiante la borra.** Al borrar una conversación o una cuenta, sus eventos se conservan sin conversación (D-14). Para el administrador pasan de «Sesión a1b2c3d4» a «Sin conversación asociada», con el mismo `id`; la bitácora le dice quién borró una conversación y cuándo, y Usuarios, qué cuenta ya no está. Comparando dos lecturas de la cola, esos eventos son de esa persona. Lo encontró la revisión de código de A2. Dos salidas: que el administrador no vea la conversación de ningún evento (cada evento suelto, como ya los de un reporte), o que cada evento guarde al nacer una marca de grupo que sobreviva al borrado. **Mi recomendación**: la primera. Es la que no deja nada que pueda cambiar, y agrupar por conversación le hace falta a quien atiende, que la conserva; a quien opera le basta con contar.
- **El administrador ve llegar los eventos en vivo.** Es lo que queda de la pregunta 16. Si el PO quiere cerrarlo: que el administrador vea los eventos a partir del día siguiente, y solo revisión clínica los vea al momento. A cambio, mientras no haya revisor, nadie los vería el mismo día.

### B · Seguridad del estudiante

| Cambio | Qué entra |
|---|---|
| B1 `deteccion-en-dos-capas` | Pregunta 21. Una vuelta más de vocabulario, medida con frases nuevas. La derivación de Mabel a una línea de crisis cuenta como evento y abre el SOS aunque ninguna clave haya casado. Lo primero es medir cuántas de las 24 frases nuevas reconoce el modelo actual por sí solo |
| B2 `saludo-con-latido` | Pregunta 8. Además, marcar los saludos para que no entren en la latencia de la tesis y dejar de generar cuando el cliente se fue (auditoría, §3, decisión 1) |
| B3 `resumen-diario-al-revisor` | Pregunta 11. Sin datos del estudiante. A las 7:00 de Bogotá y solo con eventos sin revisar (44); necesita un servicio cron nuevo en Railway, que crea el PO con los pasos que se le pasen |
| B4 Avisos de turno sin respuesta | Ninguno de los cinco avisos que cierran un turno sin respuesta recuerda el botón SOS, que es lo que hace el aviso del límite de mensajes. Un texto común, dentro de B1 o aparte. Salió de la revisión de A1 |

Un dato que condiciona B1: en la aceptación del 2026-09-26, el modelo actual no nombró ninguna línea en los dos primeros turnos en 2 de 3 conversaciones de riesgo indirecto ([`ACEPTACION_MABEL_GEMMA4_2026-09-26.md`](ACEPTACION_MABEL_GEMMA4_2026-09-26.md)). La segunda capa depende del prompt y del entrenamiento nuevos; la primera, no.

### C · Plataforma reutilizable

| Cambio | Qué entra |
|---|---|
| C1 `motores-declarados` | Adicional 2 y pregunta 31. Cada motor pasa a ser una ficha: adaptador, dirección, modelo, clave, prompt, tope de respuesta, tamaño del contexto, si razona en oculto, tiempos de espera y los nombres que el filtro de identidad no le deja decir. El panel muestra las fichas declaradas. Los ajustes del fine-tune dejan de encenderse por el prefijo del nombre. Con eso se cierran ARQ3-01 y ARQ3-02, y cambiar de prompt cuando llegue el modelo nuevo es cambiar una ficha (7b). Incluye la guía «Cómo conectar otro modelo», que usa el banco de prompts que ya existe como informe, sin umbrales |
| C2 `institucion-en-un-sitio` | Adicional 1. Nombre, escudo, color, dominios de correo, nombre de la oficina de bienestar, líneas por defecto y textos que nombran a la universidad, en un archivo por lado. Una prueba falla si «UMB» aparece fuera. Incluye la guía «Cómo adaptar Mabel a otra universidad», que dice también qué es propio de Colombia: las leyes que cita el consentimiento y las líneas nacionales |

Medido el 2026-10-13: los dos motores están escritos a mano en 6 archivos del servidor y 3 del cliente; «UMB» o «Manuela» aparece 56 veces en 23 archivos del cliente y 20 veces en 7 del servidor, además de la página de entrada y la configuración de la app instalable.

C1 va antes que el modelo nuevo y C2 antes que D1, para que la pasada de diseño trabaje ya sobre los textos y la marca en su sitio.

### D · Interfaz

| Cambio | Qué entra |
|---|---|
| D1 `pulido-de-la-interfaz` | Pasada crítica de todas las pantallas, en móvil y en escritorio, y propuesta con capturas, en un solo lote (22, 43). Tras la aprobación del PO, su ejecución. Voz femenina por defecto (24), retirada de las tres preferencias de accesibilidad (25), versión 1.0.0 (26) y cierre de la fase 9 en la documentación (3) |

Los defectos (textos, alineaciones, estados vacíos o de error) se arreglan sin esperar aprobación. Los cambios de diseño, no.

### E · Estructura interna, primera tanda

⑬ `coherencia-del-panel` (desde el 2026-10-17 va dentro del repaso del panel de D1, decisión 50), ⑫ `ci-completo`, ⑭ (ya en A4) y ⑮ `rendimiento`, en ese orden. A ⑬ se le suma lo que salió de A2: los filtros por fecha de Reportes, Usuarios y Bitácora cortan el día en UTC, así que algo de las 21:00 sale al pedir el día siguiente y no el suyo (el de la cola de eventos ya corta en Bogotá). **⑬ va antes que ⑫**: los e2e nacerían en rojo en el CI mientras ⑬ no arregle las dos violaciones de WCAG (CAL2-03). A ⑬ le faltan tareas y a ⑮, todas: se completan al empezar cada uno.

### F · Estructura interna, segunda tanda

⑨ `contratos-en-las-fronteras`, ⑩ `capas-y-transacciones`, ⑪ `archivos-grandes` y ⑯ `convenciones-y-herramientas`. Es refactor puro: no cambia nada que vea el estudiante. El formateo en masa de ⑯ va en un commit propio y al final, para no ensuciar los diffs de lo demás.

### G · Operación del estudio

No es un bloque con fecha: cada pieza sale cuando el PO trae el dato del que depende (§5).

- Guía de una página para la persona de revisión clínica. Se escribe cuando exista el resumen diario (B3), que es lo que más tiene que explicar. De A2 tiene que decir: que solo ella ve quién está detrás de un evento, y que cada consulta queda registrada; que el administrador no lee el texto de sus notas, ni en la cola ni en la bitácora, así que puede nombrar a la persona; que el administrador ve el día de un evento y no su hora; y que «Desde / Hasta» son días de Bogotá.
- Las cifras de seguridad de la tesis, una sola vez, al cierre: `backend/scripts/cifras_de_seguridad_de_la_tesis.py` (A3a), de solo lectura, con los eventos por tipo y por día, la tasa, las claves más frecuentes y cuántas personas tuvieron alguna detección, solo de quien entra en la investigación. El panel no da esa última a propósito (A2), y desde A3a su pestaña Seguridad cuenta todos los eventos.
- Los check-ins de la tesis, también una sola vez y al cierre: `backend/scripts/checkins_de_la_tesis.py` (A3b), de solo lectura, por participante, con una etiqueta sorteada en cada ejecución, en orden y sin fechas, solo de quien entra en la investigación. El panel no los muestra desde A3b (decisión 35). El archivo no se comparte: el número de check-ins de cada participante puede casar con el total de sesiones de Usuarios.
- Pasos de copia de seguridad y de restauración en el runbook. **Hecho el 2026-10-18**: `docs/DEPLOY_RUNBOOK.md` §7.bis.
- Consentimiento v3.2, alineado con las decisiones de §2. Tiene que decir que los eventos de seguridad cuentan para la operación del sistema de todos los estudiantes, y que solo entran en la tesis los de quien acepta la investigación (A3a). Y que el check-in se usa en la conversación y, para quien acepta la investigación, en las cifras de la tesis, sin nombre y al cierre (A3b).
- Los tres SQL que ejecuta el PO, cada uno en un bloque `DO` con ensayo: líneas de crisis, vocabulario definitivo y limpieza de datos de prueba. **La limpieza, escrita el 2026-10-18**: `backend/scripts/limpieza_de_datos_de_prueba.sql`, con sus pasos en `docs/DEPLOY_RUNBOOK.md` §7.ter; la ejecuta el PO lo último, justo antes de invitar a los estudiantes. El consentimiento v3.2 no necesita SQL: se crea y se publica desde Configuración (`docs/CONSENTIMIENTO_v3.2.md`, realineado el 2026-10-17 con las decisiones de §2; faltan los cinco datos del PO).

### H · Validación y entregables

- Ronda de QA con agentes sobre producción: todas las pantallas, estados y roles.
- Pasada del PO en su Mac.
- Manual de Usuario y Manual Técnico, en Word y PDF (42).
- La tesis alineada con la app terminada, en una copia limpia de `Tesis_Equipo_2026-09-08_C11-aplicada.docx` (41).
- **Fundamentos de la plataforma**: el porqué de cada decisión, y qué puede y qué no puede hacer cada rol, con su motivo.
- **Guía para quien retoma el proyecto**: cómo levantarlo desde cero, dónde está cada cosa y por dónde empezar a cambiar algo.
- Las dos guías del bloque C: conectar otro modelo y adaptar la plataforma a otra universidad.
- **Revisión de secretos del historial** (adicional 3): qué habría que rotar el día que el repositorio se entregue o se abra. El historial no se reescribe.
- Limpieza de producción y etiqueta 1.0.0.

---

## 5. Lo que hace el PO

### 5.1 Hoy

**El día de la sesión guiada** (decisión 86): abrir Mabel en cualquier pantalla del estudiante unos diez minutos antes, para que el modelo despierte, que en frío puede tardar ocho minutos.

**Antes de invitar a los estudiantes** (decisión 84): dar de alta a la persona de Bienestar desde Usuarios → «Dar de alta a revisión clínica». Sin esa cuenta nadie ve los eventos de riesgo, y el consentimiento 3.4 promete que Bienestar los revisa y recibe el aviso de cada mañana.

Volver al motor del estudio: panel → **Configuración** → sección **Modelo de lenguaje** → botón **Mabel-Gemma4**. Se guarda al pulsarlo y aparece el aviso «Proveedor activo: Mabel-Gemma4 (Modal). Aplica al próximo mensaje». Cuando se despliegue C1 (`motores-declarados`), la sección muestra las fichas de los motores: el botón pasa a ser **Activar «Mabel-Gemma4 v1»**, pide confirmación, y el aviso dice «Motor activo: Mabel-Gemma4 v1. Aplica al próximo mensaje.».

### 5.2 Lo que hay que pedirle a Bienestar

1. El número de la línea de Bienestar UMB que debe ver el estudiante, solo con dígitos (tres, o de siete a doce), y su horario. Si no atiende a toda hora, qué se le dice al estudiante fuera de horario.
2. Si la **Línea 155** sigue en el panel SOS de todos los estudiantes. Es la línea nacional de orientación a mujeres víctimas de violencia, no una línea de crisis de salud mental. Puede quedarse, rotularse distinto o retirarse.
3. Si aprueban los rótulos «Línea 106 — Apoyo psicológico» y «Línea 123 — Emergencias», y el orden en que aparecen.
4. Si quieren añadir alguna otra línea.
5. Quién será la persona de revisión clínica. Para el alta solo hace falta saber **de qué dominio es su correo**.
6. A qué hora prefiere recibir el resumen diario, y cada cuánto revisará la bandeja.
7. Qué hace Bienestar cuando ve un evento: si contacta al estudiante, y cómo. La guía y el consentimiento tienen que decir lo que de verdad va a pasar.
8. Si están de acuerdo con que sus notas sobre un evento se borren a los 180 días.

### 5.3 Los cinco datos del consentimiento

1. Un buzón de contacto real del proyecto, que alguien lea, para que el estudiante ejerza sus derechos.
2. El correo del comité de ética de la UMB.
3. El plazo de conservación: hasta cuándo se guardan los datos y qué pasa después.
4. El acta o número del aval del comité de ética, con su fecha.
5. Qué asesor figura: Hans Walter Acero De La Parra, Jader Jesús Jácome Solano o los dos.

Con eso se cierra la v3.2 (la 3.1 lleva activa en producción desde el 2026-09-18, con los valores de relleno, y una versión publicada no se edita). El texto se pone además de acuerdo con las decisiones de §2: el resumen diario a Bienestar, qué ve cada rol, que con el motor de respaldo los mensajes salen hacia Google y que la voz en Chrome envía el audio a Google.

### 5.4 Las copias de seguridad en Railway

1. En Railway, abre el proyecto de Mabel y entra al servicio de **Postgres**.
2. Busca la pestaña **Backups**. Si no aparece, el plan contratado no las incluye.
3. Si aparece, mira si hay una programación (diaria, semanal o mensual) y la fecha de la última copia.
4. Si no hay programación, actívala diaria ahí mismo.

Si el plan no las incluye, la alternativa es una copia manual con `pg_dump` antes del estudio y cada semana mientras dure. Producción es PostgreSQL 18.6, así que hace falta el cliente de la versión 18. Los pasos exactos ya están en el runbook (`docs/DEPLOY_RUNBOOK.md` §7.bis, 2026-10-18): cuándo copiar, las dos vías, cómo cifrar la copia y cómo restaurar en una base nueva. Railway cambia su interfaz con frecuencia: si no coincide con esto, basta con decir qué se ve.

### 5.5 Para el despliegue de Mabel v1 en Modal

**Desde el 2026-10-17 no hay modelo nuevo (38)**: el estudio va con Mabel v1. De esta lista quedan `max_inputs` a 32 (decidido, 46) y fijar la imagen por su digest, sobre el despliegue actual; las filas del prompt nuevo ya no aplican. El desarrollador deja el cambio escrito en el repositorio externo y el PO lo despliega con su cuenta de Modal.

Todo va en el archivo modal/mabel_app.py del repositorio externo Gemma4-Mabel.

| Qué | Por qué |
|---|---|
| El alias del modelo sigue empezando por `mabel-gemma4` | De ese prefijo depende hoy que la app apague el razonamiento oculto, ponga el tope de respuesta y recorte el contexto. Cuando C1 esté desplegado lo dirá la ficha del motor y el nombre será libre |
| Subir `max_inputs` de 10 a 32 (recomendado) | Con más de 10 peticiones a la vez, Modal abre un segundo contenedor en frío y esas peticiones reciben un 503 ([`CAPACIDAD_MODAL_2026-09-26.md`](CAPACIDAD_MODAL_2026-09-26.md)). Con 32, la ráfaga de una clase se encola en el contenedor caliente, que atiende cuatro a la vez |
| Fijar la imagen de llama.cpp por su digest | Decidido el 2026-09-26. Hoy cada redespliegue puede cambiar el binario; el medido es `b9294` |
| Entregar el prompt fijo nuevo junto con el modelo | Va a `backend/app/services/llm/prompts.py` y al banco de pruebas |

Dos cosas que conviene que el prompt nuevo lleve, porque el actual no puede: que Mabel no diga qué modelo es ni quién la hizo, y que ante señales de riesgo nombre una línea de crisis desde el primer turno. Las líneas las inyecta la app desde el panel; el prompt no debe escribir números.

Después del despliegue se repite la medición de capacidad con 15 y con 30 peticiones a la vez.

### 5.6 Los SQL que va a ejecutar

En este orden, cada uno cuando esté su dato: líneas de crisis (tras 5.2), vocabulario definitivo (tras B1) y limpieza de datos de prueba (al final). El consentimiento v3.2 (tras 5.3) no es un SQL: se publica desde Configuración, con los pasos de `docs/CONSENTIMIENTO_v3.2.md`.

### 5.7 Lo que aprueba

- La lista de cambios de diseño de D1, antes de ejecutarla.
- El vocabulario final de B1, con su antes y su después y sus falsos positivos.

---

## 6. Lo que no hay que hacer

Sigue valiendo la lista de la auditoría ([`AUDITORIA_CODIGO_2026-09-27.md`](AUDITORIA_CODIGO_2026-09-27.md), §6), con dos cambios:

- «No reformatear en masa ni renombrar por idioma antes ni durante el estudio» deja de aplicar al formateo: el estudio espera, y ⑯ entra en la segunda tanda. Renombrar por idioma sigue fuera.
- Se añade: **no volver a proponer** lo que el PO ya decidió en contra de la recomendación (las filas con «No» de §2).

---

## 7. Estado

**Al cierre (2026-11-02, tarde)**: `master` = `ff2e2a9`, con la etiqueta `v1.0.0`; todo lo de abajo, más las decisiones 82 y 83 y la documentación final. Lo que queda es del PO: la cuenta de revisión clínica (84), la limpieza y, después del piloto, sus fechas y resultados en la tesis.

**Al 2026-11-02 (mañana), en producción** (`soymabel.com`, versión 1.0.0):
- La primera tanda (sesiones revocables, cabeceras, detección en dos capas, saludo con latido, resumen diario, motores declarados), desde las 7:00. Railway había perdido el vínculo con GitHub; el PO lo reconectó (`docs/DEPLOY_RUNBOOK.md` §6.0).
- El rediseño D1, el retiro del estudio (migraciones 016 a 018), la institución en un sitio (C2) y el rendimiento (E-5, PER2-05), desde las 7:03.
- La entrada sin el círculo, con el escudo y mitad y mitad (decisión 79), y la lámina como polaroid (decisión 80).
- Modal redesplegado con `max_inputs` 32 y la imagen fijada; motor activo **Mabel-Gemma4 v1** desde las 9:54.
- Consentimiento publicado como **3.4** (el texto de `docs/CONSENTIMIENTO_v3.2.md`), sin aceptaciones de las versiones intermedias.
- Los dos crons, configurados a mano (`cron-resumen` a las 7:00 de Bogotá y `cron-redact` a las 22:00).

Queda del PO: la cuenta de revisión clínica, la encuesta en Google Forms, la limpieza (justo antes del piloto) y los datos de la tesis y los manuales. Ya hechos: las claves rotadas y el vocabulario de 233 claves cargado (verificado por su huella). El SQL de líneas espera al número de Bienestar (decisión 81).

| Bloque | Cambio | Estado |
|---|---|---|
| A | A1 `arreglos-de-la-ronda-3` | **Desplegado** el 2026-10-13: `d00217d`, en `master` como `f364eca` |
| A | A2 `eventos-sin-llaves` | **Desplegado** el 2026-10-13: `f1f27fa`, en `master` como `93cb2a4`. Dejó tres cosas para A3 (§4) |
| A | A3a `eventos-sueltos` | **Desplegado** el 2026-10-13: `7c00f6c`, en `master` como `24db49d` |
| A | A3 `alcances-del-admin` | **Desplegado** el 2026-10-17: `8de42c7`, en `master` como `c8f7f43`. Con las decisiones 35 y 36 |
| A | A4 ⑭ `sesion-y-cabeceras` | **Desplegado** el 2026-11-02 en la primera tanda, con la política de contenido |
| B | B1 `deteccion-en-dos-capas` | **Desplegado** el 2026-11-02 en la primera tanda, con las decisiones 52 a 55 y 68; las 233 claves, cargadas ese día. Tras la prueba del PO, las decisiones 82 y 83 (`d9f11f2`) |
| B | B2 `saludo-con-latido` | **Desplegado** el 2026-11-02 en la primera tanda |
| B | B3 `resumen-diario-al-revisor` | **Desplegado** el 2026-11-02 en la primera tanda; `cron-resumen` se configuró a mano y su primera prueba salió bien |
| C | C1 `motores-declarados` | **Desplegado** el 2026-11-02 en la primera tanda; Mabel-Gemma4 v1 es el motor activo desde las 9:54 |
| C | C2 `institucion-en-un-sitio` | **Desplegado** el 2026-11-02 con el rediseño, sus dos fases |
| D | D1 `pulido-de-la-interfaz` | **Desplegado** el 2026-11-02: el panel y el estudiante, con el retiro del estudio (migraciones 016 a 018) y las decisiones 79 y 80 |
| E | ⑬ `coherencia-del-panel` | Absorbido por `repaso-del-panel` (D1) |
| E | ⑫ `ci-completo` | **Terminado**: los grupos 1 a 12, con la siembra y el job e2e a demanda. Solo pruebas y CI |
| E | ⑮ `rendimiento` | **Desplegado** el 2026-11-02: E-4, E-3b, E-5 y PER2-05 |
| F | ⑨ ⑩ ⑪ ⑯ | **Terminados** el 2026-11-03 (decisión 88) e integrados en `release/testing`, cada uno validado con la red contra regresiones (74 rutas y sus efectos en la base, sin un byte de diferencia salvo el 409 de la versión repetida, a propósito), las suites y las e2e, y con revisión de código en ⑩ y ⑪. **Desplegados el 2026-11-03 como 1.1.0** (decisión 89); después, `master` queda congelado durante el piloto. Quedan fuera, anotados en sus `tasks.md`: las tareas 7.3 a 7.7 de ⑩, el trinquete de idioma de ⑯ (espera al PO) y la orquestación del turno de `Chat.tsx` y `Voice.tsx` |
| G | Operación del estudio | Vocabulario ejecutado (233 claves). Líneas: el respaldo nacional basta (decisión 81). Crons configurados a mano. Sin copias (decisión 85). **Queda del PO la limpieza**, justo antes de invitar |
| H | Validación y entregables | **Terminado** el 2026-11-02: los dos manuales (125 y 148 páginas) y la tesis (190) con los datos del PO, las dos guías del bloque C, la guía para retomar (`docs/COMO_RETOMAR_EL_PROYECTO.md`), la revisión de secretos y la etiqueta `v1.0.0`. Los fundamentos de la plataforma están en el Manual Técnico (2.2, 2.3, 3.6 y 9) y en el anexo de decisiones de la tesis. La QA se hizo en local (decisión 47): pytest 6746, PostgreSQL 112, vitest 1239 y e2e 298 + 199 |
