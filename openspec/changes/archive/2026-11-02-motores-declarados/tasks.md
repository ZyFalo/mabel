> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

## 1. Reproducir

- [x] 1.1 Pruebas que con el código de hoy FALLAN: la ficha de Mabel v1 no lleva sus ajustes si el modelo se llama de otro modo (`test_comportamiento_del_modelo.py`: el adaptador, la ventana y el título). 2026-10-17: las cuatro caían con su mensaje («los ajustes dependen del nombre del modelo y no de la ficha», «el recorte depende del nombre…»)
- [x] 1.2 Prueba que hoy FALLA: con Gemini activo en la base y `openai_compat` en el entorno, el panel enseña la dirección y el tiempo de Modal (ARQ3-02, `test_gemini_de_respaldo.py::TestARQ3_02`). 2026-10-17: caía con «el panel enseña la dirección de Modal»
- [x] 1.3 Prueba que hoy FALLA: una respuesta que Gemini bloquea, con el error del SDK real, llega como límite del proveedor (ARQ3-01, `test_gemini_de_respaldo.py::TestARQ3_01`). 2026-10-17: llegaba «Mabel necesita una pausa breve (límite del proveedor alcanzado)»; también caía la clave del adaptador (`TestLaClave`)
- [x] 1.4 Pruebas que hoy FALLAN: el guardián encuentra los nombres de motor escritos fuera del registro, en el servidor y en el cliente (`test_motores_declarados.py::TestElGuardian`). 2026-10-17: con el código de `d7f35b4`, 30 cadenas en 7 archivos del servidor y 22 líneas en 3 del cliente
- [x] 1.5 Línea base: pytest 2701 (28 saltadas, 15 xfail), vitest 719, eslint 18 avisos

## 2. El registro (D1, D2)

- [x] 2.1 `services/llm/motores.py`: `FichaDeMotor`, `DelEntorno`, `Adaptador`, las dos fichas, `MOTORES`, `MOTOR_POR_DEFECTO`, `ficha`, `ficha_de`, `MOTOR_SIN_DECLARAR`, los nombres vetados y `comprobar_el_registro`, que corre al importar (2026-10-17)
- [x] 2.2 `LLM_PROVIDER` vacía por defecto; `test_configuracion.py` cuenta `DelEntorno("X")` como lectura de `X` (2026-10-17)
- [x] 2.3 `test_motores_declarados.py`: las fichas de hoy (Mabel v1 con sus ajustes medidos, Gemini de respaldo), lo guardado sigue valiendo, la comprobación (2026-10-17)
- [x] 2.4 Mutaciones C1-M5 (y C1-M5b, contra `test_los_topes_son_los_que_decidio_el_po`), C1-M14, C1-M16 y C1-M17: caen las cinco

## 3. La fábrica y los adaptadores (D3, D4)

- [x] 3.1 `ventana.py` (lo que queda de `fine_tune.py`: se fue más de la mitad del archivo, así que `git log --follow` necesita `-M30%` para seguirlo), sin `es_el_fine_tune` ni `PREFIJO_DEL_MODELO` (2026-10-17)
- [x] 3.2 `OpenAICompatAdapter(ficha)` y `GeminiAdapter(ficha)`; la fábrica con `construir_adaptador` y `ficha_activa` (2026-10-17)
- [x] 3.3 Pruebas de la fábrica y de los adaptadores; `test_comportamiento_del_modelo.py` al día: las dos pruebas del modelo de Gemini pasan a ser de una ficha sin ajustes, el plazo sale de la ficha y el tope de la interfaz se compara con el plazo más largo declarado (2026-10-17)
- [x] 3.4 Mutaciones C1-M1, C1-M2, C1-M13 y C1-M18: caen las cuatro
- [x] 3.5 El delta de `espera-del-modelo`: el tope de la interfaz contra el plazo más largo declarado; la mutación C1-M23 (el plazo de Mabel v1 a 235 s) cae (2026-10-17)

## 4. El chat (D5) y ARQ3-01 (D6)

- [x] 4.1 `ChatService` con su ficha: prompt, `prompt_fijo`, ventana y título; sale `build_system_prompt` (2026-10-17)
- [x] 4.2 ARQ3-01: el límite del proveedor por la frase (`_LIMITE_DEL_PROVEEDOR`) (2026-10-17)
- [x] 4.3 Mutaciones C1-M3, C1-M4 y C1-M7: caen las tres

## 5. El panel y la salud, en el servidor (D6, D7)

- [x] 5.1 `get_llm_info` con la ficha del activo y `engines`; el validador contra los ids declarados; `POST /admin/config/llm/test` (y la ruta vieja, fuera del esquema); `gemini_ping` pasa a `ping_active_llm` (2026-10-17)
- [x] 5.2 La ruta de salud: el sondeo y la clave de la ficha, y `provider_label` solo para el administrador (2026-10-17)
- [x] 5.3 Pruebas: `test_gemini_de_respaldo.py`, `test_motores_declarados.py::TestElPanel` y `::TestElSondeo`, `test_llm_provider_hidden.py` (2026-10-17)
- [x] 5.4 Mutaciones C1-M6, C1-M8, C1-M9 y C1-M15: caen las cuatro

## 6. El filtro de identidad (D8)

- [x] 6.1 Las tres listas de `vigilancia.py` suman los nombres de las fichas (2026-10-17)
- [x] 6.2 Pruebas: los patrones de hoy no cambian; cada nombre de cada ficha se corta; una ficha nueva, en otro proceso, hace cortar sus nombres (2026-10-17)
- [x] 6.3 Mutación C1-M10: cae

## 7. El guardián (D9)

- [x] 7.1 `TestElGuardian`, en verde, con su prueba de que las dos búsquedas ven lo que deben (2026-10-17)
- [x] 7.2 Mutaciones C1-M11 y C1-M12: caen las dos

## 8. El panel, en el cliente (D7)

- [x] 8.1 `components/admin/SeccionDelModelo.tsx`; `Config.tsx` la monta en su tarjeta; `haceCuanto` en `utils/formatoDeFechas.ts` (2026-10-17)
- [x] 8.2 El chip y el sondeo con `provider_label` (2026-10-17)
- [x] 8.3 vitest: `seccion-del-modelo.test.tsx` (7, axe incluido) y `chip-con-el-nombre-de-la-ficha.test.tsx` (3) (2026-10-17)
- [x] 8.4 e2e: `motores-declarados.spec.ts` (la sección con axe, elegir y devolver el motor, el móvil) y las del panel y del chat contra el modelo falso. 2026-10-17, con el cerrojo: `motores-declarados` 2 de 2, `saludo-sin-historial` 6 de 6 (el chat contra el modelo falso, que ahora recibe los ajustes de la ficha aunque se llame `mabel-falso`), `panel-accesibilidad` 24 de 24 y el estado de Configuración de `panel-estados` 1 de 1. El motor activo de la base local quedó en `mabel_gemma4`, como estaba
- [x] 8.5 Mutaciones C1-M19 a C1-M22: caen las cuatro

## 9. El banco (D10)

- [x] 9.1 `--motor <id>`: el camino del chat con cualquier ficha, con su recorte; `test_banco_modo_produccion.py` al día (la paridad, por cada ficha; el motor que nadie declaró) (2026-10-17)

## 10. Documentación

- [x] 10.1 `docs/TECH_STACK.md`, `docs/BACKEND_SERVICES.md` (§2.5, §3.1, §4.2, §4.2.bis nuevo, §4.3, §4.3.bis, §4.4, §4.5, §4.6 y §7), `docs/API_REFERENCE.md`, `docs/ADMIN_PANEL.md` (§9.4 nuevo), `docs/MODEL_TRAINING.md`, `docs/LOCAL_DEV_SETUP.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/FRONTEND_COMPONENTS.md`, `docs/INTERFACES_MVP.md`, `.env.example` y `CLAUDE.md` (capa del modelo, «How the fine-tune is called», variables, identidad) (2026-10-17)
- [x] 10.2 La guía `docs/COMO_CONECTAR_OTRO_MODELO.md`, en `docs/README.md` (2026-10-17)

## 11. Validación

- [x] 11.1 pytest, ruff, vitest, tsc, eslint (sin subir de 18 avisos) y build. 2026-10-17: pytest 2778 pasan, 28 saltadas, 15 xfail (línea base 2701); ruff limpio; vitest 729 en 69 archivos (línea base 719 en 67); eslint 18 avisos; tsc y build, bien
- [x] 11.2 Todas las mutaciones de la tabla caen: 24 de 24 (C1-M1 a C1-M23, más C1-M5b), cada archivo restaurado idéntico (2026-10-17)
- [x] 11.3 `openspec validate motores-declarados --strict`: válido (2026-10-17)

## 12. Revisión de la integración: los valores por defecto (2026-10-18)

- [x] 12.1 Pruebas en rojo: `test_motores_declarados.py::TestLosValoresPorDefecto`, once; las nueve primeras caían con el código integrado (por defecto, la ficha de Mabel apuntaba a Gemini; con solo la clave de Gemini respondía la ficha de Mabel; la fábrica llamaba sin dirección; el panel la aceptaba; la salud la sondeaba; el arranque no decía nada), y la de la plantilla caía con su `LLM_PROVIDER=openai_compat`
- [x] 12.2 `LLM_BASE_URL` vacía y `LLM_MODEL` el alias del fine-tune por defecto; `lo_que_falta`, `fichas_sin_configurar`, `MotorSinConfigurar` y `AdaptadorSinConfigurar`; la resolución, la salud, el validador, `missing` en el panel, el aviso del chat y el del arranque; el modo genérico del banco
- [x] 12.3 `.env.example` (`LLM_PROVIDER=gemini`) y `docs/LOCAL_DEV_SETUP.md`: cómo levantarlo con solo una clave de Gemini; `CLAUDE.md`, `docs/BACKEND_SERVICES.md`, `docs/API_REFERENCE.md`, `docs/ADMIN_PANEL.md`, `docs/DEPLOY_RUNBOOK.md` y la guía
- [x] 12.4 Mutaciones C1-M24 a C1-M31: caen las ocho, cada archivo restaurado idéntico. pytest 3696 pasan, 63 saltadas, 27 xfail; ruff limpio
- [ ] 12.5 (Opcional) La tarjeta del panel dice «sin configurar» antes de pulsar
