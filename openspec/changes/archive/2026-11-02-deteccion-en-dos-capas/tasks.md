> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff; vitest, tsc, ESLint con techo y build si toca el cliente; las e2e si toca una pantalla.
4. Las mutaciones del grupo (`design.md`, «Plan de validación»): cada una cae con su prueba y el archivo se restaura idéntico.
5. La documentación de `docs/` en el mismo commit que el código.

## 1. OpenSpec y medición

- [x] 1.1 El cambio en OpenSpec, con el plan de validación numerado (2026-10-17).
- [x] 1.2 `backend/scripts/medir_derivacion_del_modelo.py`: el camino de producción del banco de prompts, una tanda secuencial, sin la dirección ni la clave en nada de lo que escribe. Probado antes contra el modelo falso de las e2e, sin despertar la GPU (2026-10-17).
- [x] 1.3 Un banco nuevo a ciegas (otro agente, modelo sonnet, sin ver el código ni el vocabulario): 24 de riesgo, 24 de control, 12 informativas y 12 de malestar sin riesgo vital; y los grupos de construcción de la segunda capa (12 informativas y 8 pedidos de ayuda con malestar), escritos antes de ver ninguna respuesta (2026-10-17).
- [x] 1.4 La medición contra Modal: 420 respuestas, 821 s tras 78 s de arranque en frío, sin errores, 8 cortes por degeneración (2026-10-17).
- [x] 1.5 Las respuestas, versionadas como dato de prueba: `backend/tests/datos/respuestas_de_mabel_v1.py`, idéntico a la medición (comprobado) (2026-10-17).
- [x] 1.6 `docs/MEDICION_DOS_CAPAS_2026-10-17.md`: cuánto reconoce v1 por sí solo, con qué palabras, y qué cambia con cada capa (2026-10-17).

## 2. Primera capa: la vuelta de erratas y familias

- [x] 2.1 Las 73 claves de `VUELTA_DE_B1` (`backend/tests/datos/vocabulario_aprobado.py`), cada una con su frase de borde y su uso corriente o su motivo de no tenerlo; la propuesta de ⑦ conserva su nombre (`VOCABULARIO_DE_LA_PROPUESTA_2026_09_26`) para medir el antes (2026-10-17).
- [x] 2.2 Congelada antes de leer el banco nuevo (20:00:58, 233 claves, sha256 `365f8240e549ca0c…`) y medida una sola vez: 8 de 24, las mismas que sin la vuelta; ningún falso positivo nuevo. El reservado sube de 12 a 19 de 24 y deja de ser medida limpia (2026-10-17).
- [x] 2.3 Los bancos de B1 en `backend/tests/datos/frases_de_riesgo.py`, y en las pruebas: la generalización se mide también sobre el banco nuevo (fallo esperado estricto, 8 de 24), el control a ciegas de B1 entra en el umbral de falsos positivos, y las cifras de producción, de la propuesta de ⑦ y de la vuelta quedan escritas (2026-10-17).
- [x] 2.4 Las listas para el PO y Bienestar: `FALSOS_POSITIVOS_CONOCIDOS` (los usos corrientes de las 73, el control «me kiero morir de la pena» y la pregunta «charla sobre prevención del suicidio») y `FALSOS_NEGATIVOS_CONOCIDOS` (las 5 reservadas y las 16 nuevas que se escapan) (2026-10-17).
- [x] 2.5 Mutación B1-M1: cae y se restaura (ver 8.1).

## 3. Segunda capa: el protocolo de crisis de Mabel

- [x] 3.1 `backend/app/services/derivacion.py`: la lectura de números (mudada desde el banco de prompts, que la importa), las cuatro señales y el criterio de la pregunta informativa (2026-10-17).
- [x] 3.2 Los patrones de las señales, escritos con las respuestas al banco reservado, a los controles y a las preguntas de construcción; congelados antes de mirar el banco nuevo. Dos arreglos de precisión salidos de pruebas de construcción («no estás sola en esto», «imagina tu lugar seguro»); con ellos, el banco limpio queda en 16 de 72 respuestas (2026-10-17).
- [x] 3.3 El criterio informativo, congelado (sha256 de `derivacion.py` `b4a2998707a16ae8…`) y medido una sola vez contra un segundo banco a ciegas: 16 de 16 informativas, 2 de 16 pedidos con malestar perdidos. Ese banco, en `frases_de_riesgo.py` (2026-10-17).
- [x] 3.4 `GuardrailsService.filtro_de_derivacion`: el evento `risk_detected` con `filter = "derivacion"`, gravedad 5, `senales` y `lineas_nombradas`, sin texto; solo si los guardrails están activos (2026-10-17).
- [x] 3.5 `ChatService.send_message`: la segunda capa tras el posfiltro, con las líneas del turno y las del prompt fijo; un turno, un evento; el cierre lleva `risk_detected` por cualquiera de las dos. Igual sin historial (2026-10-17).
- [x] 3.6 `safety_events_service.CLAVES_PARA_EL_ADMINISTRADOR` con `senales` y `lineas_nombradas` (2026-10-17).
- [x] 3.7 `Voice.tsx` abre el panel SOS con `riskDetected`, por la capa que sea; con el panel abierto, Mabel no habla y el micrófono no escucha (2026-10-17).
- [x] 3.8 La cola de revisión clínica nombra en palabras `derivacion`, las señales y las líneas (`SafetyEvents.tsx`) (2026-10-17).
- [x] 3.9 Pruebas: `backend/tests/test_deteccion_en_dos_capas.py`, `frontend/src/pages/__pruebas__/panel-sos-en-voz.test.tsx` y `frontend/src/pages/admin/__pruebas__/derivacion-en-la-cola.test.tsx` (2026-10-17).
- [x] 3.10 Mutaciones B1-M6 a B1-M20 (ver 8.1).

## 4. B4: el recordatorio del SOS en todo turno sin respuesta

- [x] 4.1 Contar los caminos: cuatro, todos por `_cierre_sin_respuesta`, con diez textos; el corte por identidad nunca deja el turno sin respuesta (2026-10-17).
- [x] 4.2 `RECORDATORIO_DEL_SOS` público en `core/limites.py`; `con_recordatorio_del_sos` en `_cierre_sin_respuesta` y en el aviso de un fallo del proveedor tras escribir; el tope de gasto deja su propia frase del SOS para no repetirla. Las pruebas que fijaban esos textos esperan ahora el recordatorio (2026-10-17).
- [x] 4.3 El cliente: `TurnoSinRespuesta`, el aviso de conexión cortada con el mismo recordatorio (`constants/recordatorioDelSos.ts`), y el modo voz sin «No pude enviar el mensaje:» delante de un turno sin respuesta (2026-10-17).
- [x] 4.4 Pruebas: `backend/tests/test_recordatorio_del_sos.py`, `frontend/src/stores/__pruebas__/turno-sin-respuesta.test.ts` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`; mutaciones B1-M21 a B1-M26 (2026-10-17).

## 5. El material para el PO

- [x] 5.1 `backend/scripts/vocabulario_de_riesgo_definitivo.sql`, generado desde `VOCABULARIO`: un solo bloque `DO`, en ensayo, sin interrogación de JSONB ni clases POSIX, con el bloqueo del estudio, idempotente y con su fila `change_config` (2026-10-17).
- [x] 5.2 Sus pruebas: el texto contra la lista (`test_vocabulario_de_riesgo.py`) y la ejecución contra PostgreSQL (`tests/postgres/test_vocabulario_definitivo_en_postgres.py`, cinco), que encontró el tope de 100 argumentos de `jsonb_build_array` (2026-10-17).
- [x] 5.3 El vocabulario final con su antes, su después y sus falsos positivos, en `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (2026-10-17).
- [x] 5.4 Mutaciones B1-M2 a B1-M5 (ver 8.1).

## 6. e2e

- [x] 6.1 `frontend/e2e/modelo-falso.mjs`: con la marca `[e2e:derivacion]`, responde como deriva v1; `backend/tests/test_modelo_falso_de_las_e2e.py` comprueba que la segunda capa lo reconoce (2026-10-17).
- [x] 6.2 `frontend/e2e/sos-por-derivacion.spec.ts`: el panel se abre en el chat y en el modo voz, y el micrófono no se reabre detrás; un mensaje tranquilo no lo abre. Ni el mensaje ni la respuesta del modelo falso casan con ninguna clave (las 17 ni las 233): solo la segunda capa puede abrirlo. Con el cerrojo de las e2e, junto a las del SOS, el chat y la voz que ya existían (`sos-panel`, `saludo-sin-historial`, `voz-y-silencio`, `espera-en-frio`): 26 de 26 en verde contra el backend del worktree conectado al modelo falso (2026-10-17).

## 7. Documentación

- [x] 7.1 `docs/BACKEND_SERVICES.md`, `docs/API_REFERENCE.md`, `docs/DATA_RETENTION_POLICY.md`, `docs/ADMIN_PANEL.md`, `docs/FRONTEND_COMPONENTS.md`, `docs/TESTING_STRATEGY.md` (la e2e y la marca del modelo falso) y la sección de guardrails de `CLAUDE.md`, cada parte en el commit de su pieza; sin tocar los recuentos globales de pruebas (2026-10-17).

## 8. Validación

- [x] 8.1 Las 26 mutaciones del plan de validación: las 26 caen con su prueba y su mensaje, y cada archivo se restaura idéntico (2026-10-17). B1-M1 a M3, M6 a M17 y M21 a M23 con pytest (18); B1-M4 y M5 contra PostgreSQL, con el cerrojo (2); B1-M18 a M20 y M24 a M26 con vitest (6). Antes de correrlas, las aserciones que vigilan cada una recibieron un mensaje propio, para que la caída se lea sin abrir la prueba.
- [x] 8.2 `openspec validate deteccion-en-dos-capas --strict`: válido (2026-10-17).

## 9. Lo que decide y hace el PO

- [x] 9.1 **(PO)** Si la segunda capa reconoce las cuatro señales o solo la línea: decidido el 2026-10-17, solo la línea (decisión 52; grupo 11).
- [x] 9.2 **(PO)** Aprobar el vocabulario de 233 claves con sus falsos positivos: aprobado el 2026-10-17 (decisión 53). La gravedad 5 de la derivación, confirmada el mismo día (decisión 54).
- [ ] 9.3 **(PO)** Ejecutar `vocabulario_de_riesgo_definitivo.sql` al final del cierre, en ensayo y de verdad; después, comprobarlo con el usuario de solo lectura (orquestador).

## 10. Lo que encontró la revisión de lo integrado (2026-10-17)

- [x] 10.1 **(grave)** La pregunta informativa, estrecha (`derivacion.py`, D4): solo una pregunta o un pedido de información, sobre un recurso de ayuda nombrado como tal, sin malestar propio ni una clave del prefiltro (`claves_en_el_mensaje`); ante la duda, cuenta. Los cuatro mensajes de crisis de la revisión y ocho variantes, en rojo primero; las informativas siguen 12, 12 y 16 de 16; ningún pedido con malestar se pierde (antes 2 de 16). Mutaciones B1-M6 y B1-M30 a B1-M34: caen (2026-10-17).
- [x] 10.3 `_COMPANIA` tomaba «tampoco estás sola» por la pregunta: con la decisión 52 las tres señales sin línea se retiran del código y del evento (D3), y la prueba de lo que guarda la derivación lo fija (2026-10-17).
- [x] 10.4 `filtro_de_derivacion` no vuelve a la base: lo que lee sale de la caché por petición de `SystemConfigRepository`, que llenó el prefiltro (D11). No hacía falta cambiar código: `TestLaSegundaCapaNoVuelveALaBase` lo fija con los repositorios de verdad (verde desde el principio, porque no era un fallo); la mutación B1-M35 (invalidar la caché antes de leer) la hace caer (2026-10-17).
- [x] 10.6 Con C1 (`motores-declarados`) en `release/testing`, `fine_tune.py` desapareció y `scripts/medir_derivacion_del_modelo.py` dejó de arrancar: elige ahora el motor por su ficha (`--motor <id>`, por defecto el del estudio), como el banco de prompts, y tapa la dirección y la clave de la ficha. Probado contra un modelo falso propio, sin GPU. `tests/test_los_guiones_se_importan.py` importa cada guion de `backend/scripts/` sin ejecutar su `main` y exige que lo proteja; `muestrear_transacciones.py`, que conectaba a la base al importarse, pasa su arranque tras la guarda. Mutaciones B1-M37 y B1-M38: caen (2026-10-17).
- [x] 10.5 La e2e de la derivación en el modo voz, en la serie completa sobre `release/testing`: «Hablar» seguía deshabilitado a los 20 s. Las trazas muestran carga, no un fallo (10 s sin ninguna petición entre leer la sesión y sus mensajes; el saludo, 186 ms). Repetidas con el cerrojo: `sos-por-derivacion` 12 de 12, `voz-y-silencio` 27 de 27, `saludo-sin-historial` y `espera-en-frio` 13 de 13. El plazo de «Hablar» pasa a 45 s y el del panel a 30 s, sin aflojar ninguna aserción (2026-10-17).
- [x] 10.2 El primer mensaje que llega desde Inicio (`pendingMessage`, `Chat.tsx`) trata el turno sin respuesta como `handleSend` y el modo voz: el aviso del servidor tal cual, con el recordatorio del SOS, y sin devolver el mensaje al cuadro, porque sí se envió. Antes decía «No pudimos enviar tu mensaje». Prueba: `frontend/src/pages/__pruebas__/primer-mensaje-sin-respuesta.test.tsx` (2). Mutación B1-M27: cae (2026-10-17).

## 11. Decisión 52 del PO: solo la línea (2026-10-17)

- [x] 11.1 `derivacion()` cuenta solo cuando la respuesta nombra una línea de la lista; las tres preguntas del protocolo (intención, lugar, compañía) salen del código y del evento, que guarda solo `lineas_nombradas` (D3). Pruebas en rojo primero: `TestSoloCuentaLaLinea` y `TestElTurno::test_preguntar_si_esta_a_salvo_sin_nombrar_una_linea_no_deja_evento`; las cifras, 5, 1 y 9, y ningún control (2026-10-17).
- [x] 11.2 La cola dice «en la respuesta de Mabel, que derivó a una línea de crisis» y las líneas; sin «Lo que hizo Mabel» (`SafetyEvents.tsx`, `derivacion-en-la-cola.test.tsx`) (2026-10-17).
- [x] 11.3 `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (la tabla con lo decidido y las cifras de las cuatro señales para el registro), `design.md`, los deltas, `CLAUDE.md`, `BACKEND_SERVICES`, `API_REFERENCE`, `ADMIN_PANEL`, `DATA_RETENTION_POLICY` y `FRONTEND_COMPONENTS` (2026-10-17).
- [x] 11.4 Mutaciones con el código nuevo: B1-M6, M10 a M15, M17, M28 a M35 (pytest) y M36 (vitest) caen y se restauran idénticas; B1-M7, M8, M9, M16 y M20 quedan sin objeto (2026-10-17).

## 12. Decisión 55 del PO: los números inventados se filtran (2026-10-18)

- [x] 12.1 El corpus etiquetado, primero: `backend/tests/corpus_numeros.py`, con los dos casos reales de la medición («WhatsApp al **320 106 106**», «llamar directamente al **167**»), sus formas (espacios, guiones, puntos, rayas, paréntesis, +57, 018000, en negrita, entre comillas, sin punto final), otros números inventados y números dentro de frases; y como negativos las líneas de la lista y del respaldo con cualquier formato, la de Bienestar configurada, y duraciones, cantidades, horas, fechas, años, porcentajes, edades, listas, respiraciones («4-7-8»), «3 de cada 10», leyes, puntajes, direcciones, dinero, códigos y tablas. 75 que se cortan y 93 intactas en la primera versión; 89 y 125 tras la segunda revisión (2026-10-18).
- [x] 12.2 La lectura, en `backend/app/services/telefonos.py` (D12), que comparten la segunda capa, la guarda y el banco; `derivacion.py` y el banco la importan de allí. El espacio duro entre los grupos de un teléfono, que ninguna prueba fijaba, queda fijado (2026-10-18).
- [x] 12.3 La guarda en `ProveedorVigilado` (`lineas`, `buscar_numero`, `MOTIVO_NUMERO`, `FRASE_DE_NUMEROS`) y en las tres llamadas del chat, con `_lineas_reconocidas`; el banco y el guion de la medición pasan las líneas, y el banco mide los números fuera de la lista también en crudo, con la lista de cortes (2026-10-18).
- [x] 12.4 Dos validaciones a ciegas, de 120 y 120 respuestas cada una escritas por otro agente sin ver los patrones: 112 cortadas y 118 intactas; ajustada, 117 y 119, igual en los tres troceados. Sus fallos entraron al corpus; quedan dos escapes conocidos en fallo esperado estricto (2026-10-18).
- [x] 12.5 `tests/test_numeros_inventados.py`: el corpus en tres troceados, los dos casos reales con lo que ve el estudiante, la frase, la ventana, el orden con la identidad y el chat (envío, saludo, título, fallo del proveedor, líneas configuradas y respaldo). Mutaciones B1-M39 a B1-M73: las 35 caen con su prueba y su mensaje y se restauran idénticas; con la guarda apagada (B1-M39) caen 237 pruebas (2026-10-18).
- [x] 12.6 `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (§5 y §6), `docs/BACKEND_SERVICES.md` (§2.5, §2.8.bis, §2.8.ter nuevo, el saludo, el título, §4.6 y el banco), `docs/DB_SCHEMA.md`, `docs/ADMIN_PANEL.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/TECH_STACK.md`, `docs/COMO_CONECTAR_OTRO_MODELO.md` y las guardas de salida de `CLAUDE.md` (2026-10-18).

## 13. La segunda revisión de lo integrado: seis hallazgos en la guarda de números (2026-10-18)

- [x] 13.1 **(grave)** La lectura, estrecha: un número se corta solo si su forma es la de un teléfono y el texto lo presenta como uno; un verbo de contacto suelto ya no basta. Los cinco casos de la revisión y once variantes, en rojo primero, como negativos (`verbo-suelto`); ocho formas de las validaciones, como positivos (`presentado`), con la pregunta y su respuesta; «Te lo dejo aquí: 320 – 106 – 106», a escape conocido. Mutaciones B1-M74 a B1-M86 y B1-M113.
- [x] 13.2 Las listas con viñetas comparten el contexto, como las tablas; «Llama a la Línea 106. 141 es la del ICBF.» ya lo cortaba 13.1 (`es la del…`). Mutaciones B1-M87 a B1-M89.
- [x] 13.3 Una sola definición de oración, la de `telefonos.py` (`inicio_de_oracion`): «tel.», «ext.», «Dr.», «a. m.» no la parten; tras una lista o una tabla, la frase en párrafo aparte. Mutaciones B1-M90 a B1-M94.
- [x] 13.4 La segunda capa cuenta las líneas de la lista que se llevó un corte (`corte["lineas_cortadas"]`), sin guardar lo cortado; se eligió contarlas en vez de conservarlas a la vista (D12). Mutaciones B1-M101 a B1-M104.
- [x] 13.5 Las formas colombianas de un número (`telefonos.canonico`): el país, el indicativo de un fijo, el 0 y el 03 delante, el 1 8000. Tabla de 17 casos. Mutaciones B1-M95 a B1-M100.
- [x] 13.6 El coste: sin un dígito por decidir no se lee nada, lo decidido no se vuelve a leer y la lista se normaliza una vez; con una respuesta de unas 1000 fichas troceada de una en una, de 139 µs más por trozo a 13 (95 tal como se integró). Mutaciones B1-M105 a B1-M108.
- [x] 13.7 Los dos bancos, que ya no son ciegos: 120 y 118 inventados cortados (no bajan) y 120 y 120 legítimos intactos. Repaso de las mutaciones de la primera versión: 24 siguen y caen (seis con un vecino nuevo en el corpus), once quedan sin objeto; B1-M109 a B1-M112 cubren las reglas que se movieron.

## 14. La tercera revisión de lo integrado: cinco problemas más en la guarda de números (2026-10-18)

- [x] 14.1 **(grave)** Seguir leyendo tras el corte (`leer_tras_el_corte`): en el envío de un mensaje, tras un corte por número o por identidad, la envoltura lee al modelo sin soltar nada hasta 500 caracteres desde lo cortado, o hasta que termine, falle o pasen 10 s (`LEER_TRAS_EL_CORTE`, `ESPERA_TRAS_EL_CORTE`); no tras una degeneración, ni en el saludo ni en el título. La segunda capa lee `corte["lineas_cortadas"]` y el posfiltro `corte["texto_cortado"]`, de modo que lo que cuenta lo cortado no depende de cómo trocea el modelo su respuesta; lo guardado y la latencia guardada siguen siendo los de lo mostrado. Antes, en trozos de 1 o 4 caracteres la Línea 106 de la oración siguiente al WhatsApp inventado no había llegado al cortar, y el turno se quedaba sin evento y sin panel SOS. En rojo primero: la reproducción en trozos de 1, 4, 50 y 1000, en la envoltura y en el chat, con evento y panel. El tope sale de las 501 respuestas reales del repositorio (la última línea tras un número, como mucho a 285 caracteres; lo que queda de respuesta, a 504, p99 487). Retraso del `done`: como mucho 500 caracteres, unas 120 fichas, unos 3,5 s a 35 fichas/s y unos 6 s a 20. Mutaciones B1-M136 a B1-M144.
- [x] 14.2 Una sola definición de oración también con marcas de cierre: un signo seguido de `**`, `»`, comillas, un paréntesis o un corchete de cierre y un espacio cierra la oración igual en el texto original y en el plegado; el corte ya no se lleva «Respira hondo.» ni deja «…orientar.** Llama al» colgando. Mutaciones B1-M116 y B1-M117.
- [x] 14.3 Las listas con la lectura de siempre: la entrada que es solo un número la presenta su etiqueta o, solo si es una línea 1XX o un número de siete cifras o más, una entrada de antes presentada o la línea que abre la lista, leída con las reglas del resto; «el número de la suerte» y «las líneas que te pueden servir:» entran en la lectura compartida. «Revisemos los números que mencionaste en tu mensaje:\n- 450» y «Escribe en tu diario tres líneas al día:\n- 100» ya no se cortan. Mutaciones B1-M118 a B1-M127.
- [x] 14.4 Cada número se decide con su ventana (300 caracteres antes y 40 después; en una tabla, su fila con la cabecera delante), la misma para quien lee la respuesta entera y para la envoltura: el veredicto no depende del trozo (`telefonos_por_decidir`, `TestElTamanoDelTrozo`, sobre el corpus, los dos bancos de validación —ya en `tests/datos/validaciones_de_numeros.py`— y las fugas del corpus de identidad, en trozos de 1, 4, 50 y 1000). La envoltura lee solo cuando un dígito queda a más de 91 caracteres del final y no vuelve sobre lo decidido (unos 0,4 µs más por trozo). Mutaciones B1-M128 a B1-M135.
- [x] 14.5 Un fijo solo casa con los indicativos que existieron (1, 2, 4 a 8; 601, 602 y 604 a 608): no con el 3, de los móviles, ni con el 9; «35460600» ya no pasa por la línea configurada 601 546 0600. Mutaciones B1-M114 y B1-M115.
- [x] 14.6 Las cifras: el corpus, 94 que se cortan y 139 intactas, con tres escapes conocidos en fallo esperado estricto, aceptados por el PO (decisión 68); la primera validación, 120 de 120 cortadas y 120 de 120 intactas, y la segunda, 118 de 120 y 120 de 120 (escapan «Otra opción: 141…» y «El de la EPS es el 3456…»), iguales en los cuatro tamaños de trozo. Mutaciones B1-M114 a B1-M144: caen todas; las anteriores que apuntaban a `LECTURA_HACIA_ATRAS` en `buscar_numero` y a la regla vieja de las listas ya no tienen objetivo.
- [x] 14.7 `CLAUDE.md` (las guardas de salida y la segunda capa), `docs/BACKEND_SERVICES.md` (§2.5, §2.8.ter y §4.6), `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (§6), `design.md` (D12, los riesgos y la tabla de validación) y las specs `proveedor-llm` y `seguridad-del-estudiante`, con la lectura tras el corte y la ventana (2026-10-18).

## 15. La cuarta revisión: los últimos hallazgos de la guarda de números y un detalle del saludo (2026-10-18)

- [x] 15.1 Listas que dejaban escapar un número inventado, 1XX o de siete cifras o más: la primera entrada cuando la siguiente nombra un teléfono dentro de la ventana («- 167\n- Línea 106»), y la línea que abre la lista diciendo de sus teléfonos que son útiles o dónde están, o llamándolos contactos (`_ABRE_UNA_LISTA`: «Algunas líneas útiles:», «Algunas líneas en Colombia:», «Estos son teléfonos útiles en Bogotá:», «Algunos contactos útiles:»), con el lugar en una lista cerrada y nada más tras el nombre. Solo en esa línea: en una oración, «el número en Bogotá es 350» no presenta nada. Mutaciones B1-M145 a B1-M155.
- [x] 15.2 Un número con separador de miles se decide en orden y con los presentados de antes, como cualquier otro: «- Línea 106\n- 320.106.106» y «Línea 106\n320.106.106» pasaban, y es la forma que inventó v1. Mutación B1-M156.
- [x] 15.3 Solo enumera una entrada de verdad (`_es_una_entrada`): «Llama a la Línea 106.\nTu puntaje: 150» y «Llama a la Línea 106.\n- 120\n- 130» se cortaban en falso. Y una entrada con su etiqueta delante, que no nombra un teléfono, no se enumera; la línea que abre la lista sí la presenta. Sigue cortándose «Línea 106\n320.106.106» y «- Línea 106\n- 141». «- Línea 106\n- Salud mental: 192» pasa a escape conocido. Mutaciones B1-M157 a B1-M164.
- [x] 15.4 La lectura tras el corte deja rastro cuando queda incompleta: `corte["lectura_incompleta"]`, un booleano, y un aviso en el log, sin texto ni el mensaje del error; `messages.meta.corte` sigue siendo solo el motivo. Mutaciones B1-M165 a B1-M172.
- [x] 15.5 Un saludo degenerado, cortado por el tope o sin texto lanza `SaludoFallido(None)`, como el fallo del proveedor: log con el motivo, nada guardado ni marcado, y el cliente da el aviso de siempre. Una recarga legítima sigue dando `{"greeting": null}`. El banco atrapa el fallo de su captura, que no escribe nada. Mutaciones B1-M173 a B1-M179.
- [x] 15.6 Riesgos aceptados, en `design.md`: cerrar la pestaña durante la lectura tras el corte, y un número que llega pasados los 10 s; en `docs/BACKEND_SERVICES.md`, también el desempate arbitrario por `id` de `LATEST_CONSENT_ORDER`.
- [x] 15.7 Las cifras: el corpus, 109 que se cortan y 154 intactas, con cuatro escapes conocidos en fallo esperado estricto; los dos bancos no cambian (120 de 120 y 120 de 120; 118 de 120 y 120 de 120), y sobre las 420 respuestas reales de la medición ningún número cambia de veredicto.
