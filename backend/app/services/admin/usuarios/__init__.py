"""El servicio de usuarios del panel, por partes (cambio `archivos-grandes`, 2026-11-03).

`services/admin/users_service.py` tenía 1 107 líneas en una sola clase. Se partió
moviendo el código tal cual:

- `base.py`: `BaseDeUsuarios`, la sesión y las ayudas que comparten el listado y la
  ficha (la versión vigente del consentimiento, el último de cada cuenta, el estado
  que se deriva de él y las conversaciones de cada cuenta);
- `listado.py`: el listado con sus filtros;
- `ficha.py`: la ficha de una cuenta, con la puerta de la identidad (D-29);
- `acciones.py`: lo que se hace con una cuenta (el correo, deshabilitar, rehabilitar,
  eliminar, las acciones masivas y la cohorte), con la guarda del personal;
- `roles.py`: dar y quitar la revisión clínica, y el alta de una cuenta con ese rol.

`AdminUsersService` reúne las cuatro partes y conserva su interfaz.
"""
