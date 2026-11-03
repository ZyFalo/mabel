import Chip, { type ColorDeChip } from '../Chip'
import { formatConsentStatus } from '../consentLabels'

/**
 * El color del consentimiento: vigente en verde, revocado en rojo, sin
 * consentimiento en gris y una versión nueva por aceptar en ámbar. Es una
 * categoría y no un estado del panel, así que va por `color` (ver `Chip`).
 * Hasta el 2026-10-17 tenía su propia base de píldora, como el rol (⑬).
 */
const COLOR_DEL_CONSENTIMIENTO: Record<string, ColorDeChip> = {
  ok: 'verde',
  no_consent: 'gris',
  revoked: 'rojo',
  new_version_required: 'ambar',
}

export default function ConsentChip({ status }: { status: string }) {
  return (
    <Chip color={COLOR_DEL_CONSENTIMIENTO[status] ?? 'gris'}>{formatConsentStatus(status)}</Chip>
  )
}
