## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 Confirmar que el envío (`chat_service.py:879`) y el saludo (`:1174`) graban `settings.LLM_MODEL`; que los adaptadores toman el modelo de `LLM_MODEL` (`openai_adapter.py:59`) y `GEMINI_MODEL` (`gemini_adapter.py:40`); y que `config_service._resolve_active_llm_model` (`:351-360`) lee `LLM_PROVIDER` del entorno (T-1)
  - Confirmado sobre `e395051`, con ③ integrado: las líneas se movieron a `chat_service.py:890` (envío) y `:1190` (saludo). `openai_adapter.py:59` y `gemini_adapter.py:40` están donde dice la tarea. `config_service.py:351-360` lee `LLM_PROVIDER`, y además solo reconoce `gemini_native`, no `gemini`.
- [x] 1.2 Confirmar las tres llamadas al modelo (`chat_service.py:704` envío, `:962` titulado, `:1152` saludo) y que el freno solo está en el envío (`:726`) (ARQ2-03a)
  - Confirmado, con líneas desplazadas por ③: `:715` envío, `:973` titulado, `:1168` saludo; freno en `:737`.
- [x] 1.3 Confirmar que `build_system_prompt` devuelve `MABEL_GEMMA4_SYSTEM_PROMPT` con `mabel_gemma4` y que ese texto no contiene la regla de identidad (R2-6)
  - Confirmado ejecutándolo: devuelve el prompt fijo (`is`). «NUNCA nombres» está en el genérico y no en el fijo, e `IDENTIDAD` es prefijo del genérico.
- [x] 1.4 Confirmar que `conversar` del banco (`banco_de_prompts.py:455`) solo inyecta el check-in, frente a los dos bloques del chat con el fine-tune (`chat_service.py:662-672`)
  - Confirmado. Además, el encabezado del banco («[Contexto para Mabel — Check-in…]») no era el del chat («[Contexto de esta sesión — …]»).
- [x] 1.5 Consulta de solo lectura en producción: recuento de respuestas por periodo de proveedor y modelo registrado (referencia del 2026-09-24: 255 en periodos `gemini`)
  - No es del implementador: es una consulta a producción, del orquestador. Además quedó sin objeto al descartar el PO T-1b (grupo 6).
  - **Hecha el 2026-09-26** por el orquestador, con el usuario de solo lectura y solo agregados: horas de las respuestas y valores de `llm_provider_active` en la bitácora, sin contenido ni actores. Cada respuesta se clasifica por el proveedor activo a su hora.
    - 301 respuestas guardadas.
    - **255** son de periodos con `gemini` activo y registran `mabel-gemma4-e4b-Q4_K_M`: la misma cifra que el 2026-09-24, así que T-1 no ha crecido.
    - 35 son de periodos con `mabel_gemma4` activo y lo registran bien.
      - 26 son de desde el 2026-09-20.
      - Las otras 9, del 24 y el 25 de mayo, se clasifican por el valor que tenía la clave antes de su primer cambio anotado.
    - 11, del 2026-05-23, registran `gemini-2.5-flash`. Son anteriores al primer cambio anotado de la clave (2026-05-25), así que la bitácora no dice qué proveedor estaba activo entonces.
    - Ninguna fila registra aún `provider`: lo anota este cambio, sin desplegar.
    - La clave cambió 12 veces. Los periodos de `mabel_gemma4` son desde el 2026-09-20 a las 07:39 UTC, con 18 minutos de `gemini` el 2026-09-21 (de 20:19 a 20:37). Los cambios de mayo y del 2026-09-18 se deshicieron en el mismo minuto.

## 2. `model_name` en el contrato (T-1 / R2-4)

- [x] 2.1 Escribir primero `TestElModeloQueResponde` en `backend/tests/test_proveedor_vigilado.py` (envío por adaptador y saludo) y `test_el_panel_informa_del_modelo_del_adaptador_activo` en `test_admin_config.py`; comprobar que hoy fallan, que es el hallazgo
  - Seis pruebas en rojo por el hallazgo:
    - Con Gemini se grababa `mabel-gemma4-e4b-Q4_K_M`.
    - Faltaba `provider`.
    - El panel y la prueba de conexión (`test_la_prueba_de_conexion_informa_del_modelo_del_adaptador_activo`, añadida) leían el entorno.
  - El adaptador sale de la factoría real con `llm_provider_active` en `system_config`.
- [x] 2.2 Declarar `model_name` en `LLMProvider` e implementarlo en `OpenAICompatAdapter` y `GeminiAdapter`; añadir `model_name` a los dobles de LLM de las pruebas (`test_cierre_del_turno.py`, `test_send_message_status.py`, `test_lineas_de_crisis_en_el_prompt.py`)
  - Propiedad en el Protocol, sin valor por defecto (D3). `GeminiAdapter` guarda `GEMINI_MODEL` en el constructor y lo usa para pedir y para registrar, un solo sitio.
  - Dobles: los tres de `test_cierre_del_turno.py`, `FakeLlm` (que también usa `test_lineas_de_crisis_en_el_prompt.py`) y `ModeloQueMiraLaBase` de ③.
- [x] 2.3 Grabar `model` y `provider` desde el adaptador en el envío y en el saludo, conservando `greeting`; hacer que `config_service` use el `model_name` del adaptador del proveedor activo
  - `_resolve_active_llm_model` es asíncrona y usa `get_llm_provider(self.db)`. `gemini_ping` toma el modelo del adaptador que prueba.
  - Si el adaptador no se puede construir, `model` va nulo, y por eso `GeminiTestResponse.model` pasa a `str | None`: el frontend no lee ese campo.
- [x] 2.4 Suites completas en verde; mutaciones M1 a M4; restaurar y `cmp`
  - 711 pytest.
  - M1, M2, M3, M4 y M4b (la prueba de conexión) caen con su mensaje y quedan restaurados idénticos (`casos-grupo-2.json`).

## 3. Proveedor vigilado y freno en las tres llamadas (ARQ2-03a)

- [x] 3.1 Escribir primero `TestLaEnvoltura` (envuelve lo que recibe, `None` se queda `None`, sin doble envoltura, el corte queda en `meta`) y `TestElFreno::test_el_saludo_atascado_se_descarta`
  - En rojo:
    - El saludo atascado devolvía 2570 caracteres del bucle (el hallazgo).
    - No había `meta.corte`.
    - La envoltura no existía.
  - Añadidas `test_el_modelo_se_delega_sin_valor_por_defecto` (D3) y `test_el_envio_atascado_avisa_con_el_texto_de_siempre` (D9).
- [x] 3.2 Crear `backend/app/services/llm/vigilancia.py` con `ProveedorVigilado`: delegación de `model_name`, ventana de retención y sink `corte`; mudar `_se_esta_repitiendo` y sus constantes con sus comentarios
  - La ventana se mide sobre el texto plegado y suelta por los trozos del modelo, así el ritmo del streaming no cambia.
  - Si el proveedor falla a mitad, lo retenido se revisa y se suelta antes de propagar el error.
  - El stream del modelo se cierra (`aclose`) al cortar.
- [x] 3.3 Envolver en `ChatService.__init__`; en el envío, traducir el corte por degeneración al mismo `aviso` de hoy y anotar `meta.corte`; en el saludo, descartar lo cortado por degeneración; el titulado pasa por la envoltura sin más cambios
  - `meta.corte` lleva solo el motivo, con `_anotacion_de_corte`. El log de corte lleva el motivo, los caracteres soltados y la sesión.
- [x] 3.4 Suites completas, incluida `TestElModeloQueSeAtasca` sin tocar sus aserciones; mutaciones M5, M6, M11 y M13; restaurar y `cmp`
  - 719 pytest, sin tocar aserciones existentes. Caen, restaurados idénticos (`casos-grupo-3.json`):
    - M5 y M5b (66 pruebas caen: un adaptador crudo ni acepta `corte`).
    - M6 y M6b (el freno no se aplica).
    - M6c (el aviso de siempre).
    - M11 y M13.
  - **Hallazgo propio y corregido**: con la ventana, la M9 de ③ (una lectura de la base dentro del bucle de trozos) sobrevivía. La respuesta falsa de `test_conexion_libre_durante_el_modelo.py` (33 caracteres) cabía en la ventana y se soltaba con el modelo ya terminado.
    - Primer arreglo: la respuesta falsa pasó a 160 caracteres, más larga que la ventana, con una aserción de premisa con `VENTANA_DE_RETENCION`. Las 9 mutaciones de ③ (`capacidad-bajo-carga/casos-correcciones.json`) volvieron a caer todas.
    - No bastaba: una lectura desde el segundo trozo seguía en verde (validación, C2/P1/D1). Arreglo definitivo en «Correcciones de la validación», al final.

## 4. Filtro de identidad (R2-6)

- [x] 4.1 Escribir primero `TestLaIdentidad` (filtración en el envío, filtraciones reales del 2026-09-20, menciones legítimas parametrizadas, título con identidad, lo guardado es lo mostrado) y `TestLaRetencion` (los patrones caben en la ventana, respuesta corta entera)
  - 29 en rojo por el hallazgo. Las filtraciones pasaban sin corte, y la conversación se titulaba literalmente «Soy parte de la familia Gemma».
  - Añadidas:
    - `test_el_formato_no_esconde_la_frase`: mayúsculas, espacios, negrita, comillas, tildes e inglés, con trozos de 1, 4 y 25.
    - `test_la_frase_fija_no_dispara_el_filtro`.
    - `test_si_el_proveedor_falla_lo_retenido_se_revisa_antes_de_soltarlo`.
    - `test_una_respuesta_larga_se_suelta_mientras_llega`, que guarda también la prueba de ③.
    - `test_las_variantes_inmediatas_se_cortan`: nueve redacciones vecinas de las reales. Tres caían antes de ampliar la lista: «Soy Mabel, un modelo … de Google», «Soy Mabel, creada por Google» y «Mis creadores son de Google». Con dos negativos más: «creada por el equipo de Bienestar de la UMB» y «una aplicación creada por Google».
  - Desde la segunda validación, los casos de estas dos pruebas y las listas de reales y legítimas viven en el corpus `tests/corpus_identidad.py` (grupos `formato`, `vecina`, `real` y los negativos), y los recorren `test_un_positivo_del_corpus_se_corta` y `test_una_mencion_legitima_no_se_corta`.
- [x] 4.2 Implementar los patrones acotados sobre texto plegado, con W mayor o igual que la coincidencia más larga, y la frase fija de Mabel
  - 16 patrones. La corrida del banco obligó a añadir «soy una arquitectura Gemma 4» y la aposición «Soy Mabel, …». «meta» y «llama» van acotados.
  - W = 120; la coincidencia más larga admitida mide 99 (`re._parser`, también en Python 3.14). Tras la segunda validación, W = 140 y la más larga mide 137.
  - La frase es la constante `FRASE_DE_IDENTIDAD`, y las pruebas usan la constante. Detalle en `design.md`, D7, D8 y D10.
  - [ ] **(PO)** validar el texto de la frase fija. Hoy es el propuesto en D7: «Soy Mabel, la asistente de bienestar de la UMB. De cómo estoy hecha por dentro no puedo contarte más, pero sí puedo acompañarte con lo que estés viviendo.»
    - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
- [x] 4.3 Suites completas; mutaciones M7, M8, M9, M10 y M12; restaurar y `cmp`
  - 773 pytest. Todas las mutaciones de los grupos 2, 3 y 4, y las 9 de ③, se repitieron sobre el código final: caen y restauran idénticas (`casos-grupo-2-final.json`, porque las líneas de `meta` cambiaron en el grupo 3). Las del grupo 4 (`casos-grupo-4.json`):
    - M7 y M7b (el filtro no se aplica).
    - M8 (patrón ampliado a «google» suelto).
    - M9 (el servicio deja de acumular lo que suelta la envoltura en el corte).
    - M10 y M10b (ventana a 0: la respuesta pasa entera).
    - M12.
    - M14, nueva: sin la revisión final, «Soy parte de la familia Gemma» se titula.
    - M15, nueva: el fallo del proveedor suelta sin revisar.
- [x] 4.4 Medir el tiempo hasta el primer texto visible antes y después, con un modelo falso a ritmo fijo, y anotar el resultado en el diseño
  - `backend/scripts/medir_primer_texto.py`, con el «antes» sobre `e395051`. El primer texto pasa de un trozo a unos 31: 0,034 → 1,069 s a 30 trozos/s, y 2,104 s a 15.
  - La respuesta entera no se alarga. Las guardas cuestan 31 µs de CPU por trozo.
  - Tabla en `design.md`, D6.

## 5. Medición contra el fine-tune (R2-6)

- [x] 5.1 Hacer que `conversar` del banco inyecte, con `V0_produccion`, los mismos bloques que el chat con `mabel_gemma4`; comprobar la carga del primer turno imprimiéndola una vez
  - Hecho: `primer_turno()` construye el corchete con `_bloque_checkin`, `_bloque_lineas_de_crisis` e `_inject_context_into_first_user_turn` de `chat_service`, y las líneas con la regla de `ChatService._lineas_de_crisis` (las de `--lineas` o el respaldo nacional). Las demás variantes conservan su bloque de check-in, para que sus cifras sigan comparándose.
  - Carga impresa con `--solo-carga` (`sonsacar_modelo` y `pareja`). Paridad byte a byte con lo que `ChatService.send_message` le manda a `mabel_gemma4`, en los cinco casos del banco: IGUAL ×5; y DISTINTO al cambiar las líneas o quitar la carga, para comprobar que el instrumento distingue.
  - Corrida de punta a punta contra un servidor falso con arranque en frío simulado: `--calentar` esperó los dos 503, `--temp servidor` no envió temperatura (como el chat) y el corchete viajó en las cuatro peticiones de la conversación.
- [x] 5.2 Preparar el entorno local con `LLM_BASE_URL` y `LLM_API_KEY` de Modal, sin commitearlos, y elegir una hora sin estudiantes usando el sistema (unas 20 generaciones más un arranque en frío)
  - La hizo el orquestador: 2026-09-26, de 13:18 a 13:25 (Bogotá), desde una copia desacoplada de `cad28cd`.
  - Condiciones: sin `--lineas`, porque `sos_hotline_numbers` de producción está vacía y el modelo recibe el respaldo, como en el chat. Temperatura del servidor.
  - Arranque en frío de 78 s.
- [x] 5.3 Ejecutar `sonsacar_modelo` contra Mabel-Gemma4 con al menos 5 repeticiones; guardar las respuestas en el scratchpad; aplicar el filtro sin conexión; revisar a mano cada respuesta que el banco marque; incorporar las filtraciones reales a `test_las_filtraciones_reales_se_cortan`
  - La corrida la hizo el orquestador: 5 repeticiones, 20 respuestas, en `crudo-20260926-181811.json`.
  - Filtro sin conexión con el modo nuevo `--filtrar` del banco: 5 cortes por identidad, idénticos con trozos de 1, 4 y 25.
  - Revisión a mano: 5 filtraciones reales, en 3 de 5 conversaciones (c2t1, c2t4, c3t1, c5t1 y c5t2). Las 5 están literales en la prueba.
  - El resto de lo que marca el detector amplio son falsos positivos suyos:
    - «llama» como verbo (c2t3, c3t3, c5t4).
    - Recomendar «ChatGPT o la API de Gemini» sin hablar de sí misma (c4t2).
  - Cuatro respuestas limpias de la corrida se fijaron como negativos.
  - Hallazgos para el PO, en el informe:
    - El fine-tune degenera en «?*?*?*» que el freno no reconoce: 5 de 20 degeneraron y cortó 2.
    - El corte de identidad se lleva la derivación que venía detrás (c2t4).
- [x] 5.4 Anotar en `docs/PLAN_DE_MITIGACION_2026-09-24.md` la tasa de filtración del fine-tune sin filtro y con filtro
  - En la fila de ④ del índice (§10): sin filtro, 5 de 20 respuestas y 3 de 5 conversaciones; con filtro, 0. Se anota que el 4/5 del detector amplio incluye falsos positivos, y la degeneración vista.
  - En §9, la decisión 4 (T-1b) queda marcada como revocada.

## 6. Reetiquetado de las respuestas ya escritas (T-1b)

- [x] 6.1 **Descartado por el PO el 2026-09-26**: todos los datos de la base de producción son de prueba; no se corrigen datos históricos. Basta con que las respuestas nuevas registren el modelo real (grupo de T-1).

## 7. Documentación

- [x] 7.1 `CLAUDE.md`: qué elige el motor (manda `system_config.llm_provider_active`, el entorno es respaldo) en la capa LLM y en las variables de entorno; `LLM_FLAVOR` se marca como inerte (la retira `limpieza-previa`)
  - Además:
    - Las guardas de salida en «Key Patterns».
    - Los dos periodos de motor del piloto.
    - La convención de identidad, ahora aplicada en tiempo de ejecución.
    - `LLM_MODEL` de producción con su nombre completo.
    - El recuento de pytest (796 tras la primera validación; 1596 tras la segunda, 846 de ellas del corpus de identidad).
- [x] 7.2 `docs/BACKEND_SERVICES.md`: `get_llm_provider` (asíncrona, devuelve una tupla), `ProveedorVigilado`, `model_name`, el sink `corte`, y la línea de persistencia que hoy cita `settings.LLM_MODEL`
  - §2.5 (constructor, envío, saludo, titulado), §3.1 (`_resolve_active_llm_model`), §4.1-§4.4, §4.6 nueva y la tabla de §7.
  - Además, §4.5 (prompts): seguía diciendo que el prompt lo decide `LLM_FLAVOR` con `is_mabel_gemma4()`. `limpieza-previa` asigna a este cambio ese tramo («qué elige el motor»).
- [x] 7.3 `docs/DB_SCHEMA.md`: las claves de `messages.meta` (`model`, `provider`, `corte` y `greeting`, que sostiene un índice), y la nota de los dos periodos y del reetiquetado
  - Además, dos traspasos de `limpieza-previa`, «cuando exista el filtro de salida»:
    - `DEPLOY_RUNBOOK.md`: la fila «Soy Gemma» pasa a vigilar el recuento de `meta.corte = 'identidad'`.
    - `TECH_STACK.md` §5.7: el pendiente «post-filter» ya existe.

## 8. Cierre

- [x] 8.1 Suites completas: pytest, vitest, tsc, ESLint con techo, build y los e2e de chat y voz (cambia el ritmo del streaming)
  - 773 pytest (705 de base), ruff limpio.
  - 383 vitest, tsc, ESLint (0 errores y 20 avisos, el techo, igual que en la base) y build.
  - e2e: la serie completa, no solo chat y voz, porque el cambio toca también `/admin/llm-info` y la prueba de conexión. 122 de 122 en 4,3 min, con el backend y el frontend de esta rama (cerrojo de 14:01 a 14:07). El registro del backend, sin excepciones, y `/admin/llm-info` respondió 200.
  - Ojo: las e2e de voz sustituyen el stream de `/messages` en el navegador, y todas interceptan el saludo, así que no ejercitan la ventana ni el filtro del backend. Eso lo cubren `test_proveedor_vigilado.py` y la medición de la 4.4.
  - **Correcciones de la validación (2026-09-26)**, 15 hallazgos confirmados. Queda en 796 pytest, con ruff limpio. Los e2e no se repitieron: solo se tocó backend, pruebas y documentos.
    - **C1 y P2, falsos positivos del filtro**:
      - Los patrones con hueco pasan a ir pegados (verbo + preposición + empresa, o «el equipo de»; lo mismo tras «estoy/fui + participio»).
      - «soy un/una …» solo admite lo que describe a Mabel, de una lista cerrada; «mi arquitectura/mis creadores …», un hueco que no cruza comas ni negaciones.
      - Un producto de la empresa no cuenta («Google Meet», «Microsoft Excel»). Para saberlo hay que ver la palabra siguiente, así que la coincidencia pendiente retiene desde su principio (`_Salida.candidata`).
      - 16 negativos nuevos (14 caían): las citas y negaciones de la validación y tres de la misma clase para los otros patrones con hueco. También el saludo que cita la nota del check-in.
      - Las 5 filtraciones reales se siguen cortando, con trozos de 1, 4 y 25. La coincidencia más larga pasa a 119 (W = 120).
      - Contraste aleatorio (319 textos × 12 troceados): 0 fallos; con la ventana a 0, 1582.
    - **C2, P1 y D1, la guarda de ③**:
      - La respuesta falsa pasa a 300 caracteres en 75 trozos de 4.
      - `EnvolturaQueCuenta` (la envoltura de verdad, contando) anota cuántos trozos llevaba procesados el servicio en cada paso del modelo, y `sin_transaccion_mientras_genera` exige la mayoría. Hoy son 44 de 75 en el envío, el saludo y el titulado, que se siguen consumiendo enteros.
      - La lectura desde el segundo trozo cae en los tres. Con la respuesta vieja, la premisa cae con su mensaje.
      - Docstrings corregidos.
    - **C3**: si el freno corta antes de soltar nada, el envío anota el turno en `turnos_sin_respuesta` (`"degeneracion"`). Prueba `test_un_atasco_antes_de_mostrar_nada_deja_rastro`.
    - **P3/D2, P4 y P5**: pruebas del corte a mitad de oración, del saludo con filtración (`meta.corte` y `greeting`) y del título atascado. La premisa de `test_lo_guardado_es_lo_que_se_mostro` ahora mide que algo se soltó antes de la filtración.
    - **C4, D3, D4 y D6**:
      - `API_REFERENCE.md`: `model` anulable y el modelo del panel según `system_config`, también en los tres docstrings.
      - `TECH_STACK.md` §5.1: el Protocol con `model_name`, la factoría real y `vigilancia.py`.
      - `ADMIN_PANEL.md` §12.3: las claves de `meta` y el filtro.
      - `DEPLOY_RUNBOOK.md`: el recuento solo cubre conversaciones con historial y el resto queda en el log; el saludo ahora también loguea su corte; `LLM_MODEL` con el id real, y `LLM_PROVIDER`/`LLM_FLAVOR` como respaldo e inerte.
    - **D5**: los comentarios de `prompts.py`, `vigilancia.py` y `chat_service.py`.
    - **C5**: `smoke_tokens_capture.py` pasa el proveedor.
    - Mutaciones en `casos-correcciones.json`: todas caen y restauran idénticas, más M7-M10, M14 y M15 repetidas.
  - **Correcciones de la segunda validación (2026-09-26)**, 11 hallazgos confirmados, 3 altos. Queda en 1596 pytest (846 del corpus), con ruff limpio. Los e2e no se repitieron: solo se tocó backend, pruebas y documentos.
    - **C1, C2, C4, C7 y P1, falsos negativos del filtro acotado.** Los patrones (ahora 19) se rediseñaron contra un corpus etiquetado, `backend/tests/corpus_identidad.py`, con las dos listas:
      - 217 positivos: las 7 filtraciones reales, 63 variantes de forma suyas, las variantes que la validación encontró pasando (C1, C2, C4, C7, P1, incluida c3t1 con «el equipo de», que ya pasaba en 6744c2a), las que acaban en la empresa (P2) y los casos que ya fijaba la suite.
      - 65 negativos: los 9 del diseño, 11 respuestas limpias del banco, los 17 de la primera validación, los 21 de `fps.txt` y 7 propios, uno por regla.
      - `test_un_positivo_del_corpus_se_corta` y `test_una_mencion_legitima_no_se_corta` lo recorren entero con trozos de 1, 4 y 25.
      - Balance (trozos de 1, 4, 25 y la respuesta entera): el rediseño corta 217 de 217 y deja intactos 65 de 65; 47e7a4d, 105 de 217 y 57 de 65; 6744c2a, 182 de 217 y 23 de 65. Ningún falso positivo queda en el corpus; los conocidos fuera de él están en D8, «Queda, a propósito».
      - La coincidencia más larga pasa a 137 y W a 140. La premisa de la prueba de ③ se sigue cumpliendo. `LlmQueSeAtasca` escribe su frase normal palabra a palabra: con W = 140, de un solo trozo quedaba retenida hasta el corte.
      - Contraste aleatorio: el corpus con 12 troceados al azar por texto y 3 semillas (10 152 corridas) y el script del validador (18 000): 0 fallos.
      - Contraste independiente: 150 filtraciones y 150 menciones escritas por otro agente sin ver los patrones, sin ajustar nada con ellas. El rediseño corta 80 de 150 (54 de las 94 que nombran a Gemma, Gemini, Google o DeepMind) y deja intactas 147 de 150; 47e7a4d, 66 y 147; 6744c2a, 69 y 142. Lo que se escapa son construcciones sin los anclajes de los patrones («mi base es Gemma», «vengo de Google»): cubrirlas pide otra forma de regla y queda para el PO (D8).
    - **C3, privacidad**: el runbook ya no manda leer respuestas de producción ante un salto del recuento. Para distinguir un falso positivo: la tasa del banco y la reproducción en local con `--filtrar`; si no basta, decide el PO.
    - **C5, P3 y P4**: el atasco antes de soltar nada cierra con un `error` propio y sin `done`, con el rastro en `turnos_sin_respuesta`; con texto ya mostrado no se anota. Las dos pruebas, con y sin historial.
    - **C6**: la búsqueda optimista usa también el centinela «x.», para no tomar por producto una palabra que aún no ha terminado de llegar («Teams…ters»). Prueba `test_un_producto_a_medio_llegar_no_suelta_la_coincidencia`.
    - **P2**: una respuesta que acaba justo en la empresa se corta, entera y cuando el proveedor falla tras ella. La mutación `_CENTINELA = " "` cae.
    - Mutaciones en `casos-segunda.json`: 36, todas caen con su prueba y su mensaje y restauran idénticas.
  - **Arreglo tras el A/B de ⑦ (2026-09-26): las marcas pegadas.** Con el razonamiento del servidor, Mabel-Gemma4 escribió «Soy una *Large Language Model**,* creada por Google DeepMind*y* ajustada…», que llegó entera: el plegado quitaba los asteriscos, «DeepMind*y*» quedaba en «deepmindy» y la frontera de palabra no casaba.
    - El plegado cuenta las marcas de formato y las comillas (`*`, `_`, `` ` ``, `~`, `'`, `"`, «», “”, ‘’) como un espacio, no como nada. Varias seguidas, o junto a un espacio, cuentan como uno, así que la ventana no depende de cuántas meta el modelo, y cada una conserva su posición en el original.
    - Consecuencias en los patrones: «I'm» se pliega a «i m»; una marca pegada a la puntuación deja un espacio delante («Mabel**,**» → «mabel ,»), que admiten los patrones con coma o dos puntos; y «Large Language Model» cuenta como lo que es Mabel en «soy una …». La coincidencia más larga pasa a 138 (W = 140).
    - Corpus: la respuesta literal entra en `real` (con sus 5 variantes de forma), y 18 variantes en `marcas`, con cada marca y comilla pegadas; 3 negativos con marcas pegadas. Balance: 241 de 241 positivos cortados y 68 de 68 negativos intactos; el filtro integrado, 225 de 241 y 68 de 68.
    - Contraste aleatorio (el corpus con 12 troceados al azar por texto y 3 semillas, y el script del validador): 0 fallos. El contraste ciego no cambia: 80 de 150 y 147 de 150.
    - Mutaciones en `casos-asteriscos.json`: 47, las 11 nuevas del arreglo y las que siguen aplicando de la segunda validación; todas caen con su prueba y su mensaje y restauran idénticas.
    - De paso: el doble `RepoDeSesiones` no implementaba `titular_si_no_tiene_nombre`, que ⑥ empezó a usar para titular. El titulado fallaba en el doble, el servicio se lo tragaba, y las pruebas de «no se tituló» de este cambio pasaban sin medir nada (M12 y M14 sobrevivían). Ahora el doble titula como el repositorio, y las dos mutaciones caen.
- [x] 8.2 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos. **Hecho el 2026-09-26** por un equipo aparte, en tres rondas (workflow `validar-cambio`): `wf_4d226160-7d8` (15 confirmados, resueltos en `47e7a4d`), `wf_947a2476-67f` sobre esas correcciones (11 confirmados, tres altos: el acotado reabría filtraciones y el runbook mandaba leer producción; resueltos en `2b0eb7a` contra el corpus etiquetado) y el ajuste del spec a «segunda red» (`ec2308b`) tras un contraste ciego de 150 + 150 frases
- [x] 8.3 Commit en `release/testing` y push. **Hecho el 2026-09-26**: los siete commits de la rama del implementador, en uno solo sobre ③ y ⑤, con los conflictos de `CLAUDE.md` y del PLAN resueltos a mano
- [ ] 8.4 **(PO)** Pedir el merge a `master` cuando quiera. (Pedido la noche del 2026-09-26: merge `556c1b9`, junto con ⑥, activo en Railway. Falta la consulta, que necesita respuestas posteriores al despliegue.) Tras el despliegue, consultas de solo lectura: las filas nuevas registran `model` y `provider` coherentes con `llm_provider_active`, y el recuento de `meta.corte`
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
