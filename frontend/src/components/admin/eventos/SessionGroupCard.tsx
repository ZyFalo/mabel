import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import Chip from '../Chip'
import { DistintivoDeSeveridad } from '../Severidad'
import { fechaConLoQueHaya } from '../../../utils/formatoDeFechas'
import { nombreDelEstado, tonoDelEstado } from '../../../constants/estadosDeEventos'
import { SafetyEventAdminItem } from './tipos'
import { cuandoOcurrio, entradasDelResumen } from './ayudas'
import EventTypeChip from './EventTypeChip'
import StudentIdentityBlock from './StudentIdentityBlock'
import ActionsForm from './ActionsForm'
import { SessionGroup, tituloDeLaConversacion } from './agrupar'
import ResumenDelEvento from './ResumenDelEvento'

// -----------------------------------------------------------------------
// SessionGroupCard — collapsible card per chat, showing the timeline of
// safety events for that session. This is the triage-friendly view: a
// reviewer reads the escalation as a story (risk → redirect_shown) rather
// than as disjoint rows.
// -----------------------------------------------------------------------

export default function SessionGroupCard({
  group,
  onEventUpdated,
  onOpenStudentFile,
}: {
  group: SessionGroup
  onEventUpdated: (updated: SafetyEventAdminItem | null) => void
  onOpenStudentFile: (userId: string) => void
}) {
  // Collapsed by default — the session row already surfaces severity max,
  // event count and unreviewed count, which is enough for triage scanning.
  // The reviewer expands only the sessions they want to act on.
  const [expanded, setExpanded] = useState(false)

  const statusLabel = nombreDelEstado(group.overallStatus)
  const isCritical = group.maxSeverity >= 5

  // Nombre en la cabecera: poder barrer la lista y ver a quién le está
  // pasando algo —sin desplegar nada— es media herramienta de triaje.
  // Sin identidad (administrador técnico, o identidades contradictorias
  // en el mismo grupo) el título se queda en el identificador de sesión,
  // que es como estaba.
  const studentTitle =
    group.student?.status === 'available'
      ? group.student.display_name?.trim() || 'Estudiante sin nombre registrado'
      : group.student?.status === 'deleted'
        ? 'Cuenta eliminada'
        : null

  return (
    <div
      style={{
        background: '#fff',
        border: `1px solid ${isCritical ? 'var(--danger-200)' : 'var(--ink-200)'}`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        style={{
          width: '100%',
          padding: '14px 16px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
          fontFamily: 'var(--font-sans)',
          display: 'block',
        }}
      >
        {/* Tres líneas legibles (cambio `repaso-del-panel`): a quién, de qué
            conversación y cuándo, y cuánto queda. Hasta el 2026-10-17 todo
            iba en una columna estrecha entre la gravedad y el estado, y en el
            móvil la fecha se partía en tres líneas. El estado baja debajo de
            los textos en una pantalla estrecha (`panel.css`). */}
        <span className="grupo-de-conversacion__cabecera">
          <ChevronRight
            size={16}
            aria-hidden="true"
            style={{
              color: 'var(--ink-500)',
              transition: 'transform var(--dur-fast) var(--ease-out)',
              transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
            }}
          />

          {/* Hueco de ancho fijo: en producción la mayoría de los eventos
              (`redirect_shown`, `user_report`) no escriben severidad, así que
              aquí casi siempre hay un guion. Reservar el ancho mantiene los
              títulos alineados en vez de dejarlos bailando tarjeta a tarjeta. */}
          <span style={{ width: 40, display: 'inline-flex', justifyContent: 'center' }}>
            <DistintivoDeSeveridad severidad={group.maxSeverity > 0 ? group.maxSeverity : null} />
          </span>

          <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span
              style={{
                fontSize: 'var(--text-base)',
                fontWeight: 700,
                overflowWrap: 'anywhere',
                color: group.student?.status === 'deleted' ? 'var(--ink-500)' : 'var(--ink-900)',
                fontStyle: group.student?.status === 'deleted' ? 'italic' : 'normal',
              }}
            >
              {studentTitle ?? tituloDeLaConversacion(group)}
            </span>
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-500)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {studentTitle ? (
                <>{tituloDeLaConversacion(group)} · último evento </>
              ) : (
                'Último evento '
              )}
              <span style={{ whiteSpace: 'nowrap' }}>{fechaConLoQueHaya(group.latestAt)}</span>
            </span>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-600)' }}>
              {group.eventCount} {group.eventCount === 1 ? 'evento' : 'eventos'}
              {group.unreviewedCount > 0 && (
                <>
                  {' · '}
                  <span style={{ color: 'var(--mabel-700)', fontWeight: 700 }}>
                    {group.unreviewedCount} sin revisar
                  </span>
                </>
              )}
            </span>
          </span>

          <span className="grupo-de-conversacion__estado">
            <Chip tono={tonoDelEstado(group.overallStatus)}>{statusLabel}</Chip>
          </span>
        </span>
      </button>

      {expanded && (
        <div className="grupo-de-conversacion__cuerpo">
          {/* La identidad se pinta una vez por sesión, no una por evento:
              todos los eventos del grupo son de la misma persona y repetir
              el bloque en cada fila de la línea de tiempo solo estorbaría. */}
          {group.student && (
            <div style={{ marginBottom: 14 }}>
              <StudentIdentityBlock student={group.student} onOpenStudentFile={onOpenStudentFile} />
            </div>
          )}

          <p
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.16em',
              color: 'var(--ink-500)',
              marginBottom: 10,
            }}
          >
            Línea de tiempo de seguridad
          </p>
          <ol
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {group.events.map((ev) => {
              const resumen = entradasDelResumen(ev.payload)
              return (
                <li
                  key={ev.id}
                  className="linea-de-tiempo__evento"
                  style={{
                    padding: '10px 12px',
                    background: '#fff',
                    border: '1px solid var(--ink-200)',
                    borderRadius: 10,
                  }}
                >
                  <div
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: 'var(--ink-500)',
                      fontVariantNumeric: 'tabular-nums',
                      paddingTop: 2,
                    }}
                  >
                    {cuandoOcurrio(ev)}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                    <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
                      <EventTypeChip eventType={ev.event_type} />
                      <DistintivoDeSeveridad severidad={ev.severity} />
                      {/* La píldora pequeña y cuadrada de las listas densas: no
                          compite con el tipo de evento y la severidad. */}
                      <Chip tono={tonoDelEstado(String(ev.status))} tamano="compacto">
                        {nombreDelEstado(ev.status)}
                      </Chip>
                    </div>
                    {resumen.length > 0 && <ResumenDelEvento entradas={resumen} />}
                    {ev.status === 'active' && (
                      <ActionsForm current={ev.status} eventId={ev.id} onSuccess={onEventUpdated} />
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </div>
  )
}
