## Why

La tercera ronda de la auditoría (`docs/AUDITORIA_CODIGO_2026-09-27.md`, §3) dejó siete arreglos pequeños «con riesgo real para el estudio» y tres opcionales. Ninguno se tocó: la fecha del estudio pasó, y desde entonces el único cambio fue «Cambiar contraseña» en el panel. Siguen en el código de hoy (`fb6071d`), comprobados uno por uno el 2026-10-13:

- **Alguien sin cuenta puede hacer crecer la memoria del servidor.** El correo del inicio de sesión y de la recuperación no tiene tope, y el limitador de intentos usa ese correo como clave. La auditoría midió de 184 a 362 MB con ocho intentos de 20 MB, sin recuperarse hasta reiniciar (PER3-01).
- **Si el modelo termina sin escribir nada, el estudiante ve una burbuja vacía de Mabel.** El turno se cierra con `done` y no queda rastro. Los otros dos caminos sin texto, el fallo del proveedor y el corte, sí lo tratan (ARQ3-03).
- **Ninguna prueba fija el umbral del primer freno de bucles.** Con 2 o con 4 repeticiones pasan las mismas pruebas, y con 2 una respuesta de crisis que insiste en una línea se corta a la mitad (CAL3-01).
- **El banco de prompts mide la degeneración con una copia vieja del segundo freno**, anterior a que dejara de contar las marcas de formato. Daría por degenerado un mensaje de crisis con asteriscos (MUE3-01).
- **El Resumen del panel mantiene encendido el modelo.** Sondea su salud cada 30 s con la pestaña visible, y cada sondeo llega hasta Modal: unos 5,7 US$ por jornada (PER3-03).
- **Cuatro guardas no tienen prueba**: que una versión nueva del consentimiento obligue a volver a aceptar, y tres de la firma de turnos (SEG3-04).
- **Un documento invita a reabrir una vía cerrada**: `docs/ADMIN_PANEL.md` describe un `session_id` en la bitácora que el código no escribe (SEG3-03).

Y se suman tres cosas del mismo tamaño:

- **La frase del filtro de identidad**, que esperaba la validación del PO desde el 26 de septiembre (④ 4.2). El 2026-10-13 eligió una más corta.
- **Los textos sin tildes.** 59 sitios del servidor con 31 textos distintos, más los del cliente, llegan a la pantalla sin tildes («Sesion no encontrada», «Guardar lineas»), y 14 mensajes de validación de la configuración están en inglés. Estaban en el borrador `convenciones-y-herramientas` (C-2 y CON3-01) y se adelantan porque son defectos que se ven.
- **El prefijo «Value error, »** de Pydantic, que hoy llega tal cual a la pantalla del estudiante.

Es el cambio A1 del plan de cierre (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §4) y va el primero: no depende de ningún otro.

Decisiones del PO que aplica: preguntas 19 y 30 de `docs/PLAN_DE_CIERRE_2026-10-13.md`.

## What Changes

- **Acceso**: el correo del inicio de sesión y de la recuperación de contraseña se rechaza por encima de 254 caracteres, antes de llegar al limitador y a la bitácora.
- **Chat**: una respuesta vacía, o hecha solo de espacios, se trata como un turno sin respuesta: el estudiante recibe el aviso, conserva su mensaje y queda rastro en `sessions.meta.turnos_sin_respuesta`. Un saludo así se descarta.
- **Primer freno**: dos pruebas fijan que corta a la tercera repetición y no a la segunda. El código no cambia.
- **Banco de prompts**: usa el criterio de degeneración de producción en vez de su copia.
- **Resumen del panel**: comprueba la salud del modelo al entrar y al pulsar «Actualizar», y deja de sondearla.
- **Pruebas que faltaban**: `new_version_required`, la etiqueta con la que se deriva la clave de la firma de turnos, la comparación en tiempo constante y los roles que se pueden firmar.
- **Frase de identidad**: «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?».
- **Errores de validación**: el cliente quita el prefijo «Value error, » antes de mostrar el mensaje.
- **Textos**: tildes, eñes y signos de apertura en los textos que lee una persona, en servidor y cliente; los mensajes de validación de la configuración, en español; y un trinquete por lado.
- **Documentación**: se corrige lo que la auditoría encontró falso (§10 de su informe) y se escribe la decisión sobre el «Step 0».

## Capabilities

### New Capabilities

- `textos-para-el-usuario`: la ortografía de los textos que llegan a una pantalla, y la prueba que la sostiene.

### Modified Capabilities

- `auth-backend`: el tope del correo en el inicio de sesión y en la recuperación.
- `comportamiento-del-modelo`: la respuesta vacía, y el criterio con el que el banco mide la degeneración.
- `proveedor-llm`: el umbral del primer freno queda fijado por pruebas, y el texto de la frase de identidad.
- `admin-ui`: el Resumen no sondea la salud del modelo.
- `consent-backend`: una versión nueva del consentimiento obliga a volver a aceptar, con su prueba.
- `historial-opcional`: las tres guardas de la firma de turnos, con su prueba.
- `cliente-del-chat`: los errores de validación llegan sin el prefijo del validador.

## Impact

- **Backend**: `app/schemas/auth.py`, `app/services/chat_service.py`, `app/services/llm/vigilancia.py` (solo la frase), `scripts/banco_de_prompts.py`, y los archivos con textos (routers, `schemas/`, `services/admin/config_service.py`).
- **Frontend**: `pages/admin/Dashboard.tsx`, `utils/apiError.ts`, y los archivos con textos.
- **Pruebas**: nuevas en pytest y vitest; las e2e que comparan textos se ajustan.
- **Documentación**: `docs/ADMIN_PANEL.md`, `docs/API_REFERENCE.md`, `docs/TESTING_STRATEGY.md`, `docs/BACKEND_SERVICES.md`, `CLAUDE.md`, `.env.example` y un comentario de `useListadoAdmin.ts`.
- **Base de datos**: nada. **Variables de entorno**: ninguna nueva.
- **Despliegue**: uno solo, sin pasos manuales.

## Qué NO se hace

- **No se tocan `_REPETICIONES_PARA_CORTAR` ni el segundo freno.** Solo se añaden las pruebas que fijan el primero (`docs/AUDITORIA_CODIGO_2026-09-27.md`, §6).
- **No se tocan los prompts del modelo ni los patrones de detección**, que buscan a propósito formas sin tilde. Tampoco los valores que se guardan o viajan como códigos (`corte = "degeneracion"`, los centinelas).
- **No se cambian palabras de los textos**, solo su ortografía. La única excepción son los mensajes de la configuración que estaban en inglés.
- **No se pone tope a la contraseña**: el registro nunca tuvo máximo, y un tope en el inicio de sesión dejaría fuera a quien tenga una más larga.
- **No se toca el sondeo de las pantallas del estudiante** (Inicio, Check-in, Chat y Voz): ahí despertar al modelo es el propósito.
- **No se alinea el código de la bitácora con el documento**: se corrige el documento.
- **No se formatean archivos enteros.**
