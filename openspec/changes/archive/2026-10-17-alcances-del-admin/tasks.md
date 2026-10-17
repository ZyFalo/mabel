## 1. Reproducir

- [x] 1.1 Prueba que con el código anterior FALLA: alguna consulta del Resumen, de la pestaña Bienestar o de su CSV nombra el check-in (`test_checkin_fuera_del_panel.py::TestNingunaConsultaLeeElCheckin`). Fallaban las seis, en una copia de `HEAD` aparte
- [x] 1.2 Prueba que con el código anterior FALLA: el cambio de correo acepta un dominio de fuera (`test_admin_cambio_de_correo.py::TestSoloElDominioInstitucional`)
- [x] 1.3 Pruebas que con el código anterior FALLAN: conceder el rol clínico no manda correo, y el seed crea un administrador sin fila (`test_avisos_de_cambio_de_rol.py`, `test_seed_admin.py::TestAvisaYDejaFila`). En el panel, `checkin-fuera-del-panel.test.tsx` fallaba entera con `Metrics.tsx` y `Dashboard.tsx` de antes
- [x] 1.4 Línea base, la de A3a: 2502 de pytest con 9 de PostgreSQL, 637 de vitest y 150 e2e

## 2. El check-in sale del panel (D1)

- [x] 2.1 `metrics_wellbeing` devuelve solo `session_rating_summary`; fuera `_avg_per_day`, `_bogota_week_trunc`, `_mood_0_10_to_1_5`, `_safe_std` y `_ci95`, que solo servían al check-in. `_ci95` tenía requisito en `estadistica-de-la-tesis`: se retira con él (delta REMOVED) y su prueba
- [x] 2.2 `dashboard_kpis` sin `mood_distribution_30d`; fuera `_mood_distribution`
- [x] 2.3 `export_csv` sin la pestaña `wellbeing`, y la ruta sin ella en su `Literal` (422)
- [x] 2.4 La tabla de `consent_eligibility.py`, al día
- [x] 2.5 `test_checkin_fuera_del_panel.py` (6): ninguna sentencia nombra el check-in, con y sin grupo; el código del panel no lo nombra fuera de un comentario; lo que queda en Bienestar y en el Resumen; el 422 del CSV sin fila `export_data`. `test_exportaciones_sin_clave.py` sin `wellbeing`
- [x] 2.6 Mutaciones A3b-M1 (vuelve la distribución del ánimo al Resumen), A3b-M2 (vuelve una media del check-in a Bienestar), A3b-M3 (vuelve el CSV de Bienestar) y A3b-M4 (el código del panel vuelve a nombrar la columna)

## 3. Los check-ins de la tesis (D2)

- [x] 3.1 `backend/scripts/checkins_de_la_tesis.py`, de solo lectura: CSV por la salida estándar, solo de quien entra en la investigación, etiquetas sorteadas, en orden, sin fechas y sin texto libre, con el ánimo como carita (1-5). Tras la revisión: la primera respuesta (`meta.checkin_original`) y las marcas `editado` y `tardio`
- [x] 3.2 `tests/test_checkins_de_la_tesis.py` (20) y, con filas de verdad, `tests/postgres/test_checkins_de_la_tesis_en_postgres.py` (1)
- [x] 3.3 Mutaciones A3b-M5 (deja de filtrar), A3b-M6 (vuelve a leer la fecha), A3b-M7 (deja de sortear), A3b-M27 (toma el valor ajustado) y A3b-M28 (deja de marcar los tardíos)

## 4. El correo, solo institucional (D3)

- [x] 4.1 `ChangeUserEmailRequest` con `validar_correo_institucional`; la fila sin `institucional`; fuera `es_dominio_institucional`; los docstrings de `schemas/auth.py` y del servicio, al día
- [x] 4.2 `test_admin_cambio_de_correo.py`: fuera la prueba que admitía un correo externo; `TestSoloElDominioInstitucional` (7: cuatro dominios de fuera, el institucional normalizado, la ruta con 422 sin cambio ni fila, y la fila sin `institucional`)
- [x] 4.3 `ChangeEmailModal`: un dominio de fuera es un error (`aria-invalid`, mensaje en una región `aria-live`) y no deja enviar; `cambio-de-correo-institucional.test.tsx` (5)
- [x] 4.4 Mutaciones A3b-M8 (el esquema vuelve a `validar_correo`) y A3b-M9 (el diálogo vuelve a dejar enviar)

## 5. Cada cambio de rol se avisa (D4 y D6)

- [x] 5.1 `email_templates.py`: `aviso_de_cambio_de_rol` con sus cuatro casos, sin motivo ni autor; `_html` en todo valor que llega de fuera, también en las dos plantillas de antes; `_PIE_EN_TEXTO`
- [x] 5.2 `change_admin_user_role` avisa a la cuenta después del commit (`_avisar`, que usa también el cambio de correo)
- [x] 5.3 `seed_admin.py`: `grant_admin` como `system` al crear y al ascender, en la misma transacción; aviso después del commit; nada si ya era administradora. `grant_admin` en `ALLOWED_ACTIONS` y en la Bitácora (tipo, etiqueta, color y opción del filtro)
- [x] 5.4 `test_avisos_de_cambio_de_rol.py` (7) y `test_seed_admin.py::TestAvisaYDejaFila` (4)
- [x] 5.5 Mutaciones A3b-M10 (el panel deja de avisar), A3b-M11 (el aviso lleva el motivo), A3b-M12 (el seed deja de escribir la fila al crear), A3b-M13 (el seed deja de avisar al ascender), A3b-M14 y A3b-M15 (una plantilla deja de escapar el nombre) y A3b-M16 (`grant_admin` sale del vocabulario)
- [x] 5.6 El SQL del runbook para retirar a un administrador, en un bloque `DO` con su fila; probado contra una base de pruebas

## 6. El alta del revisor (D5)

- [x] 6.1 `CreateClinicalReviewerRequest` y `CreateClinicalReviewerResponse`; `AdminUsersService.create_clinical_reviewer`; `POST /admin/users/clinical-reviewers`; `alta_de_revision_clinica`. La regla del enlace (token, hash y dirección), en un solo sitio para la recuperación y el alta (`auth_service.py`)
- [x] 6.2 `tests/test_alta_de_revision_clinica.py` (18); el alta en `test_bcrypt_fuera_del_bucle.py`
- [x] 6.3 Mutaciones A3b-M17 (el alta no escribe la fila), A3b-M18 (la cuenta nace con una contraseña conocida) y A3b-M19 (el enlace dura una hora)

## 7. El panel

- [x] 7.1 Métricas → Bienestar: solo la Satisfacción, con el aviso fijo, también mientras carga; sin «Exportar CSV» en esa pestaña; el subtítulo de la página, al día
- [x] 7.2 Resumen: sin «Cómo se sienten»; dos gráficas arriba y las señales de riesgo a lo ancho
- [x] 7.3 Usuarios: «Dar de alta a revisión clínica» en la cabecera, con `CreateReviewerModal`; al terminar, el aviso de si salió el correo y la ficha de la cuenta nueva
- [x] 7.4 `ChangeRoleModal`: su aviso remite al alta
- [x] 7.5 Bitácora: `grant_admin`
- [x] 7.6 `types/admin.ts` y los datos de prueba del Resumen, sin `mood_distribution_30d`
- [x] 7.7 `checkin-fuera-del-panel.test.tsx` (5), `alta-de-revision-clinica.test.tsx` (19) y el modal nuevo en `modales-son-dialogos.test.tsx`; en `panel-estados.spec.ts`, cinco estados nuevos con axe. Capturas a ojo, en escritorio y en móvil
- [x] 7.8 Los avisos `warning` y `success` no tenían contraste AA (2,2:1 y 3,3:1): axe lo vio al medir el aviso del alta. Pasan a tokens en `components/ui/estilosDeAviso.ts`, medidos en `tokens-de-color.test.ts`
- [x] 7.9 Mutaciones A3b-M20 (vuelve «Cómo se sienten»), A3b-M21 (Bienestar vuelve a ofrecer CSV), A3b-M22 y A3b-M23 (el aviso de Bienestar desaparece con datos o mientras carga), A3b-M24 (el alta no abre la ficha), A3b-M25 y A3b-M26 (los avisos vuelven a su color sin contraste)

## 8. Documentación

- [x] 8.1 `docs/ADMIN_PANEL.md`: Resumen, Métricas → Bienestar, §4.bis (el alta, los avisos, el enlace y cómo retirar a quien se dio de alta), Usuarios (§8.2.bis) y la bitácora (`grant_admin`, `new_account`, `profile_updated`)
- [x] 8.2 `docs/API_REFERENCE.md` (el recuento de rutas, la ruta nueva, `PATCH /email`, que faltaba, y el restablecimiento que cierra los demás enlaces) y `docs/BACKEND_SERVICES.md`
- [x] 8.3 `docs/DEPLOY_RUNBOOK.md`: §3.6 y §6.4.bis
- [x] 8.4 `docs/DATA_RETENTION_POLICY.md` §6.7, `docs/DB_SCHEMA.md` (`checkin_payload` y `grant_admin`) y `docs/FRONTEND_COMPONENTS.md`
- [x] 8.5 `CLAUDE.md` (Roles, variables y recuentos), `docs/TESTING_STRATEGY.md` y el plan de cierre (§2 filas 35-36, §4 G y §7)

## 9. Revisión de código

Una pasada (`code-review`, alto), con 10 hallazgos:

- [x] 9.1 **Arreglado**: el enlace de 72 horas seguía abriendo después de usarse otro de la cuenta o de retirarle el rol → `PasswordResetRepository.anular_los_abiertos`, desde `reset_password` y al retirar el rol. Mutaciones A3b-M29, A3b-M30 y A3b-M32 (esta, contra PostgreSQL)
- [x] 9.2 **Arreglado**: dos altas del mismo correo a la vez daban un 500 → 409. Mutación A3b-M31
- [x] 9.3 **Arreglado**: el script de la tesis daba el valor ajustado y perdía la marca de tardío → la primera respuesta, con `editado` y `tardio`
- [x] 9.4 **Arreglado**: dos comentarios desfasados (el de las plantillas y el de `update_checkin`), y con ellos las menciones del check-in en `test_ajuste_del_checkin.py`, `BACKEND_SERVICES.md`, `DB_SCHEMA.md` y `API_REFERENCE.md`
- [x] 9.5 **Aceptado y documentado** (`design.md`, Risks): con el alta, un administrador puede darse el rol con un buzón de cualquier dominio (riesgo de 17c); el dominio institucional acota la toma de una cuenta, no la cierra (propuesta para el PO); la Satisfacción con un grupo de una persona (decisión 35); retirarle el rol a una cuenta del alta la deja como estudiante (cómo cerrarla, en `ADMIN_PANEL.md` §4.bis)
- [x] 9.6 **Trasladado**: el diálogo de correo solo conoce un dominio institucional → C2 (`institucion-en-un-sitio`); `actor_role="student"` en el restablecimiento del personal → A4 (`sesion-y-cabeceras`)

## 10. Validación y despliegue

- [x] 10.1 pytest entero: 2563 (11 contra PostgreSQL); vitest: 671; e2e: 155; ruff y eslint (18 avisos, los de `HEAD`); tsc y prettier en lo tocado. 32 mutaciones caen
- [x] 10.2 CI #132 en verde (2 min 13 s); `master` = `c8f7f43` (18:21); producción sirve `c8f7f43`: el bundle trae «Dar de alta a revisión clínica», «El check-in no se muestra en el panel» y el error del correo, y ya no «Cómo se sienten»; el OpenAPI publica `POST /admin/users/clinical-reviewers` y el CSV de métricas sin `wellbeing` (74 rutas). En la base, solo recuentos: ninguna fila `grant_admin` (la cuenta administradora ya existía, así que el seed no tenía nada que escribir), 1 administrador activo, 0 cuentas de revisión clínica, 0 enlaces abiertos y 75 sesiones con check-in
- [x] 10.3 Archivar el cambio y avisar al PO
