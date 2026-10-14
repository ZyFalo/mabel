## 1. Verificar contra el código y reproducir

- [ ] 1.1 Releer la cadena de R3-1 en el código de hoy y anotar aquí cada eslabón con su ruta: `report_service.py`, `_sanitize_payload`, el rótulo de la cola y `ReportAdminItem`
- [ ] 1.2 Montar la reproducción como prueba que hoy FALLA: se crea un reporte, y como administrador se leen la cola, el Resumen, los dos CSV y la bitácora; la prueba busca cualquier valor común entre lo que entrega Reportes y lo que entregan esas cinco salidas
- [ ] 1.3 Comprobar que ninguna pestaña de Métricas entrega la hora exacta de un evento, y anotar lo que se encuentre
- [ ] 1.4 Línea base: pytest, vitest y e2e, con sus números

## 2. Dos vistas del evento (D1, D2, D6, D7)

- [ ] 2.1 La vista del administrador se construye campo por campo; del `payload` salen solo `severity`, `keywords`, `filter`, `trigger` y `lines_shown`
- [ ] 2.2 En los eventos `user_report`, la vista del administrador no lleva el prefijo de la conversación
- [ ] 2.3 El PATCH responde con la vista de quien lo hace
- [ ] 2.4 Pruebas: el administrador no recibe `report_id` ni ninguna clave fuera de la lista, aunque el evento la tenga; el revisor clínico recibe lo de hoy; una clave nueva en `payload` no sale
- [ ] 2.5 Mutaciones: la lista vuelve a ser de prohibidos; el prefijo vuelve; el PATCH devuelve la vista clínica

## 3. La hora (D3)

- [ ] 3.1 `created_on` para los dos roles; `created_at` en `null` para el administrador
- [ ] 3.2 El orden de la cola para el administrador: estado, gravedad, fecha y, dentro del día, `id`. En la consulta
- [ ] 3.3 Pruebas: la hora no sale por ningún campo; dos eventos del mismo día no salen en orden de hora; la paginación no corta por hora. Con PostgreSQL de verdad para el orden
- [ ] 3.4 Mutaciones: vuelve `created_at`; el orden vuelve a ser por hora

## 4. Las notas (D4)

- [ ] 4.1 `notes_history` del administrador: estado, rol y cuándo; `note` en `null`
- [ ] 4.2 La bitácora para el administrador: `notes` de `review_safety_event` pasa a `notes_present`, en el listado y en el CSV
- [ ] 4.3 Pruebas: una nota con un nombre y un correo dentro no llega al administrador por la cola, por el PATCH, por la bitácora ni por su CSV; el revisor la lee entera
- [ ] 4.4 Mutaciones: vuelve el texto en cada una de las cuatro salidas

## 5. El Resumen (D2, D3)

- [ ] 5.1 `_last_safety_events`: fecha sin hora, y sin prefijo en los `user_report`
- [ ] 5.2 Pruebas y mutación

## 6. Los CSV y la cifra agregada (D5)

- [ ] 6.1 El CSV de la cola: sin `user_id_hash`, con `created_on` en vez de `created_at`, y sin seudónimo de conversación en los `user_report`
- [ ] 6.2 El CSV de Métricas → Seguridad: sin `user_id_hash`, y sin seudónimo de conversación en los `user_report`
- [ ] 6.3 Métricas → Seguridad: cuántas personas distintas tuvieron eventos en el rango, con el filtro de quién entra en la investigación
- [ ] 6.4 Pruebas: las cabeceras y cada fila; `test_espacios_de_seudonimos.py` sigue en verde; la cifra agregada con su contraprueba
- [ ] 6.5 Mutaciones: vuelve la columna de persona en cada CSV; la cifra cuenta eventos en vez de personas

## 7. El panel

- [ ] 7.1 La cola pinta la fecha cuando no hay hora, y «—» nunca
- [ ] 7.2 Un evento sin conversación es su propio grupo; ya no existe el grupo «(sin sesión)»
- [ ] 7.3 Las notas sin texto: «Hay una nota de revisión clínica», con su estado y su fecha. Desaparece el rótulo «Código del reporte»
- [ ] 7.4 El Resumen: fecha sin hora en el widget de últimas conversaciones
- [ ] 7.5 Métricas → Seguridad: la cifra nueva
- [ ] 7.6 Pruebas de vitest de las cuatro, y los casos de `panel-estados.spec.ts` y `panel-accesibilidad.spec.ts` que tocan la cola, con axe

## 8. La reproducción, cerrada

- [ ] 8.1 La prueba de 1.2 pasa: ningún valor común entre Reportes y las cinco salidas del administrador
- [ ] 8.2 La misma prueba, como revisor clínico, sigue encontrando la conversación y la hora: lo suyo no cambió

## 9. Documentación

- [ ] 9.1 `docs/ADMIN_PANEL.md`: §4.bis (qué ve cada rol de un evento) y §10.4.bis (la bitácora)
- [ ] 9.2 `docs/API_REFERENCE.md`: las dos formas de `SafetyEventAdminItem`, los CSV, y que TODO reporte crea un evento
- [ ] 9.3 `docs/DATA_RETENTION_POLICY.md` y `CLAUDE.md` (sección Roles): lo que el administrador ya no ve, y lo que queda de correlación
- [ ] 9.4 Guía de una página para la persona de revisión clínica: qué ve ella y qué no ve el administrador, y que el resumen llega una vez al día
- [ ] 9.5 `docs/PLAN_DE_CIERRE_2026-10-13.md`, §7

## 10. Validación y despliegue

- [ ] 10.1 pytest, vitest, tsc, ESLint, ruff y e2e enteros
- [ ] 10.2 Revisión de código antes del commit
- [ ] 10.3 Commit, CI en verde, paso a `master` y comprobación en producción con solo lectura: como administrador, un evento `user_report` de los que ya hay sale sin código ni conversación
