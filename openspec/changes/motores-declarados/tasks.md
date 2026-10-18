## 1. Reproducir

- [ ] 1.1 Pruebas que con el código de hoy FALLAN: la ficha de Mabel v1 no lleva sus ajustes si el modelo se llama de otro modo (`test_comportamiento_del_modelo.py`: el adaptador, la ventana y el título)
- [ ] 1.2 Prueba que hoy FALLA: con Gemini activo en la base y `openai_compat` en el entorno, el panel enseña la dirección y el tiempo de Modal (ARQ3-02, `test_gemini_de_respaldo.py::TestARQ3_02`)
- [ ] 1.3 Prueba que hoy FALLA: una respuesta que Gemini bloquea, con el error del SDK real, llega como límite del proveedor (ARQ3-01, `test_gemini_de_respaldo.py::TestARQ3_01`)
- [ ] 1.4 Pruebas que hoy FALLAN: el guardián encuentra los nombres de motor escritos fuera del registro, en el servidor y en el cliente (`test_motores_declarados.py::TestElGuardian`)
- [ ] 1.5 Línea base: pytest 2701 (28 saltadas, 15 xfail), vitest 719, eslint 18 avisos

## 2. El registro (D1, D2)

- [ ] 2.1 `services/llm/motores.py`: `FichaDeMotor`, `DelEntorno`, `Adaptador`, las dos fichas, `MOTORES`, `MOTOR_POR_DEFECTO`, `ficha`, `ficha_de`, la ficha de un motor sin declarar, los nombres vetados y `comprobar_el_registro`, que corre al importar
- [ ] 2.2 `LLM_PROVIDER` vacía por defecto; `test_configuracion.py` cuenta `DelEntorno("X")` como lectura de `X`
- [ ] 2.3 `test_motores_declarados.py`: las fichas de hoy (Mabel v1 con sus ajustes medidos, Gemini de respaldo), lo guardado sigue valiendo, la comprobación
- [ ] 2.4 Mutaciones C1-M5, C1-M14, C1-M16 y C1-M17

## 3. La fábrica y los adaptadores (D3, D4)

- [ ] 3.1 `ventana.py` (lo que queda de `fine_tune.py`), sin `es_el_fine_tune` ni `PREFIJO_DEL_MODELO`
- [ ] 3.2 `OpenAICompatAdapter(ficha)` y `GeminiAdapter(ficha)`; la fábrica con `construir_adaptador`
- [ ] 3.3 Pruebas de la fábrica y de los adaptadores; `test_comportamiento_del_modelo.py` al día (el plazo de la ficha, el tope de la interfaz contra el plazo más largo declarado)
- [ ] 3.4 Mutaciones C1-M1, C1-M2, C1-M13 y C1-M18

## 4. El chat (D5) y ARQ3-01 (D6)

- [ ] 4.1 `ChatService` con su ficha: prompt, `prompt_fijo`, ventana y título; sale `build_system_prompt`
- [ ] 4.2 ARQ3-01: el límite del proveedor por la frase
- [ ] 4.3 Mutaciones C1-M3, C1-M4 y C1-M7

## 5. El panel y la salud, en el servidor (D6, D7)

- [ ] 5.1 `get_llm_info` con la ficha del activo y `engines`; el validador contra los ids declarados; `POST /admin/config/llm/test` (y la ruta vieja, fuera del esquema)
- [ ] 5.2 La ruta de salud: el sondeo y la clave de la ficha, y `provider_label` solo para el administrador
- [ ] 5.3 Pruebas: `test_gemini_de_respaldo.py`, `test_motores_declarados.py::TestElPanel` y `::TestElSondeo`, `test_llm_provider_hidden.py`
- [ ] 5.4 Mutaciones C1-M6, C1-M8, C1-M9 y C1-M15

## 6. El filtro de identidad (D8)

- [ ] 6.1 Las tres listas de `vigilancia.py` suman los nombres de las fichas
- [ ] 6.2 Pruebas: los patrones de hoy no cambian; una ficha nueva, en otro proceso, hace cortar sus nombres
- [ ] 6.3 Mutación C1-M10

## 7. El guardián (D9)

- [ ] 7.1 `TestElGuardian`, en verde
- [ ] 7.2 Mutaciones C1-M11 y C1-M12

## 8. El panel, en el cliente (D7)

- [ ] 8.1 `components/admin/SeccionDelModelo.tsx`; `Config.tsx` la monta en su tarjeta; `haceCuanto` en `utils/formatoDeFechas.ts`
- [ ] 8.2 El chip y el sondeo con `provider_label`
- [ ] 8.3 vitest: `seccion-del-modelo.test.tsx` y `chip-con-el-nombre-de-la-ficha.test.tsx`
- [ ] 8.4 e2e: `motores-declarados.spec.ts` (la sección con axe, elegir y devolver el motor) y las del chat contra el modelo falso
- [ ] 8.5 Mutaciones C1-M19 a C1-M22

## 9. El banco (D10)

- [ ] 9.1 `--motor <id>`: el camino del chat con cualquier ficha; `test_banco_modo_produccion.py` al día

## 10. Documentación

- [ ] 10.1 `docs/TECH_STACK.md`, `docs/BACKEND_SERVICES.md`, `docs/API_REFERENCE.md`, `docs/ADMIN_PANEL.md` (Configuración), `docs/MODEL_TRAINING.md`, `docs/LOCAL_DEV_SETUP.md`, `docs/DEPLOY_RUNBOOK.md`, `.env.example` y `CLAUDE.md` (capa del modelo, «How the fine-tune is called», variables)
- [ ] 10.2 La guía `docs/COMO_CONECTAR_OTRO_MODELO.md`, en `docs/README.md`

## 11. Validación

- [ ] 11.1 pytest, ruff, vitest, tsc, eslint (sin subir de 18 avisos) y build
- [ ] 11.2 Todas las mutaciones de la tabla caen
- [ ] 11.3 `openspec validate motores-declarados --strict`
