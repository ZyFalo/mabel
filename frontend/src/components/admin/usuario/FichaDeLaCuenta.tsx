import { formatConsentScope, formatConsentStatus, hasNoConsent } from '../consentLabels'
import { fechaYHora, soloFecha } from '../../../utils/formatoDeFechas'
import { conDecimales } from '../../../utils/formatoDeNumeros'
import CohortField from './CohortField'
import { siNo } from './siNo'
import Section from './Section'
import Row from './Row'
import type { FichaDeUsuario } from '../../../api/tipos'

// Viven en `utils/formatoDeFechas` desde el 2026-10-17 (⑬): eran copias.
const formatDateTime = fechaYHora

const formatDate = soloFecha

/**
 * El cuerpo de la ficha de una cuenta: lo que hay que saber antes de tocarla
 * (si está deshabilitada), el consentimiento, la actividad, el grupo, las
 * preferencias y los datos de la cuenta. Lo pinta `UserDetailDrawer` cuando ya
 * tiene la ficha; la carga, el error y las acciones del pie son de él.
 */
export default function FichaDeLaCuenta({
  detail,
  isDisabled,
  isStaffAccount,
  handleChanged,
}: {
  detail: FichaDeUsuario
  isDisabled: boolean
  isStaffAccount: boolean
  handleChanged: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      {/* Una cuenta deshabilitada lo dice arriba, con su fecha y su
                  motivo: es lo primero que hay que saber antes de tocarla. */}
      {isDisabled && (
        <div
          role="note"
          aria-label="Cuenta deshabilitada"
          style={{
            padding: '10px 12px',
            borderRadius: 10,
            background: 'var(--danger-50)',
            border: '1px solid var(--danger-200)',
            color: 'var(--danger-700)',
            fontSize: 'var(--text-sm)',
            lineHeight: 1.45,
          }}
        >
          <p style={{ margin: 0, fontWeight: 700 }}>
            Deshabilitada el {formatDateTime(detail.disabled_at)}
          </p>
          {detail.disabled_reason && (
            <p style={{ margin: '4px 0 0', color: 'var(--ink-700)' }}>
              Motivo: {detail.disabled_reason}
            </p>
          )}
        </div>
      )}

      <Section title="Consentimiento">
        {/*
                  Trampa del truthy: `consent_status` es obligatorio en el
                  backend y la ausencia de consentimiento viaja como la cadena
                  'no_consent', que en JS es truthy. Con la condición anterior
                  (`data.consent_status ? … : …`) un usuario que nunca
                  consintió entraba por la rama con datos y, al no tener
                  `consent_revoked_at`, acababa mostrando «Vigente» — el peor
                  error posible en el único dato del panel con consecuencia
                  legal (Ley 1581/2012). Hay que comparar el valor, nunca la
                  existencia del campo.
                */}
        {hasNoConsent(detail.consent_status) ? (
          // La etiqueta sale del mismo mapa que el resto del panel en
          // vez de estar escrita a mano aquí: es el único dato con
          // consecuencia legal y no puede llamarse de dos formas
          // distintas en dos pantallas contiguas.
          <Row label="Estado" value={formatConsentStatus(detail.consent_status)} />
        ) : (
          <>
            <Row label="Estado" value={formatConsentStatus(detail.consent_status)} />
            <Row label="Versión" value={detail.consent_version ?? '—'} />
            <Row label="Alcance" value={formatConsentScope(detail.consent_scope)} />
            <Row label="Aceptado" value={formatDateTime(detail.consent_accepted_at)} />
            {detail.consent_revoked_at && (
              <Row label="Revocado" value={formatDateTime(detail.consent_revoked_at)} />
            )}
          </>
        )}
      </Section>

      <Section title="Actividad">
        <Row label="Conversaciones" value={detail.total_sessions} />
        <Row label="Última conversación" value={formatDateTime(detail.last_session_at)} />
        {/*
                  Un cero que no es un cero medido. `total_messages` cuenta
                  filas de `messages`, y con «Guarda historial» desactivado el
                  backend no guarda ninguna (`chat_service`): la cuenta daba
                  0 y el promedio se pintaba como «0.0» para alguien que había
                  conversado durante semanas. Se lee igual que un dato real, y
                  no lo es. Cuando el historial está apagado se dice por qué
                  no hay número; el guion queda para el caso honesto de no
                  haber conversado nunca.
                */}
        <Row
          label="Mensajes por conversación"
          value={
            detail.save_history === false ? (
              <span style={{ color: 'var(--ink-500)', fontWeight: 400 }}>
                No se puede calcular: esta persona pidió no guardar su historial
              </span>
            ) : detail.total_sessions > 0 ? (
              conDecimales(detail.total_messages / detail.total_sessions, 1)
            ) : (
              '—'
            )
          }
        />
        <Row label="Respuestas que reportó" value={detail.total_reports_filed} />
        {/*
                  La fila existe solo si el número llegó. Al administrador
                  técnico el backend le manda `null` a propósito: el nombre
                  completo está arriba, y leer «Juan Pérez — Eventos de
                  seguridad: 3» es justo el vínculo que el rol de revisión
                  clínica existe para no regalar (D-29). Pintarla como «0» o
                  como «—» sería peor que no pintarla: las dos se leen como
                  una medición, y una diría además que no hay ningún evento.
                */}
        {typeof detail.total_safety_events === 'number' && (
          <Row label="Eventos de seguridad" value={detail.total_safety_events} />
        )}
      </Section>

      <Section title="Grupo">
        <CohortField
          key={detail.id}
          userId={detail.id}
          currentCohort={detail.cohort}
          isStaffAccount={isStaffAccount}
          onSaved={handleChanged}
        />
      </Section>

      {/*
                Solo banderas, nunca contenido (D-03). `checkin_enabled` no
                se muestra: el endpoint de detalle no lo devuelve, así que
                las dos vistas anteriores lo inventaban —y con signo
                contrario cada una.

                La voz (DEF-03, 2026-10-17): se lee como la lee el chat, y
                sin preferencias guardadas dice «Sin datos». Decía «No» a
                quien sí escuchaba a Mabel, porque se deducía de una voz
                elegida, y «Voz elegida» salía de un selector que ya no
                existe (decisión 24).
              */}
      <Section title="Preferencias">
        <Row
          label="Guarda su historial"
          value={siNo(detail.save_history, 'Sí', 'No, lo pidió apagado')}
        />
        {/* «Voz TTS configurada» dejaba tres letras de siglas en la
                    ficha de una persona. Es la lectura en voz alta de las
                    respuestas de Mabel, y así se llama. */}
        <Row label="Escucha a Mabel en voz alta" value={siNo(detail.tts_enabled)} />
        <Row label="Le habla a Mabel por voz" value={siNo(detail.asr_enabled)} />
      </Section>

      {/* Los datos de la cuenta, al final: se consultan, no se leen. */}
      <Section title="Datos de la cuenta">
        <Row label="ID" value={detail.id.slice(0, 8) + '…'} mono />
        <Row label="Registrado" value={formatDate(detail.created_at)} />
      </Section>
    </div>
  )
}
