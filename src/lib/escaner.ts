// Lo que el escáner (`AdminScanner.tsx`) entiende de `scan_coupon` (MVP 0, Story 7.1; AR-35 y AD-18).
//
// `scan_coupon` va a responder motivos que hoy no existen (la Story 7.5 lo hace delegar en el Canje
// de la app de administración), así que aquí nada se rompe con lo desconocido: un motivo que no es
// uno de los seis de hoy, o ninguno, se ve como «No se pudo canjear» con el código para el Admin, y
// un éxito al que le falte algo se pinta con lo que trae. Ningún error canjea nada.
//
// Sin React ni imports de ejecución: `scripts/escaner-check.mjs` lo transpila solo, lo importa desde
// una URL `data:` y revisa cada caso en `npm run build`.

export interface MensajeDeRechazo {
  titulo: string
  texto: string
  /** El `reason` que vino, para dictárselo a un Admin. Solo en los motivos que esta pantalla no conoce. */
  codigo: string | null
}

export type ResultadoDeEscaneo =
  | { success: true; apodo: string | null; premio: string | null; puntos: number | null }
  | { success: false; reason: string | null }

/** Va en todo error: un rechazo de `scan_coupon` no cambia el Cupón. */
export const NADA_CANJEADO = 'No se canjeó nada: el cupón sigue igual.'

/** Los seis motivos de hoy, con sus textos de siempre. `error` lo pone el cliente si la llamada falla. */
export const MOTIVOS_DE_HOY: Readonly<Record<string, { titulo: string; texto: string }>> = {
  not_found: { titulo: 'QR no encontrado', texto: 'Este código QR no existe en el sistema.' },
  already_used: { titulo: 'Cupón ya canjeado', texto: 'Este cupón ya fue utilizado anteriormente.' },
  expired: { titulo: 'Cupón expirado', texto: 'La vigencia de este entrenamiento ha terminado.' },
  stock_empty: { titulo: 'Stock agotado', texto: 'No quedan premios disponibles para este entrenamiento.' },
  forbidden: { titulo: 'Sin permiso', texto: 'Tu sesión no tiene acceso de personal.' },
  error: { titulo: 'Error inesperado', texto: 'Intenta escanear de nuevo.' },
}

export const GENERICO = {
  titulo: 'No se pudo canjear',
  texto: 'El sistema respondió algo que esta pantalla todavía no conoce. Intenta de nuevo; si se repite, avisa a un Admin.',
} as const

const CODIGO_MAX = 80

const texto = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const limpio = v.trim()
  return limpio === '' ? null : limpio
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export function mensajeDeRechazo(reason: unknown): MensajeDeRechazo {
  const motivo = texto(reason)
  // Propiedad propia: `constructor` o `toString` no son motivos de hoy aunque el objeto los herede.
  if (motivo !== null && Object.prototype.hasOwnProperty.call(MOTIVOS_DE_HOY, motivo)) {
    return { ...MOTIVOS_DE_HOY[motivo], codigo: null }
  }
  return { ...GENERICO, codigo: motivo === null ? null : motivo.slice(0, CODIGO_MAX) }
}

/** Lee la respuesta de `scan_coupon` sin confiar en su forma. Nunca lanza. */
export function leerRespuestaDeEscaneo(data: unknown): ResultadoDeEscaneo {
  if (!esObjeto(data)) return { success: false, reason: null }
  if (data.success !== true) return { success: false, reason: texto(data.reason) }
  const user = esObjeto(data.user) ? data.user : {}
  const dynamic = esObjeto(data.dynamic) ? data.dynamic : {}
  const puntos = user.total_points
  return {
    success: true,
    apodo: texto(user.username),
    premio: texto(dynamic.prize_label),
    puntos: typeof puntos === 'number' && Number.isFinite(puntos) ? puntos : null,
  }
}
