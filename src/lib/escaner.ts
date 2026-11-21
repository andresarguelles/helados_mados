// Lo que el escáner H-03 (`AdminScanner.tsx`) entiende del Canje (MVP 0, Stories 7.1 y 7.4; FR-18, AR-35,
// AD-12 y AD-18).
//
// Desde la 7.4 el escáner ya no llama a `scan_coupon`: lee el cupón con `ver_cupon`, que no cambia nada,
// y canjea solo al tocar «Canjear», con `canjear_cupon` (fichas en `CONTRATO.md` de
// `helados_mados_backend`). Aquí viven, sin React, los textos de cada motivo, la lectura de las dos
// respuestas (sin confiar en su forma), el armado de bolitas cuando los Sabores son a elegir (las reglas
// de «Armar un Artículo», como `armadoDeVenta.ts` de la app de administración) y la carga del canje.
// Un motivo que esta pantalla no conoce, o ninguno, se ve como «No se pudo canjear» con el código para
// el Admin. Ningún rechazo canjea nada.
//
// Sin React ni imports de ejecución: `scripts/escaner-check.mjs` lo transpila solo, lo importa desde
// una URL `data:` y revisa cada caso en `npm run build`.

export interface MensajeDeRechazo {
  titulo: string
  texto: string
  /** El `reason` que vino, para dictárselo a un Admin. Solo en los motivos que esta pantalla no conoce. */
  codigo: string | null
}

/** Va en todo rechazo: ni la consulta ni un canje rechazado cambian el Cupón. */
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

/** Los rechazos nuevos del Canje (Story 7.3), con los textos de sus tableros (H03Propio, H03Equipo, H03SinEstacion). */
export const MOTIVOS_DEL_CANJE: Readonly<Record<string, { titulo: string; texto: string }>> = {
  cupon_propio: {
    titulo: 'Es tu propio cupón',
    texto: 'Nadie canjea un cupón de su propia cuenta. Pídele a otra persona del equipo que lo escanee.',
  },
  cupon_de_equipo: {
    titulo: 'Cupón de alguien del equipo',
    texto: 'Los cupones de las cuentas del equipo solo los canjea un Admin.',
  },
  sin_estacion: {
    titulo: '¿En qué Estación estás?',
    texto:
      'Hoy no tienes asistencia y tienes más de una Estación, así que no se sabe dónde registrar el Premio. ' +
      'Pon tu PIN en la tableta de tu Estación y vuelve a escanear.',
  },
}

export const GENERICO = {
  titulo: 'No se pudo canjear',
  texto: 'El sistema respondió algo que esta pantalla todavía no conoce. Intenta de nuevo; si se repite, avisa a un Admin.',
} as const

/** Cuando la llamada a `canjear_cupon` falla sin respuesta: el canje pudo quedar, así que se reintenta con el mismo id. */
export const SIN_CONFIRMAR = 'No se pudo confirmar el canje. Toca «Canjear» otra vez: no se canjea dos veces.'

const CODIGO_MAX = 80

const texto = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const limpio = v.trim()
  return limpio === '' ? null : limpio
}

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const propio = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

const entero = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 1000 ? v : null

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function mensajeDeRechazo(reason: unknown): MensajeDeRechazo {
  const motivo = texto(reason)
  // Propiedad propia: `constructor` o `toString` no son motivos aunque el objeto los herede.
  if (motivo !== null && propio(MOTIVOS_DE_HOY, motivo)) return { ...MOTIVOS_DE_HOY[motivo], codigo: null }
  if (motivo !== null && propio(MOTIVOS_DEL_CANJE, motivo)) return { ...MOTIVOS_DEL_CANJE[motivo], codigo: null }
  return { ...GENERICO, codigo: motivo === null ? null : motivo.slice(0, CODIGO_MAX) }
}

// ─── Lo que responde `ver_cupon` ────────────────────────────────────────────────────────────

export interface SaborDeCupon { slug: string; nombre: string }
export interface SaborDelPremio { slug: string; nombre: string; bolitas: number }
export interface PresentacionDelPremio { clave: string; nombre: string; bolitas: number; maxSabores: number }

export interface PremioDelCupon {
  tipo: 'helado' | 'otro'
  /** Solo en helado: quien atiende elige el Sabor de cada bolita. */
  aElegir: boolean
  /** Nula en un Premio de otro tipo. */
  presentacion: PresentacionDelPremio | null
  /** Fijo: el Sabor con todas las bolitas. A elegir y otro: vacío. */
  sabores: SaborDelPremio[]
  /** Solo en otro: el nombre del Premio. */
  nombre: string | null
}

export interface CuponParaCanjear {
  apodo: string | null
  dinamica: string | null
  premio: PremioDelCupon
  saboresActivos: SaborDeCupon[]
  estacion: string | null
  puntos: number
}

export type Consulta = { ok: true; cupon: CuponParaCanjear } | { ok: false; reason: string | null }

const sabor = (v: unknown): SaborDeCupon | null => {
  if (!esObjeto(v)) return null
  const slug = texto(v.slug)
  const nombre = texto(v.nombre)
  return slug !== null && nombre !== null ? { slug, nombre } : null
}

const saborConBolitas = (v: unknown): SaborDelPremio | null => {
  const s = sabor(v)
  const bolitas = esObjeto(v) ? entero(v.bolitas) : null
  return s !== null && bolitas !== null ? { ...s, bolitas } : null
}

const lista = <T>(v: unknown, leer: (x: unknown) => T | null): T[] =>
  Array.isArray(v) ? v.map(leer).filter((x): x is T => x !== null) : []

/** «Estación 1» tal cual; un nombre suelto o el código, con «Estación» adelante. */
export function nombreDeEstacion(v: unknown): string | null {
  if (!esObjeto(v)) return null
  const n = texto(v.nombre) ?? texto(v.codigo)
  if (n === null) return null
  return /^estaci[oó]n(\s|$)/i.test(n) ? n : `Estación ${n}`
}

/** Lee la respuesta de `ver_cupon`. Un éxito sin un Premio que se pueda canjear cuenta como rechazo sin código. Nunca lanza. */
export function leerConsulta(data: unknown): Consulta {
  if (!esObjeto(data)) return { ok: false, reason: null }
  if (data.success !== true) return { ok: false, reason: texto(data.reason) }
  const p = esObjeto(data.premio) ? data.premio : null
  if (p === null || (p.tipo !== 'helado' && p.tipo !== 'otro')) return { ok: false, reason: null }
  const dinamica = esObjeto(data.dinamica) ? data.dinamica : {}
  const cliente = esObjeto(data.cliente) ? data.cliente : {}
  let premio: PremioDelCupon
  if (p.tipo === 'otro') {
    premio = { tipo: 'otro', aElegir: false, presentacion: null, sabores: [], nombre: texto(p.nombre) ?? texto(dinamica.premio_texto) }
  } else {
    const pr = esObjeto(p.presentacion) ? p.presentacion : null
    const bolitas = pr === null ? null : entero(pr.bolitas)
    if (pr === null || bolitas === null) return { ok: false, reason: null }
    const presentacion: PresentacionDelPremio = {
      clave: texto(pr.clave) ?? '',
      nombre: texto(pr.nombre) ?? texto(pr.clave) ?? 'Helado',
      bolitas,
      maxSabores: Math.min(entero(pr.max_sabores) ?? bolitas, bolitas),
    }
    const aElegir = p.a_elegir === true
    premio = { tipo: 'helado', aElegir, presentacion, sabores: aElegir ? [] : lista(p.sabores, saborConBolitas), nombre: null }
  }
  const puntos = numero(data.puntos)
  return {
    ok: true,
    cupon: {
      apodo: texto(cliente.apodo),
      dinamica: texto(dinamica.descripcion),
      premio,
      saboresActivos: lista(data.sabores_activos, sabor),
      estacion: nombreDeEstacion(data.estacion),
      puntos: puntos ?? 10,
    },
  }
}

// ─── Lo que responde `canjear_cupon` ────────────────────────────────────────────────────────

export interface CanjeHecho {
  apodo: string | null
  tipo: 'helado' | 'otro' | null
  presentacion: string | null
  nombre: string | null
  sabores: SaborDelPremio[]
  bolitas: number | null
  puntosSumados: number | null
  puntosTotal: number | null
  estacion: string | null
  persona: string | null
  hora: string | null
}

export type Canje = { ok: true; canje: CanjeHecho } | { ok: false; reason: string | null }

/** Lee la respuesta de `canjear_cupon`. Un éxito ya canjeó: se pinta con lo que traiga. Nunca lanza. */
export function leerCanje(data: unknown): Canje {
  if (!esObjeto(data)) return { ok: false, reason: null }
  if (data.success !== true) return { ok: false, reason: texto(data.reason) }
  const cliente = esObjeto(data.cliente) ? data.cliente : {}
  const premio = esObjeto(data.premio) ? data.premio : {}
  const presentacion = esObjeto(premio.presentacion) ? premio.presentacion : {}
  const puntos = esObjeto(data.puntos) ? data.puntos : {}
  const persona = esObjeto(data.persona) ? data.persona : {}
  const bolitas = data.bolitas
  return {
    ok: true,
    canje: {
      apodo: texto(cliente.apodo),
      tipo: premio.tipo === 'helado' || premio.tipo === 'otro' ? premio.tipo : null,
      presentacion: texto(presentacion.nombre),
      nombre: texto(premio.nombre),
      sabores: lista(premio.sabores, saborConBolitas),
      bolitas: typeof bolitas === 'number' && Number.isInteger(bolitas) && bolitas >= 0 ? bolitas : null,
      puntosSumados: numero(puntos.sumados),
      puntosTotal: numero(puntos.total),
      estacion: nombreDeEstacion(data.estacion),
      persona: texto(persona.nombre),
      hora: texto(data.hora),
    },
  }
}

// ─── El armado de bolitas, cuando los Sabores son a elegir ──────────────────────────────────

export interface ModoDeArmado {
  /** Medio litro: de 1 a `maxSabores` Sabores con las bolitas repartidas parejo. Si no, una bolita a la vez. */
  medio: boolean
  bolitas: number
  maxSabores: number
}

export interface Armado {
  /** El slug de cada bolita, o nulo si falta. */
  bolitas: (string | null)[]
  /** Cuántas veces se tocó un Sabor sin elegir bolita (el toque k llena de la k a la última). */
  toques: number
  /** La bolita elegida para cambiar solo esa. */
  bolita: number | null
  /** Se tocó un Sabor más del tope del Medio litro. */
  aviso: boolean
}

export function modoDe(p: PresentacionDelPremio): ModoDeArmado {
  return { medio: p.clave === 'medio-litro', bolitas: p.bolitas, maxSabores: p.maxSabores }
}

export function armadoInicial(modo: ModoDeArmado): Armado {
  return { bolitas: Array.from({ length: modo.bolitas }, () => null), toques: 0, bolita: null, aviso: false }
}

/** `total` bolitas entre `n` Sabores, parejo; las que sobran, para los primeros. */
export function repartir(total: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0))
}

/** Los Sabores distintos del armado, en el orden en que aparecen. */
export function saboresDe(a: Armado): string[] {
  const sabores: string[] = []
  for (const s of a.bolitas) if (s !== null && !sabores.includes(s)) sabores.push(s)
  return sabores
}

export function cuantasDe(a: Armado, slug: string): number {
  return a.bolitas.filter(s => s === slug).length
}

export function tocarSabor(a: Armado, modo: ModoDeArmado, slug: string): Armado {
  if (modo.medio) {
    const sabores = saboresDe(a)
    const existe = sabores.includes(slug)
    if (!existe && sabores.length >= modo.maxSabores) return { ...a, bolita: null, aviso: true }
    const nuevos = existe ? sabores.filter(s => s !== slug) : [...sabores, slug]
    const reparto = repartir(modo.bolitas, nuevos.length)
    const bolitas = nuevos.length
      ? nuevos.flatMap((s, i) => Array.from({ length: reparto[i] }, () => s))
      : Array.from({ length: modo.bolitas }, () => null)
    return { bolitas, toques: nuevos.length, bolita: null, aviso: false }
  }
  const toques = Math.min(a.toques + 1, a.bolitas.length)
  const bolitas = a.bolitas.map((s, i) => ((a.bolita === null ? i >= toques - 1 : i === a.bolita) ? slug : s))
  return { bolitas, toques: a.bolita === null ? toques : a.toques, bolita: null, aviso: false }
}

/** Elige una bolita para cambiar solo esa; tocarla otra vez la suelta. En el Medio litro no hay bolitas sueltas. */
export function tocarBolita(a: Armado, modo: ModoDeArmado, i: number): Armado {
  if (modo.medio || i < 0 || i >= a.bolitas.length) return { ...a, bolita: null, aviso: false }
  return { ...a, aviso: false, bolita: a.bolita === i ? null : i }
}

/** Medio litro: le pasa una bolita al Sabor tocado desde el otro con más (empate: el primero); nadie baja de 1. */
export function pasarBolita(a: Armado, modo: ModoDeArmado, slug: string): Armado {
  if (!modo.medio) return a
  const sabores = saboresDe(a)
  if (!sabores.includes(slug)) return a
  let donador: string | null = null
  for (const s of sabores) {
    if (s !== slug && (donador === null || cuantasDe(a, s) > cuantasDe(a, donador))) donador = s
  }
  if (donador === null || cuantasDe(a, donador) <= 1) return { ...a, aviso: false }
  const cuentas = sabores.map(s => cuantasDe(a, s) + (s === slug ? 1 : s === donador ? -1 : 0))
  return { ...a, bolitas: sabores.flatMap((s, i) => Array.from({ length: cuentas[i] }, () => s)), bolita: null, aviso: false }
}

/** Cuántos Sabores faltan: en el Medio litro, uno mientras no haya ninguno; si no, las bolitas vacías. */
export function faltan(a: Armado, modo: ModoDeArmado): number {
  if (modo.medio) return saboresDe(a).length === 0 ? 1 : 0
  return a.bolitas.filter(s => s === null).length
}

export function textoDeCanjear(faltantes: number): string {
  if (faltantes <= 0) return 'Canjear'
  return faltantes === 1 ? 'Falta 1 sabor' : `Falta ${faltantes} sabores`
}

// ─── La carga de `canjear_cupon` ────────────────────────────────────────────────────────────

export interface CargaDeCanje { p_id: string; p_cupon_id: string; p_sabores: string[] }

/**
 * Lo que se manda al canjear. A elegir: el slug de cada bolita, solo con todas llenas (si no, nulo: no se
 * llama). Fijo u otro: sin Sabores, que los pone el servidor. `id` es el del cliente (AD-12): el mismo en
 * cada reintento de este cupón.
 */
export function cargaDeCanje(id: string, cuponId: string, premio: PremioDelCupon, armado: Armado | null): CargaDeCanje | null {
  if (premio.tipo === 'helado' && premio.aElegir) {
    if (premio.presentacion === null || armado === null) return null
    if (armado.bolitas.length !== premio.presentacion.bolitas) return null
    const sabores: string[] = []
    for (const s of armado.bolitas) {
      if (s === null) return null
      sabores.push(s)
    }
    return { p_id: id, p_cupon_id: cuponId, p_sabores: sabores }
  }
  return { p_id: id, p_cupon_id: cuponId, p_sabores: [] }
}

/** Un uuid v4 del cliente: `randomUUID` donde existe (contexto seguro) y si no, con `getRandomValues`. */
export function nuevoId(): string {
  const c = globalThis.crypto
  if (typeof c.randomUUID === 'function') return c.randomUUID()
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// ─── Textos de la pantalla ──────────────────────────────────────────────────────────────────

/** «Limón», «Limón y Fresa», «Limón, Fresa y Oreo». */
export function unirConY(partes: string[]): string {
  if (partes.length <= 1) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}

/** El Premio entregado: «Doble · Limón y Picafresa», «Medio litro · Limón (4) y Fresa (3)» o el nombre del de otro tipo. */
export function textoDelPremio(c: CanjeHecho): string {
  if (c.tipo === 'otro') return c.nombre ?? 'Premio'
  const varios = c.sabores.length > 1
  const sabores = unirConY(c.sabores.map(s => (varios && s.bolitas > 1 ? `${s.nombre} (${s.bolitas})` : s.nombre)))
  const presentacion = c.presentacion ?? 'Helado'
  return sabores === '' ? presentacion : `${presentacion} · ${sabores}`
}

const lugar = (estacion: string | null) => (estacion === null ? 'en tu Estación' : `en la ${estacion}`)
const bolitasDe = (n: number) => (n === 1 ? '1 bolita' : `${n} bolitas`)

/** Antes de canjear un Premio fijo o de otro tipo: dónde queda y qué descuenta. */
export function textoDeQueda(c: CuponParaCanjear): string {
  if (c.premio.tipo === 'otro') return `No es helado: no descuenta bolitas. Queda ${lugar(c.estacion)} a tu nombre.`
  const n = c.premio.presentacion?.bolitas ?? 0
  return `Queda ${lugar(c.estacion)} a tu nombre y descuenta ${bolitasDe(n)} de los botes abiertos.`
}

/** La hora del Canje en la hora del teléfono, «3:15 p.m.»; nula si no se lee. */
export function horaDe(hora: string | null): string | null {
  if (hora === null) return null
  const d = new Date(hora)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
}

/** Ya canjeado: «Quedó en la Estación 1 a nombre de Marvin, a las 3:15 p.m. Las 2 bolitas salieron de…». */
export function textoDeEntrega(c: CanjeHecho): string {
  const quien = c.persona === null ? '' : ` a nombre de ${c.persona}`
  const hora = horaDe(c.hora)
  let frase = `Quedó ${lugar(c.estacion)}${quien}${hora === null ? '' : `, a las ${hora}`}.`
  if (c.tipo === 'helado' && c.bolitas !== null && c.bolitas > 0 && c.sabores.length > 0) {
    const de = unirConY(c.sabores.map(s => s.nombre))
    frase += c.bolitas === 1
      ? ` La bolita salió del bote abierto de ${de}.`
      : ` Las ${c.bolitas} bolitas salieron de los botes abiertos de ${de}.`
  }
  return frase
}
