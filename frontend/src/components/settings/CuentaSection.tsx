import { useState } from 'react'
import { Lock, User, Trash2 } from 'lucide-react'
import { useAuthStore } from '../../stores/authStore'
import { useToastStore } from '../../stores/toastStore'
import { cambiarNombre } from '../../api/cuenta'
import { formatApiError } from '../../utils/apiError'
import Input from './primitives/Input'
import PrimaryButton from './primitives/PrimaryButton'
import SectionHeader from './primitives/SectionHeader'
import { TEXTO_DE_SECCION } from './textosDeAjustes'
import SettingsGroup from './primitives/SettingsGroup'
import SettingsRow from './primitives/SettingsRow'
import SecondaryButton from './primitives/SecondaryButton'

interface CuentaSectionProps {
  email: string
  onChangePassword: () => void
  onDeleteAccount: () => void
}

export default function CuentaSection({
  email,
  onChangePassword,
  onDeleteAccount,
}: CuentaSectionProps) {
  const sectionTitle = TEXTO_DE_SECCION.account.titulo
  const usuario = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const addToast = useToastStore((s) => s.addToast)
  const [nombre, setNombre] = useState(usuario?.display_name ?? '')
  const [guardando, setGuardando] = useState(false)

  const nombreGuardado = usuario?.display_name ?? ''
  const nombreLimpio = nombre.trim()
  // Mismas reglas que el registro y que `validar_nombre_visible` en el
  // backend. Si divergen, el campo deja guardar algo que el servidor
  // rechaza y el estudiante ve un error que la pantalla juraba imposible.
  const nombreValido = nombreLimpio.length >= 2 && nombreLimpio.length <= 100
  const hayCambios = nombreLimpio !== nombreGuardado

  async function guardarNombre() {
    if (!nombreValido || !hayCambios || guardando) return
    setGuardando(true)
    try {
      setUser(await cambiarNombre(nombreLimpio))
      addToast({ type: 'success', message: 'Nombre actualizado' })
    } catch (e) {
      addToast({ type: 'error', message: formatApiError(e, 'No pudimos guardar tu nombre') })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc={TEXTO_DE_SECCION.account.descripcion} />

      {/* El nombre es el único dato personal que el estudiante puede
          cambiar. Da soporte al derecho de rectificación (Ley 1581 art. 8.c),
          y por eso el cambio queda en la bitácora con el valor anterior. */}
      <SettingsGroup titulo="Perfil">
        <SettingsRow
          etiqueta="Nombre"
          ayuda="Así te saluda Mabel."
          debajo={
            <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
              <Input
                value={nombre}
                onChange={setNombre}
                placeholder="Tu nombre"
                ariaLabel="Tu nombre"
                prefix={<User size={16} style={{ color: 'var(--ink-500)' }} />}
                error={
                  nombreLimpio.length > 0 && !nombreValido
                    ? 'El nombre debe tener entre 2 y 100 caracteres.'
                    : undefined
                }
              />
              {/* Solo aparece cuando hay algo que guardar. Deshabilitado se
                  pintaba en blanco sobre gris claro, con un contraste de
                  1,19:1: un botón que no se leía. */}
              {hayCambios && (
                <PrimaryButton onClick={guardarNombre} disabled={!nombreValido || guardando}>
                  {guardando ? 'Guardando…' : 'Guardar'}
                </PrimaryButton>
              )}
            </div>
          }
        />
        <SettingsRow
          etiqueta="Correo institucional"
          ayuda={<>{email || '—'} · No se puede cambiar.</>}
        />
      </SettingsGroup>

      <SettingsGroup titulo="Seguridad">
        <SettingsRow
          etiqueta="Contraseña"
          control={
            <SecondaryButton onClick={onChangePassword} icon={<Lock size={14} />}>
              Cambiar contraseña
            </SecondaryButton>
          }
        />
      </SettingsGroup>

      {/* Solo lo irreversible va aquí. */}
      <SettingsGroup titulo="Zona de peligro" tono="peligro">
        <SettingsRow
          etiqueta="Eliminar tu cuenta"
          ayuda="Se borran tu cuenta y tus datos personales. No se puede deshacer."
          control={
            <SecondaryButton tono="peligro" onClick={onDeleteAccount} icon={<Trash2 size={14} />}>
              Eliminar cuenta
            </SecondaryButton>
          }
        />
      </SettingsGroup>
    </section>
  )
}
