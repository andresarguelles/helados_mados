import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../lib/store'
import { alcanza } from '../../lib/roles'
import { Html5Qrcode } from 'html5-qrcode'
import { cn } from '../../lib/utils'
import { mensajeDeRechazo, NADA_CANJEADO } from '../../lib/escaner'
import { ArrowLeft, QrCode, CheckCircle2, XCircle, RotateCcw, Star, Gift } from 'lucide-react'

type ScanState = 'scanning' | 'success' | 'error'

export default function AdminScanner() {
  const navigate = useNavigate()
  const { scanCoupon } = useStore()
  // Quien no llega a admin (staff, Gerente) no tiene dinámicas: su otra pantalla es la Estación.
  const veDinamicas = useStore(s => alcanza(s.rol, 'admin'))
  const regreso = veDinamicas
    ? { to: '/admin/dashboard', label: 'Entrenamientos' }
    : { to: '/admin/estacion', label: 'Estación' }
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const [scanState, setScanState] = useState<ScanState>('scanning')
  // Lo que vino de `scan_coupon`, tal cual: un motivo que esta pantalla no conoce, o ninguno, se ve
  // como «No se pudo canjear» (`mensajeDeRechazo`, Story 7.1).
  const [errorReason, setErrorReason] = useState<string | null>(null)
  const [successData, setSuccessData] = useState<{ username: string; prizeLabel: string | null; points: number | null } | null>(null)
  const [cameraError, setCameraError] = useState<string>('')
  const isProcessing = useRef(false)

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

  const handleScan = async (couponId: string) => {
    await stopScanner()
    const result = await scanCoupon(couponId)

    if (result.success) {
      setSuccessData({
        username: result.apodo ?? 'Sin apodo',
        prizeLabel: result.premio,
        points: result.puntos,
      })
      setScanState('success')
    } else {
      setErrorReason(result.reason)
      setScanState('error')
    }
  }

  const handleReset = async () => {
    setScanState('scanning')
    setSuccessData(null)
    setErrorReason(null)
    isProcessing.current = false
    // Small delay before restarting camera
    setTimeout(startScanner, 400)
  }

  // Siempre que hay error se pinta algo, aunque no venga motivo: antes la pantalla quedaba en blanco.
  const rechazo = scanState === 'error' ? mensajeDeRechazo(errorReason) : null

  return (
    <div className={cn(
      'h-[100dvh] flex flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-colors duration-500',
      scanState === 'success' ? 'bg-brand-verde' :
      scanState === 'error' ? 'bg-brand-morado' :
      'bg-brand-azul'
    )}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(2rem,env(safe-area-inset-top))]">
        <button
          onClick={() => navigate(regreso.to)}
          className="flex items-center gap-1.5 text-white/85 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="text-sm font-body">{regreso.label}</span>
        </button>
        <span className="font-heading text-white text-sm">Escáner QR</span>
        <div className="w-20" />
      </div>

      {/* ── Scanning state ──────────────────────────────── */}
      {scanState === 'scanning' && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-4 px-4 py-2">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <QrCode className="w-8 h-8 text-brand-verde" />
            <h1 className="font-heading text-white text-xl">Escanear cupón</h1>
            <p className="text-white/90 text-sm font-body">Apunta la cámara al QR del cliente</p>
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

          {/* Manual test input (dev helper). Abierto de entrada si la cámara no arrancó: es la
              única salida que le queda a quien está probando desde la IP de la red. */}
          <details className="w-full max-w-xs" open={Boolean(cameraError)}>
            <summary className="text-white/70 text-[11px] text-center cursor-pointer hover:text-white transition-colors font-body">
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

      {/* ── Success state ───────────────────────────────── */}
      {scanState === 'success' && successData && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-8 px-6 animate-scale-in">
          <CheckCircle2 className="w-24 h-24 text-brand-sombra" strokeWidth={1.5} />

          <div className="text-center">
            <h1 className="font-heading text-brand-sombra text-5xl mb-2">¡Válido!</h1>
            <p className="text-brand-sombra/80 font-heading text-2xl">{successData.username}</p>
          </div>

          <div className="w-full bg-white rounded-3xl p-6 flex flex-col gap-4 border-2 border-brand-sombra shadow-sticker-lg">
            {successData.prizeLabel !== null && (
              <div className="flex items-center gap-3 border-b border-brand-sombra/10 pb-4">
                <Gift className="w-6 h-6 text-brand-azul shrink-0" />
                <div>
                  <p className="text-brand-gris text-xs font-body">Premio a entregar</p>
                  <p className="font-heading text-brand-sombra text-lg">{successData.prizeLabel}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3">
              <Star className="w-6 h-6 text-brand-azul fill-brand-azul shrink-0" />
              <div>
                <p className="text-brand-gris text-xs font-body">Puntos sumados</p>
                <p className="font-heading text-brand-sombra text-lg">
                  {successData.points === null ? '+10 pts' : <>+10 pts &rarr; Total: {successData.points}</>}
                </p>
              </div>
            </div>
          </div>

          <button
            id="scanner-reset"
            onClick={handleReset}
            className="flex items-center gap-2 bg-white text-brand-sombra font-heading px-8 py-4 rounded-3xl text-lg border-2 border-brand-sombra shadow-sticker-white hover:scale-105 active:scale-95 transition-all"
          >
            <RotateCcw className="w-5 h-5" />
            Escanear otro
          </button>
        </div>
      )}

      {/* ── Error state ──────────────────────────────────── */}
      {rechazo && (
        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-8 px-6 animate-scale-in">
          <XCircle className="w-24 h-24 text-white/90 drop-shadow-2xl" strokeWidth={1.5} />

          {/* Como el tablero H03Generico (mockups/celular/ola-13): título, texto, código y la línea final. */}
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
