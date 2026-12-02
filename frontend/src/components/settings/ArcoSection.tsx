import { Trash2 } from 'lucide-react'
import SectionHeader from './primitives/SectionHeader'
import { TEXTO_DE_SECCION } from './textosDeAjustes'
import SettingsGroup from './primitives/SettingsGroup'
import SettingsRow from './primitives/SettingsRow'
import SecondaryButton from './primitives/SecondaryButton'

interface ArcoSectionProps {
  onOpenExport: () => void
  onRevokeConsent: () => void
  onDeleteHistory: () => void
  onIrACuenta: () => void
}

export default function ArcoSection({
  onOpenExport,
  onRevokeConsent,
  onDeleteHistory,
  onIrACuenta,
}: ArcoSectionProps) {
  const sectionTitle = TEXTO_DE_SECCION.arco.titulo
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc={TEXTO_DE_SECCION.arco.descripcion} />

      <SettingsGroup titulo="Consultar">
        <SettingsRow
          etiqueta="Tus datos"
          ayuda="Tu perfil, tu consentimiento, tus preferencias y cuántas conversaciones, mensajes y reportes tienes. Puedes descargarlos en JSON o CSV."
          control={<SecondaryButton onClick={onOpenExport}>Ver mis datos</SecondaryButton>}
        />
      </SettingsGroup>

      {/* Revocar es reversible: no va en zona de peligro ni en amarillo.
          Hasta el 2026-09-15 era una tarjeta amarilla —el único amarillo de la
          aplicación— que además decía que revocar borraba los datos. */}
      <SettingsGroup titulo="Consentimiento">
        <SettingsRow
          etiqueta="Consentimiento informado"
          ayuda="Puedes revocarlo cuando quieras. Mientras esté revocado no podrás usar Mabel, pero tus datos no se borran y puedes volver a aceptarlo."
          control={<SecondaryButton onClick={onRevokeConsent}>Cambiar o revocar</SecondaryButton>}
        />
      </SettingsGroup>

      {/* Derecho de supresión (Ley 1581 art. 8 lit. e): la ruta existía sin
          botón. La fila es como las demás de la sección; el peso lo lleva el
          diálogo, que dice qué se borra y qué se conserva antes de pedir nada. */}
      <SettingsGroup titulo="Borrar">
        <SettingsRow
          etiqueta="Borrar todas mis conversaciones"
          control={
            <SecondaryButton onClick={onDeleteHistory} icon={<Trash2 size={14} />}>
              Borrar conversaciones
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      {/* Los dos botones dicen lo mismo a la vista, porque la fila ya dice para
          qué; al lector de pantalla, que los lista por su nombre, cada uno le
          dice el suyo (DEF-20, 2026-10-17). */}
      <SettingsGroup titulo="Otros derechos">
        <SettingsRow
          etiqueta="Corregir tu nombre"
          control={
            <SecondaryButton onClick={onIrACuenta} ariaLabel="Ir a Cuenta para corregir tu nombre">
              Ir a Cuenta
            </SecondaryButton>
          }
        />
        <SettingsRow
          etiqueta="Eliminar tu cuenta y tus datos"
          control={
            <SecondaryButton onClick={onIrACuenta} ariaLabel="Ir a Cuenta para eliminar tu cuenta">
              Ir a Cuenta
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      <p className="ajustes-pie">
        Derechos de acceso, rectificación, cancelación y oposición · Ley 1581 de 2012
      </p>
    </section>
  )
}
