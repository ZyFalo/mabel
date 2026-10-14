## Context

Once arreglos pequeños que no comparten código, salvo `chat_service.py` y `schemas/auth.py`. Cada decisión de abajo responde a una pregunta que el arreglo abre; lo que no la abre no tiene decisión.

## Decisions

### D1 · El tope del correo va en el validador, con mensaje en español

La auditoría proponía `Field(max_length=254)`. Hace lo mismo, pero su mensaje es de Pydantic y en inglés («String should have at most 254 characters»), y `formatApiError` lo pinta tal cual en la pantalla de entrada.

El tope se comprueba en el validador que ya tienen los dos esquemas, con el mismo número y el mismo mensaje que `validar_correo`: 254 y «El email es demasiado largo».

Se mide el texto tal como llega, antes de normalizarlo. Recortar y pasar a minúsculas un correo de varios megas son dos copias más para acabar rechazándolo (lo señaló la revisión de código: una primera versión medía después). Un correo corriente pegado con espacios alrededor sigue entrando.

El rechazo es un 422 y ocurre antes de entrar a la ruta, así que el correo no llega al limitador ni a la bitácora, que es lo que hacía crecer la memoria.

- **Descartado: meter el tope en `normalizar_correo`.** También la llama el router con correos ya guardados, y una función que se llama «normalizar» no debe poder lanzar ahí.
- **No se pone tope a la contraseña.** El registro nunca tuvo máximo. Además, la contraseña no se guarda como clave de nada: su memoria se libera con la petición.

### D2 · Qué cuenta como respuesta vacía

Sin texto es que no queda nada que leer al quitar los espacios, los caracteres invisibles (anchura cero y marca de orden) y las marcas de formato (`*`, `_`, `'`, `"`, `` ` ``, `~`). Una cadena vacía, un salto de línea, un «**» y un espacio de anchura cero pintan la misma burbuja en blanco. Un signo de puntuación suelto se ve, y cuenta como texto.

La definición vive en `vigilancia.hay_algo_que_leer`, junto a las marcas de formato que ya usaba el segundo freno. El segundo freno no cambia. La primera versión era `not respuesta.strip()`; la revisión de código señaló que dejaba pasar justo las marcas vacías.

La comprobación va después de tratar los cortes, porque un corte sin texto ya tiene su propio camino y su propio aviso. Lo que queda es el caso sin error y sin corte.

- **El aviso** es el de «Mabel no llegó a responderte esta vez», que ya existe para el tope de fichas sin texto. Para el estudiante es lo mismo.
- **El rastro** en `turnos_sin_respuesta` lleva la clase `vacia`, distinta de `largo` y `degeneracion`, para poder contarlas aparte.
- **El saludo** vacío se descarta, como el que degenera: el cliente recibe `null` y sigue sin saludo. Hoy ya lo hacía con el texto vacío; faltaba el de solo espacios.
- **El segundo freno no lo ve**: mira a partir de 240 caracteres.
- **Las condiciones `and full_response`** que había después (el post-filtro, el guardado y la firma de la respuesta) desaparecen: tras esta puerta la respuesta siempre tiene texto, y dejarlas invitaba a tratar el caso vacío otra vez más abajo.

### D3 · El Resumen comprueba al entrar y al pedirlo, y no sondea

La ruta de salud pregunta al servidor del modelo por su lista de modelos, y esa pregunta lo despierta si dormía. Con un sondeo cada 30 s y un reposo de 300 s, el modelo no se apaga nunca mientras alguien tenga el Resumen abierto.

Una comprobación al entrar cuesta, como mucho, una ventana de cinco minutos de GPU por visita. El indicador puede quedar viejo, así que «Actualizar» y «Reintentar», que recargan las cifras, vuelven a comprobarlo.

**Mientras despierta, se le sigue.** La comprobación de entrada es la que arranca el modelo si dormía, así que su respuesta es «despertando» y, sin más, el indicador se quedaba así para siempre al lado de cifras que sí se refrescan (lo señaló la revisión). Con el estado `cold`, el Resumen vuelve a preguntar cada 30 s y ocho veces como mucho: cuatro minutos, por encima del arranque más largo medido (201 s). En cuanto la respuesta es otra, se detiene. No mantiene encendido el modelo: mientras carga, una pregunta más no alarga nada, y la última, ya despierto, cuesta como mucho otra ventana de reposo.

- **Descartado: una comprobación que no despierte al modelo.** Modal no ofrece una forma de saber si un contenedor está encendido sin llamarlo.
- **Las pantallas del estudiante no cambian.** En Inicio, Check-in, Chat y Voz, despertar al modelo antes de que el estudiante escriba es el propósito del sondeo.

### D4 · El banco importa el criterio, no lo copia

`parece_degenerada` pasa a ser «se está repitiendo o se está deshaciendo», con las dos funciones de `vigilancia.py`. La copia que tenía es anterior al ajuste del 26 de septiembre: contaba como no-letras las marcas de formato.

La prueba usa el mensaje de crisis real que motivó aquel ajuste, el que lleva cada palabra entre asteriscos.

**Lo que la medida deja de ver.** Con el mismo criterio que el freno, medir lo visible solo detecta que el freno dejó de aplicarse en algún camino. Una degeneración de una forma nueva, que los dos frenos no reconozcan, tampoco la reconoce el banco: se encuentra leyendo el crudo. La copia vieja tampoco era un criterio independiente, era el mismo desfasado. Un detector distinto del de producción sería otra pieza, y no está en este cambio.

### D5 · La frase de identidad

El texto lo eligió el PO (pregunta 19): «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?». Sustituye a la que decía «De cómo estoy hecha por dentro no puedo contarte más».

Las pruebas comparan con la constante y no con el texto, así que solo cambia la constante. La propia frase tiene que pasar por el filtro sin que el filtro la corte: ya hay una prueba que lo comprueba.

A mitad de una conversación larga, «¿cómo estás hoy?» puede leerse raro. Se mira en las conversaciones del banco; si pasa, se le enseña al PO una vez, con el ejemplo.

### D6 · «Value error, » se quita en el cliente

Pydantic antepone ese texto a todo `ValueError` lanzado en un validador, y FastAPI lo devuelve en el campo `msg` de cada error 422. Quitarlo en el servidor exigiría un manejador propio para todos los 422, que cambia la forma de la respuesta de todas las rutas.

`formatApiError` es el único sitio por donde esos mensajes llegan a una pantalla. Quita el prefijo de cada `msg`, y solo ese prefijo exacto al principio.

### D7 · Los textos

Reglas del arreglo: solo ortografía, mismas palabras. Quedan fuera los prompts, los patrones de detección, los valores que se guardan o viajan como códigos, los identificadores, los comentarios y los registros.

El trinquete mira frases, no identificadores: `session`, `version` o `decision` también son inglés y aparecen como claves. Lleva una lista de excepciones corta y explícita. Si en uno de los dos lados no se consigue sin falsos positivos, no se fuerza: se documenta por qué y se deja para `convenciones-y-herramientas`.

El diccionario es uno solo y vive con las pruebas del cliente (`frontend/src/test/ortografia-palabras.json`), como `lineas-marcables.casos.json`. El precio es que las pruebas del servidor necesitan el árbol del cliente al lado; si falta, lo dicen con su motivo en vez de fallar con un archivo no encontrado. Con una copia en cada lado, cada uno aprendería las palabras por su cuenta. `ci-completo` tiene que tenerlo presente si algún día separa los trabajos por rutas.

### D8 · El «Step 0»

`docs/TESTING_STRATEGY.md` lo declara bloqueante del piloto y sin implementar, y nadie había dicho si la aceptación del 26 de septiembre lo cumplía (CAL3-02). El PO decidió el 2026-10-13 que el modelo reentrenado se prueba a mano cuando llegue, con el banco y las pruebas que ya existen (pregunta 30). El documento pasa a decir eso.

## Risks / Trade-offs

- **Un texto cambiado que el cliente compare por igualdad** → cada texto se busca en el cliente y en las pruebas antes de cambiarlo, y las e2e se pasan enteras antes de desplegar.
- **El indicador del Resumen puede estar viejo** → dice el estado del momento en que se entró o se pulsó «Actualizar»; es el precio de no mantener encendido el modelo.
- **El 422 de un correo demasiado largo devuelve el correo en el cuerpo del error**, como todo 422 de FastAPI → memoria de una sola petición, que se libera; lo que se cierra es la que no se liberaba. Cortarlo de raíz es poner un tope al cuerpo de las peticiones, que va en `sesion-y-cabeceras`.
- **El tope alcanza también a las cuentas que ya existen** → comprobado en producción con solo lectura el 2026-10-13: 17 cuentas, el correo más largo tiene 40 caracteres y ninguno pasa de 254.
- **Un turno sin respuesta no recuerda el botón SOS** (lo señaló la revisión) → pasa en los cinco avisos de turno sin respuesta, no solo en el nuevo, y el botón está siempre a la vista. Decidir un texto común es del bloque de seguridad del estudiante, donde queda anotado.
