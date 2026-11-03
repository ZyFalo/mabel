"""Admin Users service — Capability 2 (admin-users).

Implements list/detail/disable user operations for the admin panel.

Privacy/audit rules:
- Emails are masked to `f"{first_char}***@{domain}"` (D-04)
- `messages.content` is NEVER serialized in admin responses (D-03)
- `view_user` and `disable_user` actions write an `audit_logs` row inside
  the same transaction as the action (D-12).
- Fase 3 (2026-09-14): `get_user_detail` añade el correo SIN enmascarar
  cuando quien consulta es `clinical_reviewer`. Es la única excepción a
  D-04 y existe por una razón concreta: ese rol atiende a estudiantes en
  riesgo y con `a***@dominio` no puede escribirle a nadie. El
  administrador técnico sigue viendo solo la máscara.
- 2026-09-21 (R-2): `total_safety_events` pasa por la MISMA puerta que el
  correo. Estaba fuera: el recuento de eventos de riesgo se devolvía a
  todo el mundo junto al nombre completo, que es el vínculo que el rol
  clínico existe para no regalar (D-29). Ahora es `None` para `admin`.
"""

from __future__ import annotations

# Lo que se importaba de aquí antes de partir el servicio, con el alias redundante (`X as X`).
from app.core.enmascarado import mask_email as mask_email  # vive en core desde 2026-09-22
from app.services.admin.usuarios.acciones import _STAFF_ROLES as _STAFF_ROLES
from app.services.admin.usuarios.acciones import AccionesSobreLaCuenta
from app.services.admin.usuarios.ficha import FichaDeUsuario
from app.services.admin.usuarios.ficha import _voz_del_estudiante as _voz_del_estudiante
from app.services.admin.usuarios.listado import ListadoDeUsuarios
from app.services.admin.usuarios.roles import HORAS_DEL_ENLACE_DE_ALTA as HORAS_DEL_ENLACE_DE_ALTA
from app.services.admin.usuarios.roles import RolesDeUsuario


class AdminUsersService(ListadoDeUsuarios, FichaDeUsuario, AccionesSobreLaCuenta, RolesDeUsuario):
    """Service for admin operations on the `users` table.

    Notes on consent_status computation:
      For each user we derive one of {ok, no_consent, revoked, new_version_required}
      using the same semantics as `ConsentService.get_consent_status`.
      The list endpoint asks for the latest consent of every user in ONE query
      (`DISTINCT ON (user_id)`, ordered by `LATEST_CONSENT_ORDER`) and for
      their conversation totals in another, so it makes the same number of
      queries whatever the page size (E-4, cambio `rendimiento`; it was 3 + 2N).
      The status itself is still derived here, in Python, with the same
      `_derive_consent_status` as the user card.

    El listado, la ficha, las acciones sobre la cuenta y los roles viven cada uno en su
    módulo de `services/admin/usuarios/` desde el 2026-11-03 (cambio `archivos-grandes`),
    con el código tal cual; esta clase los reúne sobre `BaseDeUsuarios` y conserva la
    interfaz de siempre.
    """
