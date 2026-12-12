// Las Dinámicas de tickets (MVP 0, Story 5.4; decisiones 176 y 177): las tres RPC de la 8.9 (migración
// 0181 del backend, `CONTRATO.md`, «Dinámicas de tickets»). Son del Superadmin, salvo la lista de ids,
// que también lee el Admin. Mandan `x-mados-version` como las del Premio. Los lectores no lanzan: lo
// que no se entiende es un rechazo con su `reason`.
import { supabase } from './supabaseClient'
import { VERSION_CONTROL } from './premios'
import type { EstadoDePalabra } from './palabrasDeTicket'

export type RechazoTickets = { success: false; reason: string; ref?: string }

export interface PalabraDeTicket {
  palabra: string
  estado: EstadoDePalabra
  impresa_en: string | null
  canjeada_en: string | null
}

/** Una Dinámica de tickets; los conteos solo llegan al Superadmin. */
export interface DinamicaDeTickets {
  dynamic_id: string
  cupones: number | null
  impresas: number | null
  canjeadas: number | null
}

export type CreadaDeTickets = { success: true; dynamic_id: string; palabras: string[] } | RechazoTickets
export type LecturaDePalabras = { success: true; palabras: PalabraDeTicket[] } | RechazoTickets
export type LecturaDeDinamicas = { success: true; dinamicas: DinamicaDeTickets[] } | RechazoTickets

export interface NuevaDinamicaDeTickets {
  inicio: string
  fin: string
  premioTexto: string
  stock: number
  cupones: number
  /** Las pegadas de producción; nulo para que el servidor las genere. */
  palabras: string[] | null
}

function rechazo(data: unknown): RechazoTickets {
  const r = (data ?? {}) as { reason?: unknown; ref?: unknown }
  return {
    success: false,
    reason: typeof r.reason === 'string' && r.reason !== '' ? r.reason : 'error',
    ...(typeof r.ref === 'string' ? { ref: r.ref } : {}),
  }
}

const numeroONulo = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const textoONulo = (v: unknown) => (typeof v === 'string' ? v : null)
const ESTADOS: EstadoDePalabra[] = ['libre', 'impresa', 'canjeada']

/** Crea la Dinámica, su marca de tickets y sus palabras en una sola transacción; un rechazo no crea nada. */
export async function crearDinamicaDeTickets(n: NuevaDinamicaDeTickets): Promise<CreadaDeTickets> {
  const { data, error } = await supabase
    .rpc('crear_dinamica_de_tickets', {
      p_inicio: n.inicio,
      p_fin: n.fin,
      p_premio_texto: n.premioTexto,
      p_stock: n.stock,
      p_cupones: n.cupones,
      ...(n.palabras ? { p_palabras: n.palabras } : {}),
    })
    .setHeader('x-mados-version', VERSION_CONTROL)
  if (error) return { success: false, reason: 'error' }
  const r = data as { success?: unknown; dynamic_id?: unknown; palabras?: unknown } | null
  if (r?.success !== true || typeof r.dynamic_id !== 'string' || !Array.isArray(r.palabras)) return rechazo(r)
  return { success: true, dynamic_id: r.dynamic_id, palabras: r.palabras.filter((p): p is string => typeof p === 'string') }
}

/** Las palabras de una Dinámica de tickets con su estado; nunca quién ni qué Venta. */
export async function verPalabrasDeTicket(dynamicId: string): Promise<LecturaDePalabras> {
  const { data, error } = await supabase
    .rpc('ver_palabras_de_ticket', { p_dynamic_id: dynamicId })
    .setHeader('x-mados-version', VERSION_CONTROL)
  if (error) return { success: false, reason: 'error' }
  const r = data as { success?: unknown; palabras?: unknown } | null
  if (r?.success !== true || !Array.isArray(r.palabras)) return rechazo(r)
  const palabras = (r.palabras as Record<string, unknown>[])
    .filter(p => p && typeof p.palabra === 'string')
    .map(p => ({
      palabra: p.palabra as string,
      estado: ESTADOS.includes(p.estado as EstadoDePalabra) ? (p.estado as EstadoDePalabra) : 'libre',
      impresa_en: textoONulo(p.impresa_en),
      canjeada_en: textoONulo(p.canjeada_en),
    }))
  return { success: true, palabras }
}

/**
 * Qué Dinámicas son de tickets (Admin y Superadmin). Una base sin la 0181 no tiene la función: cuenta
 * como lista vacía, así el panel sigue como antes.
 */
export async function verDinamicasDeTickets(): Promise<LecturaDeDinamicas> {
  const { data, error } = await supabase.rpc('ver_dinamicas_de_tickets').setHeader('x-mados-version', VERSION_CONTROL)
  if (error) return error.code === 'PGRST202' ? { success: true, dinamicas: [] } : { success: false, reason: 'error' }
  const r = data as { success?: unknown; dinamicas?: unknown } | null
  if (r?.success !== true || !Array.isArray(r.dinamicas)) return rechazo(r)
  const dinamicas = (r.dinamicas as Record<string, unknown>[])
    .filter(d => d && typeof d.dynamic_id === 'string')
    .map(d => ({
      dynamic_id: d.dynamic_id as string,
      cupones: numeroONulo(d.cupones),
      impresas: numeroONulo(d.impresas),
      canjeadas: numeroONulo(d.canjeadas),
    }))
  return { success: true, dinamicas }
}
