import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../lib/store'
import { alcanza } from '../../lib/roles'
import { Html5Qrcode } from 'html5-qrcode'
import { cn } from '../../lib/utils'
import {
  armadoInicial,
  cargaDeCanje,
  cuantasDe,
  faltan,
  mensajeDeRechazo,
  modoDe,
  NADA_CANJEADO,
  nuevoId,
  pasarBolita,
  saboresDe,
  SIN_CONFIRMAR,
  textoDeCanjear,
  textoDeEntrega,
  textoDelPremio,
  textoDeQueda,
  tocarBolita,
  tocarSabor,
  type Armado,
  type CanjeHecho,
  type CuponParaCanjear,
  type ModoDeArmado,
} from '../../lib/escaner'
import { ArrowLeft, QrCode, CheckCircle2, XCircle, RotateCcw, Gift } from 'lucide-react'

// H-03, el escáner de cupones (MVP 0, Story 7.4; tableros `mockups/celular/ola-13/H03*.dc.html`).
// Escanear ya no canjea: al leer el QR se detiene la cámara y `ver_cupon` dice qué Premio es, sin
// cambiar nada. El Cupón se canjea solo con «Canjear» (`canjear_cupon`), que el servidor vuelve a
// validar; «No canjear» y «Escanear otro» vuelven a la cámara sin llamar a nada.
type Estado = 'camara' | 'leyendo' | 'cupon' | 'canjeado' | 'rechazo'

interface EnPantalla {
  cuponId: string
  cupon: CuponParaCanjear
  /** El id del Canje (AD-12): uno por cupón en pantalla, el mismo en cada reintento. */
  id: string
  /** Solo si los Sabores son a elegir. */
  modo: ModoDeArmado | null
}

const PANEL =
  'flex flex-col gap-3.5 rounded-[28px] border-4 border-brand-sombra bg-white px-[18px] py-5 text-brand-sombra shadow-[8px_8px_0_0_#1C2440]'
const ROTULO = 'm-0 font-mono text-[13px] font-bold uppercase tracking-[0.1em] text-brand-gris'
const LINEA = 'h-0 border-t-[3px] border-brand-grisclaro'
const PASTILLA =
  'min-h-[44px] rounded-full border-[3px] border-brand-sombra px-3.5 py-2 font-subheading text-base font-extrabold leading-tight text-brand-sombra transition-colors'
const PASTILLA_ELEGIDA = 'bg-brand-verde shadow-[3px_3px_0_0_#1C2440]'

export default function AdminScanner() {
  const navigate = useNavigate()
  const { verCupon, canjearCupon } = useStore()
  // Quien no llega a admin (staff, Gerente) no tiene dinámicas: su otra pantalla es la Estación.
  const veDinamicas = useStore(s => alcanza(s.rol, 'admin'))
  const regreso = veDinamicas
    ? { to: '/admin/dashboard', label: 'Entrenamientos' }
    : { to: '/admin/estacion', label: 'Estación' }
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const [estado, setEstado] = useState<Estado>('camara')
  const [enPantalla, setEnPantalla] = useState<EnPantalla | null>(null)
  const [armado, setArmado] = useState<Armado | null>(null)
  // Lo que vino del servidor, tal cual: un motivo que esta pantalla no conoce, o ninguno, se ve
  // como «No se pudo canjear» (`mensajeDeRechazo`).
  const [errorReason, setErrorReason] = useState<string | null>(null)
  const [canje, setCanje] = useState<CanjeHecho | null>(null)
  const [cameraError, setCameraError] = useState<string>('')
  const isProcessing = useRef(false)
  // Un solo «Canjear» a la vez: el candado en ref corta el segundo toque antes de que React repinte.
  const canjeando = useRef(false)
  const [enCurso, setEnCurso] = useState(false)
  // La llamada falló sin respuesta: el canje pudo quedar, así que se reintenta con el mismo id y lo
  // elegido no cambia hasta saberlo.
  const [sinConfirmar, setSinConfirmar] = useState(false)

  const startScanner = async () => {
    setCameraError('')

    // El navegador solo entrega la camara en un contexto seguro: HTTPS o localhost. Abriendo el
    // dev server por la IP de la red (http://192.168.x.x:3000) la bloquea de raiz, y el catch de
    // abajo lo reportaria como un problema de permisos, mandando a buscar donde no es.
    if (!window.isSecureContext) {
      setCameraError(
        `La camara solo funciona en HTTPS o en localhost, y estas entrando por ${window.location.host}. ` +
          'En el telefono corre "npm run phone" para verlo como localhost; mientras tanto, usa el ingreso manual de abajo.'
      )
      return
    }

    const qr = new Html5Qrcode('qr-reader')
    scannerRef.current = qr

    try {
      const cameras = await Html5Qrcode.getCameras()
      if (!cameras.length) {
        setCameraError('No se encontró ninguna cámara en este dispositivo.')
        return
      }

      // Prefer back camera on mobile
      const cameraId = cameras.find(c => /back|rear|environment/i.test(c.label))?.id ?? cameras[cameras.length - 1].id

      await qr.start(
        cameraId,
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          if (isProcessing.current) return
          isProcessing.current = true
          handleScan(decodedText)
        },
        () => { /* scan errors are normal while scanning */ }
      )
    } catch (e) {
      setCameraError('No se pudo acceder a la cámara. Verifica los permisos del navegador.')
    }
  }

  const stopScanner = async () => {
    if (scannerRef.current?.isScanning) {
      await scannerRef.current.stop()
    }
  }

  useEffect(() => {
    startScanner()
    return () => { stopScanner() }
  }, [])

  // Leer el QR no canjea: solo pregunta qué Premio es (`H03Camara`).
  const handleScan = async (couponId: string) => {
    await stopScanner()
    setEstado('leyendo')
    const result = await verCupon(couponId)

    if (result.ok) {
      const { cupon } = result
      const p = cupon.premio
      const modo = p.tipo === 'helado' && p.aElegir && p.presentacion ? modoDe(p.presentacion) : null
      setEnPantalla({ cuponId: couponId, cupon, id: nuevoId(), modo })
      setArmado(modo ? armadoInicial(modo) : null)
      setSinConfirmar(false)
      setEstado('cupon')
    } else {
      setErrorReason(result.reason)
      setEstado('rechazo')
    }
  }

  const handleCanjear = async () => {
    if (canjeando.current || !enPantalla) return
    const carga = cargaDeCanje(enPantalla.id, enPantalla.cuponId, enPantalla.cupon.premio, armado)
    if (!carga) return
    canjeando.current = true
    setEnCurso(true)
    const result = await canjearCupon(carga)
    canjeando.current = false
    setEnCurso(false)

    if (result.ok) {
      setCanje(result.canje)
      setSinConfirmar(false)
      setEstado('canjeado')
    } else if (result.reason === 'error') {
      setSinConfirmar(true)
    } else {
      setErrorReason(result.reason)
      setEstado('rechazo')
    }
  }

  // «No canjear» y «Escanear otro»: de vuelta a la cámara, sin llamar a nada.
  const handleReset = async () => {
    if (canjeando.current) return
    setEstado('camara')
    setEnPantalla(null)
    setArmado(null)
    setCanje(null)
    setErrorReason(null)
    setSinConfirmar(false)
    isProcessing.current = false
    // Small delay before restarting camera
    setTimeout(startScanner, 400)
  }

  const bloqueado = enCurso || sinConfirmar
  const cambiarArmado = (cambio: (a: Armado, modo: ModoDeArmado) => Armado) => {
    if (bloqueado || !enPantalla?.modo) return
    const modo = enPantalla.modo
    setArmado(a => (a ? cambio(a, modo) : a))
  }

  const rechazo = estado === 'rechazo' ? mensajeDeRechazo(errorReason) : null
  const nombreDe = (slug: string) => enPantalla?.cupon.saboresActivos.find(s => s.slug === slug)?.nombre ?? slug
  const faltantes = enPantalla?.modo && armado ? faltan(armado, enPantalla.modo) : 0
  const listo = enPantalla !== null && cargaDeCanje(enPantalla.id, enPantalla.cuponId, enPantalla.cupon.premio, armado) !== null

  return (
    <div className={cn(
      'h-[100dvh] flex flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-colors duration-500',
      estado === 'canjeado' ? 'bg-brand-verde' :
      estado === 'rechazo' ? 'bg-brand-morado' :
      'bg-brand-azul'
    )}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(2rem,env(safe-area-inset-top))]">
        <button
          onClick={() => navigate(regreso.to)}
          className={cn(
            'flex min-h-[44px] items-center gap-1.5 transition-colors',
            estado === 'canjeado' ? 'text-brand-sombra' : 'text-white/85 hover:text-white'
          )}
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-[15px] font-bold font-body">{regreso.label}</span>
        </button>
        <span className={cn('font-subheading font-extrabold text-[17px]', estado === 'canjeado' ? 'text-brand-sombra' : 'text-white')}>
          Escáner QR
        </span>
        <div className="w-20" />
      </div>

      {/* ── Cámara (H03Camara): leer no canjea ─────────────── */}
      {estado === 'camara' && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-4 px-5 py-2">
          <div className="flex flex-col items-center gap-1.5 text-center text-white">
            <QrCode className="w-8 h-8 text-brand-verde" />
            <h1 className="font-heading text-[28px] leading-tight">ESCANEAR CUPÓN</h1>
            <p className="font-body text-base">Apunta la cámara al QR del cliente.</p>
          </div>

          {cameraError ? (
            <div className="bg-red-500/20 border border-red-400/30 rounded-3xl p-6 text-center max-w-sm w-full">
              <XCircle className="w-10 h-10 text-red-400 mx-auto mb-3" />
              <p className="text-white font-heading text-sm">{cameraError}</p>
            </div>
          ) : (
            <div className="relative w-full max-w-[min(20rem,50vh)]">
              {/* Camera view */}
              <div id="qr-reader" className="rounded-3xl overflow-hidden" />

              {/* Corner overlay */}
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[70%] aspect-square">
                  {['top-0 left-0 border-t-4 border-l-4', 'top-0 right-0 border-t-4 border-r-4',
                    'bottom-0 left-0 border-b-4 border-l-4', 'bottom-0 right-0 border-b-4 border-r-4'].map((cls, i) => (
                    <div key={i} className={cn('absolute w-8 h-8 border-brand-verde rounded-sm', cls)} />
                  ))}
                </div>
              </div>
            </div>
          )}

          <p className="max-w-sm text-center font-body text-[15px] leading-normal text-white">
            Al leerlo verás el Premio. Nada se canjea hasta que toques «Canjear».
          </p>

          {/* Manual test input (dev helper). Abierto de entrada si la cámara no arrancó: es la
              única salida que le queda a quien está probando desde la IP de la red. */}
          <details className="w-full max-w-xs" open={Boolean(cameraError)}>
            <summary className="text-white/70 text-[13px] text-center cursor-pointer hover:text-white transition-colors font-body">
              Ingresar ID manual (dev)
            </summary>
            <div className="mt-2 flex gap-2">
              <input
                id="manual-coupon-id"
                type="text"
                aria-label="ID del cupón"
                placeholder="Pega el UUID del cupón"
                className="flex-1 bg-white/10 border border-white/20 rounded-xl px-3 py-2 text-white text-xs font-mono outline-none focus:border-brand-verde transition-colors"
                onKeyDown={e => {
                  if (e.key === 'Enter' && !isProcessing.current) {
                    isProcessing.current = true
                    handleScan((e.target as HTMLInputElement).value.trim())
                  }
                }}
              />
            </div>
          </details>
        </div>
      )}

      {/* ── Leyendo el cupón ───────────────────────────────── */}
      {estado === 'leyendo' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center text-white" role="status">
          <QrCode className="w-10 h-10 text-brand-verde animate-pulse" />
          <p className="font-subheading font-extrabold text-xl">Revisando el cupón…</p>
        </div>
      )}

      {/* ── El cupón antes de canjear (H03Escaner, H03Otro, H03Elegir, H03MedioLitro) ── */}
      {estado === 'cupon' && enPantalla && (() => {
        const { cupon, modo } = enPantalla
        const p = cupon.premio
        const presentacion = p.presentacion
        return (
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-[18px] px-5 pt-2 pb-10 text-white animate-scale-in">
            <div className="flex flex-col gap-2">
              <span className="self-start rounded-full border-[3px] border-brand-sombra bg-brand-verde px-3.5 py-1 font-mono text-[13px] font-bold tracking-[0.1em] text-brand-sombra shadow-[3px_3px_0_0_#1C2440]">
                CUPÓN VÁLIDO
              </span>
              <p className="font-body text-base leading-snug">
                De <strong>{cupon.apodo === null ? 'un cliente sin apodo' : `@${cupon.apodo}`}</strong>
                {cupon.dinamica !== null && <> · {cupon.dinamica}</>}
              </p>
            </div>

            <div className={PANEL}>
              <p className={ROTULO}>
                {modo && presentacion ? `Premio: ${presentacion.nombre} · sabores a elegir` : 'Premio a entregar'}
              </p>

              {!modo && (
                <>
                  <div className="flex items-center gap-3.5">
                    <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-[3px] border-brand-sombra bg-brand-amarillo">
                      <Gift className="h-7 w-7" strokeWidth={2.2} />
                    </span>
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <span className="font-subheading text-[30px] font-extrabold leading-none break-words">
                        {p.tipo === 'otro' ? (p.nombre ?? 'Premio') : (presentacion?.nombre ?? 'Helado')}
                      </span>
                      {p.sabores.length > 0 && (
                        <span className="flex flex-wrap gap-2">
                          {p.sabores.map(s => (
                            <span key={s.slug} className={cn(PASTILLA, PASTILLA_ELEGIDA, 'min-h-0 text-[15px]')}>{s.nombre}</span>
                          ))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className={LINEA} />
                  <p className="font-body text-[15px] leading-normal">{textoDeQueda(cupon)}</p>
                  <p className="font-body text-[15px] leading-normal">
                    El cliente suma <strong>+{cupon.puntos} pts</strong>, como siempre.
                  </p>
                </>
              )}

              {modo && armado && !modo.medio && (
                <>
                  <span className="font-subheading text-2xl font-extrabold leading-tight">¿Qué sabores pide el cliente?</span>
                  <div
                    role="group"
                    aria-label={`Bolitas del ${presentacion?.nombre ?? 'helado'}`}
                    className="grid gap-2.5"
                    style={{ gridTemplateColumns: `repeat(${Math.min(armado.bolitas.length, 3)}, minmax(0, 1fr))` }}
                  >
                    {armado.bolitas.map((slug, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={bloqueado}
                        aria-pressed={armado.bolita === i}
                        aria-label={`Bolita ${i + 1}: ${slug === null ? 'falta elegir' : nombreDe(slug)}`}
                        onClick={() => cambiarArmado((a, m) => tocarBolita(a, m, i))}
                        className={cn(
                          'flex min-h-[64px] flex-col items-center justify-center gap-0.5 rounded-[20px] border-[3px] border-brand-sombra px-2.5 py-2 font-subheading text-base font-extrabold text-brand-sombra',
                          slug === null ? 'border-dashed bg-brand-papel text-brand-gris' : 'bg-brand-verde',
                          armado.bolita === i && 'outline outline-[3px] outline-offset-2 outline-brand-azul'
                        )}
                      >
                        <span className="font-mono text-xs tracking-[0.1em]">BOLITA {i + 1}</span>
                        {slug === null ? 'Falta' : nombreDe(slug)}
                      </button>
                    ))}
                  </div>
                  <div role="group" aria-label="Sabores" className="flex flex-wrap gap-2">
                    {cupon.saboresActivos.map(s => (
                      <button
                        key={s.slug}
                        type="button"
                        disabled={bloqueado}
                        aria-pressed={armado.bolitas.includes(s.slug)}
                        onClick={() => cambiarArmado((a, m) => tocarSabor(a, m, s.slug))}
                        className={cn(PASTILLA, armado.bolitas.includes(s.slug) ? PASTILLA_ELEGIDA : 'bg-white')}
                      >
                        {s.nombre}
                      </button>
                    ))}
                  </div>
                  <p className="font-body text-sm leading-normal text-brand-gris">
                    Un toque llena desde la bolita que sigue hasta la última. Para cambiar solo una, tócala y luego el sabor.
                  </p>
                </>
              )}

              {modo && armado && modo.medio && (
                <>
                  <span className="font-subheading text-2xl font-extrabold leading-tight">¿Qué sabores pide el cliente?</span>
                  <p className="font-body text-[15px] leading-normal">
                    De 1 a {modo.maxSabores} sabores. Las {modo.bolitas} bolitas se reparten parejo.
                  </p>
                  {saboresDe(armado).length > 0 && (
                    <div role="group" aria-label={`Bolitas del ${presentacion?.nombre ?? 'Medio litro'}`} className="flex flex-wrap gap-2.5">
                      {saboresDe(armado).map(slug => (
                        <button
                          key={slug}
                          type="button"
                          disabled={bloqueado}
                          aria-label={`${nombreDe(slug)}, ${cuantasDe(armado, slug)} bolitas: pásale una más`}
                          onClick={() => cambiarArmado((a, m) => pasarBolita(a, m, slug))}
                          className="flex min-h-[52px] items-center gap-2.5 rounded-full border-[3px] border-brand-sombra bg-brand-verde px-[18px] py-2 font-subheading text-base font-extrabold text-brand-sombra"
                        >
                          {nombreDe(slug)} <span className="font-mono text-base">· {cuantasDe(armado, slug)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div role="group" aria-label="Sabores" className="flex flex-wrap gap-2">
                    {cupon.saboresActivos.map(s => {
                      const puesto = armado.bolitas.includes(s.slug)
                      return (
                        <button
                          key={s.slug}
                          type="button"
                          disabled={bloqueado}
                          aria-pressed={puesto}
                          onClick={() => cambiarArmado((a, m) => tocarSabor(a, m, s.slug))}
                          className={cn(PASTILLA, puesto ? PASTILLA_ELEGIDA : 'bg-white')}
                        >
                          {s.nombre}
                        </button>
                      )
                    })}
                  </div>
                  {armado.aviso && (
                    <p role="status" className="font-body text-[15px] font-bold leading-normal">
                      Son {modo.maxSabores} sabores como máximo: quita uno para poner otro.
                    </p>
                  )}
                  <p className="font-body text-sm leading-normal text-brand-gris">
                    Toca la pastilla de un sabor para pasarle una bolita del que tiene más. Toca un sabor de la lista para ponerlo o quitarlo.
                  </p>
                </>
              )}
            </div>

            {sinConfirmar && (
              <p role="alert" className="font-body text-[15px] font-bold leading-normal">{SIN_CONFIRMAR}</p>
            )}

            <div className="flex flex-col gap-3">
              <button
                id="scanner-canjear"
                type="button"
                disabled={!listo || enCurso}
                onClick={handleCanjear}
                className="min-h-[64px] w-full rounded-3xl border-4 border-brand-sombra bg-brand-verde px-6 font-heading text-xl text-brand-sombra shadow-[6px_6px_0_0_#1C2440] transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
              >
                {enCurso ? 'Canjeando…' : textoDeCanjear(faltantes)}
              </button>
              <button
                id="scanner-no-canjear"
                type="button"
                disabled={enCurso}
                onClick={handleReset}
                className="min-h-[52px] w-full rounded-3xl border-[3px] border-white px-6 font-heading text-base text-white transition-colors hover:bg-white/10 disabled:opacity-60"
              >
                No canjear
              </button>
            </div>
          </div>
        )
      })()}

      {/* ── Canjeado (H03Canjeado) ─────────────────────────── */}
      {estado === 'canjeado' && canje && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-[18px] px-5 pt-4 pb-10 text-brand-sombra animate-scale-in">
          <div className="flex flex-col items-center gap-2 text-center">
            <CheckCircle2 className="h-[84px] w-[84px]" strokeWidth={1.6} />
            <h1 className="font-heading text-[40px] leading-none">¡CANJEADO!</h1>
            {canje.apodo !== null && <p className="font-subheading text-2xl font-extrabold">@{canje.apodo}</p>}
          </div>

          <div className={PANEL}>
            <p className={ROTULO}>Premio entregado</p>
            <span className="font-subheading text-[26px] font-extrabold leading-tight break-words">{textoDelPremio(canje)}</span>
            <div className={LINEA} />
            <p className="font-body text-base leading-normal">
              Puntos sumados: <strong>+{canje.puntosSumados ?? 10} pts</strong>
              {canje.puntosTotal !== null && <> · total {canje.puntosTotal}</>}
            </p>
            <p className="font-body text-[15px] leading-normal">{textoDeEntrega(canje)}</p>
          </div>

          <button
            id="scanner-reset"
            type="button"
            onClick={handleReset}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-3xl border-[3px] border-brand-sombra bg-white px-8 font-heading text-lg text-brand-sombra transition-transform active:scale-95"
          >
            <RotateCcw className="w-5 h-5" />
            Escanear otro
          </button>
        </div>
      )}

      {/* ── Rechazo: morado, con su motivo (H03YaCanjeado, H03Propio, H03Equipo, H03SinEstacion, H03Generico) ── */}
      {rechazo && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-8 px-6 animate-scale-in">
          <XCircle className="w-24 h-24 text-white/90 drop-shadow-2xl" strokeWidth={1.5} />

          <div className="flex flex-col items-center gap-3.5 text-center text-white">
            <h1 className="font-subheading font-extrabold text-[34px] leading-tight">{rechazo.titulo}</h1>
            <p className="font-body text-[17px] leading-normal">{rechazo.texto}</p>
            {rechazo.codigo !== null && (
              <p className="rounded-[10px] border-2 border-current px-3 py-1.5 font-mono text-sm break-all">
                Código para el Admin: {rechazo.codigo}
              </p>
            )}
            <p className="font-body text-[15px] font-bold">{NADA_CANJEADO}</p>
          </div>

          <button
            id="scanner-error-reset"
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2 bg-white text-brand-sombra font-heading px-8 py-4 rounded-3xl text-lg border-2 border-brand-sombra shadow-sticker-white hover:scale-105 active:scale-95 transition-all"
          >
            <RotateCcw className="w-5 h-5" />
            Escanear otro
          </button>
        </div>
      )}
    </div>
  )
}
