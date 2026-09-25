## 1. Verificar los hallazgos contra el código actual

- [ ] 1.1 Confirmar que el envío (`chat_service.py:879`) y el saludo (`:1174`) graban `settings.LLM_MODEL`; que los adaptadores toman el modelo de `LLM_MODEL` (`openai_adapter.py:59`) y `GEMINI_MODEL` (`gemini_adapter.py:40`); y que `config_service._resolve_active_llm_model` (`:351-360`) lee `LLM_PROVIDER` del entorno (T-1)
- [ ] 1.2 Confirmar las tres llamadas al modelo (`chat_service.py:704` envío, `:962` titulado, `:1152` saludo) y que el freno solo está en el envío (`:726`) (ARQ2-03a)
- [ ] 1.3 Confirmar que `build_system_prompt` devuelve `MABEL_GEMMA4_SYSTEM_PROMPT` con `mabel_gemma4` y que ese texto no contiene la regla de identidad (R2-6)
- [ ] 1.4 Confirmar que `conversar` del banco (`banco_de_prompts.py:455`) solo inyecta el check-in, frente a los dos bloques del chat con el fine-tune (`chat_service.py:662-672`)
- [ ] 1.5 Consulta de solo lectura en producción: recuento de respuestas por periodo de proveedor y modelo registrado (referencia del 2026-09-24: 255 en periodos `gemini`)

## 2. `model_name` en el contrato (T-1 / R2-4)

- [ ] 2.1 Escribir primero `TestElModeloQueResponde` en `backend/tests/test_proveedor_vigilado.py` (envío por adaptador y saludo) y `test_el_panel_informa_del_modelo_del_adaptador_activo` en `test_admin_config.py`; comprobar que hoy fallan, que es el hallazgo
- [ ] 2.2 Declarar `model_name` en `LLMProvider` e implementarlo en `OpenAICompatAdapter` y `GeminiAdapter`; añadir `model_name` a los dobles de LLM de las pruebas (`test_cierre_del_turno.py`, `test_send_message_status.py`, `test_lineas_de_crisis_en_el_prompt.py`)
- [ ] 2.3 Grabar `model` y `provider` desde el adaptador en el envío y en el saludo, conservando `greeting`; hacer que `config_service` use el `model_name` del adaptador del proveedor activo
- [ ] 2.4 Suites completas en verde; mutaciones M1 a M4; restaurar y `cmp`

## 3. Proveedor vigilado y freno en las tres llamadas (ARQ2-03a)

- [ ] 3.1 Escribir primero `TestLaEnvoltura` (envuelve lo que recibe, `None` se queda `None`, sin doble envoltura, el corte queda en `meta`) y `TestElFreno::test_el_saludo_atascado_se_descarta`
- [ ] 3.2 Crear `backend/app/services/llm/vigilancia.py` con `ProveedorVigilado`: delegación de `model_name`, ventana de retención y sink `corte`; mudar `_se_esta_repitiendo` y sus constantes con sus comentarios
- [ ] 3.3 Envolver en `ChatService.__init__`; en el envío, traducir el corte por degeneración al mismo `aviso` de hoy y anotar `meta.corte`; en el saludo, descartar lo cortado por degeneración; el titulado pasa por la envoltura sin más cambios
- [ ] 3.4 Suites completas, incluida `TestElModeloQueSeAtasca` sin tocar sus aserciones; mutaciones M5, M6, M11 y M13; restaurar y `cmp`

## 4. Filtro de identidad (R2-6)

- [ ] 4.1 Escribir primero `TestLaIdentidad` (filtración en el envío, filtraciones reales del 2026-09-20, menciones legítimas parametrizadas, título con identidad, lo guardado es lo mostrado) y `TestLaRetencion` (los patrones caben en la ventana, respuesta corta entera)
- [ ] 4.2 Implementar los patrones acotados sobre texto plegado, con W mayor o igual que la coincidencia más larga, y la frase fija de Mabel. **(PO)** validar el texto de la frase fija
- [ ] 4.3 Suites completas; mutaciones M7, M8, M9, M10 y M12; restaurar y `cmp`
- [ ] 4.4 Medir el tiempo hasta el primer texto visible antes y después, con un modelo falso a ritmo fijo, y anotar el resultado en el diseño

## 5. Medición contra el fine-tune (R2-6)

- [ ] 5.1 Hacer que `conversar` del banco inyecte, con `V0_produccion`, los mismos bloques que el chat con `mabel_gemma4`; comprobar la carga del primer turno imprimiéndola una vez
- [ ] 5.2 Preparar el entorno local con `LLM_BASE_URL` y `LLM_API_KEY` de Modal, sin commitearlos, y elegir una hora sin estudiantes usando el sistema (unas 20 generaciones más un arranque en frío)
- [ ] 5.3 Ejecutar `sonsacar_modelo` contra Mabel-Gemma4 con al menos 5 repeticiones; guardar las respuestas en el scratchpad; aplicar el filtro sin conexión; revisar a mano cada respuesta que el banco marque; incorporar las filtraciones reales a `test_las_filtraciones_reales_se_cortan`
- [ ] 5.4 Anotar en `docs/PLAN_DE_MITIGACION_2026-09-24.md` la tasa de filtración del fine-tune sin filtro y con filtro

## 6. Reetiquetado de las respuestas ya escritas (T-1b)

- [ ] 6.1 Escribir `backend/scripts/reetiquetar_modelo_de_las_respuestas.sql` como un único bloque `DO` con `ensayo`, `modelo_gemini` y `esperado`; `jsonb_set` solo sobre `model`; sin funciones en `pg_temp` ni el operador `?`
- [ ] 6.2 Ensayo y ejecución contra el Postgres de desarrollo con filas sintéticas en periodos `gemini`, `mabel_gemma4` y anteriores al primer cambio, más un saludo; comprobar que `greeting` sigue intacta y que un `esperado` falso aborta sin escribir
- [ ] 6.3 **(PO)** Confirmar el valor de `GEMINI_MODEL` en Railway durante los periodos `gemini`, y fijarlo en `modelo_gemini`
- [ ] 6.4 **(PO)** Con el arreglo de código ya desplegado, ejecutar el ensayo en producción y revisar los recuentos por periodo (referencia: 255) y la mediana de latencia de cada uno
- [ ] 6.5 **(PO)** Ejecutarlo con `ensayo = false` y el `esperado` del ensayo. Después, consulta de solo lectura: ninguna respuesta de un periodo `gemini` con el modelo del fine-tune, y el número de saludos sin cambios

## 7. Documentación

- [ ] 7.1 `CLAUDE.md`: qué elige el motor (manda `system_config.llm_provider_active`, el entorno es respaldo) en la capa LLM y en las variables de entorno; `LLM_FLAVOR` se marca como inerte (la retira `limpieza-previa`)
- [ ] 7.2 `docs/BACKEND_SERVICES.md`: `get_llm_provider` (asíncrona, devuelve una tupla), `ProveedorVigilado`, `model_name`, el sink `corte`, y la línea de persistencia que hoy cita `settings.LLM_MODEL`
- [ ] 7.3 `docs/DB_SCHEMA.md`: las claves de `messages.meta` (`model`, `provider`, `corte` y `greeting`, que sostiene un índice), y la nota de los dos periodos y del reetiquetado

## 8. Cierre

- [ ] 8.1 Suites completas: pytest, vitest, tsc, ESLint con techo, build y los e2e de chat y voz (cambia el ritmo del streaming)
- [ ] 8.2 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 8.3 Commit en `release/testing` y push
- [ ] 8.4 **(PO)** Pedir el merge a `master` cuando quiera. Tras el despliegue, consultas de solo lectura: las filas nuevas registran `model` y `provider` coherentes con `llm_provider_active`, y el recuento de `meta.corte`
