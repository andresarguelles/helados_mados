import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from '../../lib/store'
import { Dynamic } from '../../lib/types'
import {
  A_ELEGIR, BORRADOR_VACIO, borradorDe, debeGuardarPremio, guardarPremioDinamica, mensajePremio,
  pendientesConCupones, textoDePremio, textoSinCanjear, validarBorrador, verPremioDinamica,
  verRevisionDinamicas,
  type BorradorPremio, type DinamicaEnRevision, type OpcionesPremio, type Premio, type TipoPremio,
} from '../../lib/premios'
import {
  CUPONES_MAXIMO, CUPONES_MINIMO, CUPONES_POR_OMISION, analizarPegadas, cuponesValidos, esPalabraInterna,
  listasParaCrear, mensajeDeTickets, palabraVisible, resumenDeConteo, resumenDePalabras, resumenDePegadas,
  type EstadoDePalabra,
} from '../../lib/palabrasDeTicket'
import {
  crearDinamicaDeTickets, verDinamicasDeTickets, verPalabrasDeTicket,
  type DinamicaDeTickets, type PalabraDeTicket,
} from '../../lib/tickets'
import { formatDate, formatDia, toDatetimeLocalValue } from '../../lib/fechas'
import { isDynamicActive, isDynamicExpired, isDynamicUpcoming, cn } from '../../lib/utils'
import AdminHeader from '../../components/admin/AdminHeader'
import Modal from '../../components/ui/Modal'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import {
  Plus, QrCode, Pencil, Trash2, X,
  Package, ChevronRight, ChevronDown, Loader2, AlertCircle, Clock, ArrowRight,
  ReceiptText, Eye, Copy, Check,
} from 'lucide-react'

type ModalMode = 'create' | 'edit' | null
type StatusGroupKey = 'active' | 'upcoming' | 'expired'
// Cómo se gana el Cupón (Story 5.4, decisiones 176 y 177): con la palabra pública del Live o solo con
// las palabras impresas en tickets. Solo el Superadmin elige, y solo al crear.
type ModoCupon = 'publica' | 'tickets'
type OrigenPalabras = 'generar' | 'pegar'

/** «Palabras de los tickets»: la lista de una Dinámica de tickets, solo para el Superadmin. */
interface VistaDePalabras {
  dynamic: Pick<Dynamic, 'id' | 'prize_label' | 'starts_at' | 'ends_at'>
  estado: 'cargando' | 'listo' | 'error'
  palabras: PalabraDeTicket[]
  error: string
}

const AYUDA_MODO: Record<ModoCupon, string> = {
  publica: 'Se dice en el Live y cualquiera la escribe en heladosmados.com/generar.',
  tickets: 'Solo las palabras impresas al azar en tickets dan Cupón. No hay palabra para el Live.',
}

const ESTADO_DE_PALABRA: Record<EstadoDePalabra, { texto: string; cls: string }> = {
  libre: { texto: 'Libre', cls: 'bg-brand-grisclaro/40 text-brand-gris' },
  impresa: { texto: 'Impresa', cls: 'bg-brand-amarillo/30 text-brand-sombra' },
  canjeada: { texto: 'Canjeada', cls: 'bg-brand-verde text-brand-sombra' },
}

const STOCK_POR_OMISION = 30

const emptyForm: {
  keyword: string
  physical_stock: number | ''
  starts_at: string
  ends_at: string
  description: string
  prize_label: string
} = {
  keyword: '',
  physical_stock: 30,
  starts_at: '',
  ends_at: '',
  description: '',
  prize_label: '',
}

export default function AdminDashboard() {
  const { dynamics, addDynamic, updateDynamic, deleteDynamic, coupons, fetchDynamics, isSuperadmin } = useStore()
  const [modal, setModal] = useState<ModalMode>(null)
  const [editTarget, setEditTarget] = useState<Dynamic | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Aviso pendiente de confirmar: con él a la vista, el siguiente clic en Guardar sí escribe.
  const [aviso, setAviso] = useState('')
  const [listError, setListError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Dynamic | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dynamicsLoaded, setDynamicsLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | StatusGroupKey>('all')
  const [filterOpen, setFilterOpen] = useState(false)
  // Premio para el control (Story 5.1): solo el Superadmin lo ve y lo fija. `inactivo` es todo
  // otro rol, que ve el formulario de siempre.
  const [premioEstado, setPremioEstado] = useState<'inactivo' | 'cargando' | 'listo' | 'error'>('inactivo')
  const [premioOpciones, setPremioOpciones] = useState<OpcionesPremio>({ presentaciones: [], sabores: [] })
  const [premioGuardado, setPremioGuardado] = useState<Premio | null>(null)
  const [premio, setPremio] = useState<BorradorPremio>(BORRADOR_VACIO)
  const [premioError, setPremioError] = useState('')
  // Solo cuenta la última lectura: abrir otra dinámica mientras carga descarta la anterior.
  const lecturaPremio = useRef(0)
  // Revisión de premios (H-02, Story 5.2): solo el Superadmin. Lista todas las dinámicas con su
  // estado y sus cupones sin canjear; cada una se abre en el formulario (H-01), que la marca.
  const [vista, setVista] = useState<'entrenamientos' | 'revision'>('entrenamientos')
  const [revisionEstado, setRevisionEstado] = useState<'cargando' | 'listo' | 'error'>('cargando')
  const [revision, setRevision] = useState<DinamicaEnRevision[]>([])
  const [revisionError, setRevisionError] = useState('')
  const lecturaRevision = useRef(0)
  // Dinámicas de tickets (Story 5.4): qué ids son de tickets (Admin y Superadmin) y, solo al
  // Superadmin, cuántas palabras van impresas y canjeadas.
  const [deTickets, setDeTickets] = useState<Map<string, DinamicaDeTickets>>(() => new Map())
  const lecturaTickets = useRef(0)
  const [modoCupon, setModoCupon] = useState<ModoCupon>('publica')
  const [origenPalabras, setOrigenPalabras] = useState<OrigenPalabras>('generar')
  const [cuponesTexto, setCuponesTexto] = useState(String(CUPONES_POR_OMISION))
  const [pegadasTexto, setPegadasTexto] = useState('')
  // El stock físico sigue a «Cupones en tickets» mientras nadie lo toque.
  const [stockTocado, setStockTocado] = useState(false)
  const [vistaPalabras, setVistaPalabras] = useState<VistaDePalabras | null>(null)
  const [copiado, setCopiado] = useState<'no' | 'si' | 'error'>('no')
  const lecturaPalabras = useRef(0)

  useEffect(() => { fetchDynamics().then(() => setDynamicsLoaded(true)) }, [fetchDynamics])

  const cargarTickets = useCallback(async () => {
    const turno = ++lecturaTickets.current
    const r = await verDinamicasDeTickets()
    if (turno !== lecturaTickets.current || !r.success) return
    setDeTickets(new Map(r.dinamicas.map(d => [d.dynamic_id, d])))
  }, [])

  // Al entrar y cada vez que se cierra el formulario, como la revisión.
  useEffect(() => {
    if (modal === null) cargarTickets()
  }, [modal, cargarTickets])

  /** Si es de tickets: por la lista del servidor o, sin ella, por su palabra interna. */
  const esDeTickets = (d: Pick<Dynamic, 'id' | 'keyword'>) => deTickets.has(d.id) || esPalabraInterna(d.keyword)

  const creandoTickets = modal === 'create' && isSuperadmin && modoCupon === 'tickets'
  const editandoTickets = modal === 'edit' && !!editTarget && esDeTickets(editTarget)
  const cuponesActuales = cuponesValidos(cuponesTexto)
  const pegadas = analizarPegadas(pegadasTexto)
  const resumenPegado = resumenDePegadas(pegadas, cuponesActuales)
  const faltaPegar = creandoTickets && origenPalabras === 'pegar' && !resumenPegado.listo

  const cargarRevision = useCallback(async () => {
    const turno = ++lecturaRevision.current
    setRevisionEstado('cargando')
    const r = await verRevisionDinamicas()
    if (turno !== lecturaRevision.current) return
    if (!r.success) { setRevisionError(mensajePremio(r)); setRevisionEstado('error'); return }
    setRevision(r.dinamicas)
    setRevisionEstado('listo')
  }, [])

  // Al entrar y cada vez que se cierra el formulario: lo que se guardó ahí cambia la revisión.
  useEffect(() => {
    if (isSuperadmin && modal === null) cargarRevision()
  }, [isSuperadmin, modal, cargarRevision])

  const cargarPremio = async (dynamicId: string | null) => {
    const turno = ++lecturaPremio.current
    setPremioGuardado(null)
    setPremio(BORRADOR_VACIO)
    setPremioError('')
    if (!isSuperadmin) { setPremioEstado('inactivo'); return }
    setPremioEstado('cargando')
    const r = await verPremioDinamica(dynamicId)
    if (turno !== lecturaPremio.current) return
    if (!r.success) { setPremioError(mensajePremio(r)); setPremioEstado('error'); return }
    const opciones = { presentaciones: r.presentaciones, sabores: r.sabores }
    setPremioOpciones(opciones)
    setPremioGuardado(r.premio)
    setPremio(borradorDe(r.premio, opciones))
    setPremioEstado('listo')
  }

  const cambiarPremio = (cambio: Partial<BorradorPremio>) => {
    setPremio(p => ({ ...p, ...cambio }))
    setError('')
  }

  const openCreate = () => {
    const now = new Date()
    const sixHoursLater = new Date(now.getTime() + 6 * 60 * 60 * 1000)
    setForm({
      ...emptyForm,
      starts_at: toDatetimeLocalValue(now),
      ends_at: toDatetimeLocalValue(sixHoursLater),
    })
    setEditTarget(null)
    setError('')
    setAviso('')
    setModoCupon('publica')
    setOrigenPalabras('generar')
    setCuponesTexto(String(CUPONES_POR_OMISION))
    setPegadasTexto('')
    setStockTocado(false)
    setModal('create')
    cargarPremio(null)
  }

  // «Cómo se gana el Cupón» (solo Superadmin, al crear): el stock sigue a los cupones mientras nadie
  // lo toque, y vuelve a 30 con la palabra pública.
  const elegirModo = (m: ModoCupon) => {
    setModoCupon(m)
    setError('')
    if (!stockTocado) {
      setForm(f => ({
        ...f,
        physical_stock: m === 'tickets' ? (cuponesValidos(cuponesTexto) ?? CUPONES_POR_OMISION) : STOCK_POR_OMISION,
      }))
    }
  }

  const cambiarCupones = (texto: string) => {
    setCuponesTexto(texto)
    setError('')
    const n = cuponesValidos(texto)
    if (!stockTocado && n !== null) setForm(f => ({ ...f, physical_stock: n }))
  }

  const abrirPalabras = async (d: Pick<Dynamic, 'id' | 'prize_label' | 'starts_at' | 'ends_at'>) => {
    const turno = ++lecturaPalabras.current
    setCopiado('no')
    setVistaPalabras({ dynamic: d, estado: 'cargando', palabras: [], error: '' })
    const r = await verPalabrasDeTicket(d.id)
    if (turno !== lecturaPalabras.current) return
    setVistaPalabras(v => {
      if (!v || v.dynamic.id !== d.id) return v
      return r.success
        ? { ...v, estado: 'listo', palabras: r.palabras }
        : { ...v, estado: 'error', error: mensajeDeTickets(r.reason, r.ref) }
    })
  }

  const cerrarPalabras = () => {
    lecturaPalabras.current++
    setVistaPalabras(null)
  }

  // Separadas por espacios: así se pegan en «Pegar las de producción».
  const copiarPalabras = async (palabras: PalabraDeTicket[]) => {
    try {
      await navigator.clipboard.writeText(palabras.map(p => p.palabra).join(' '))
      setCopiado('si')
    } catch {
      setCopiado('error')
    }
  }

  const openEdit = (d: Dynamic) => {
    setForm({
      keyword: d.keyword,
      physical_stock: d.physical_stock,
      // datetime-local no lleva zona, así que espera la hora local. Recortar el ISO de la base
      // metía la hora UTC como si fuera de México, y cada guardado recorría la dinámica 6 h hacia
      // adelante: así quedó CHOCOLATIN sin aceptarse en pleno Live (2026-10-12).
      starts_at: toDatetimeLocalValue(new Date(d.starts_at)),
      ends_at: toDatetimeLocalValue(new Date(d.ends_at)),
      description: d.description,
      prize_label: d.prize_label,
    })
    setEditTarget(d)
    setError('')
    setAviso('')
    setModal('edit')
    cargarPremio(d.id)
  }

  const handleSave = async () => {
    setError('')
    // Una Dinámica de tickets no lleva palabra pública: al crearla la pone el servidor y al editarla
    // nunca se manda (decisión 177 (4)).
    const creaTickets = modal === 'create' && isSuperadmin && modoCupon === 'tickets'
    const editaTickets = modal === 'edit' && !!editTarget && esDeTickets(editTarget)
    let cuponesN: number | null = null
    if (creaTickets) {
      cuponesN = cuponesValidos(cuponesTexto)
      if (cuponesN === null) { setError(mensajeDeTickets('cupones_invalidos')); return }
      if (origenPalabras === 'pegar' && !listasParaCrear(pegadas, cuponesN)) {
        setError(resumenDePegadas(pegadas, cuponesN).texto)
        return
      }
    } else if (!editaTickets && !form.keyword.trim()) { setError('La palabra secreta es requerida'); return }
    if (form.physical_stock === '' || Number(form.physical_stock) < 1) { setError('Indica el stock físico (mínimo 1)'); return }
    if (!form.starts_at || !form.ends_at) { setError('Configura las fechas de vigencia'); return }
    if (modal === 'create' && form.starts_at.slice(0, 10) < toDatetimeLocalValue(new Date()).slice(0, 10)) {
      setError('La fecha de inicio no puede ser anterior a hoy')
      return
    }
    if (new Date(form.starts_at) >= new Date(form.ends_at)) { setError('La fecha de fin debe ser posterior a la de inicio'); return }
    if (!form.prize_label.trim()) { setError('Describe el premio'); return }
    if (premioEstado === 'cargando') { setError('Espera a que cargue el premio para el control.'); return }
    if (premioEstado === 'listo') {
      const falta = validarBorrador(premio)
      if (falta) { setError(falta); return }
    }

    const data = {
      keyword: form.keyword.trim().toUpperCase(),
      physical_stock: Number(form.physical_stock),
      starts_at: new Date(form.starts_at).toISOString(),
      ends_at: new Date(form.ends_at).toISOString(),
      description: form.description,
      prize_label: form.prize_label.trim(),
    }

    if (modal === 'edit' && editTarget) {
      // Solo lo que cambió: subir el stock en pleno Live no tiene por qué reescribir las fechas.
      // Las fechas se comparan como las muestra el formulario (al minuto), no como ISO.
      const cambios: Partial<Dynamic> = {}
      if (!editaTickets && data.keyword !== editTarget.keyword) cambios.keyword = data.keyword
      if (data.physical_stock !== editTarget.physical_stock) cambios.physical_stock = data.physical_stock
      if (form.starts_at !== toDatetimeLocalValue(new Date(editTarget.starts_at))) cambios.starts_at = data.starts_at
      if (form.ends_at !== toDatetimeLocalValue(new Date(editTarget.ends_at))) cambios.ends_at = data.ends_at
      if (data.description !== editTarget.description) cambios.description = data.description
      if (data.prize_label !== editTarget.prize_label) cambios.prize_label = data.prize_label

      // Guardar el Premio marca «revisada»: si la Dinámica cambia, la base la deja pendiente y el
      // Premio se manda en el mismo guardado (Story 5.3).
      const premioCambia = debeGuardarPremio(premioEstado === 'listo', premio, premioGuardado,
        Object.keys(cambios).length > 0)
      if (Object.keys(cambios).length === 0 && !premioCambia) { setModal(null); return }

      const inicio = cambios.starts_at ?? editTarget.starts_at
      const fin = cambios.ends_at ?? editTarget.ends_at
      if (!aviso && isDynamicActive(editTarget) && !isDynamicActive({ starts_at: inicio, ends_at: fin })) {
        const nombre = palabraVisible(data.keyword, editaTickets)
        setAviso(new Date(fin) <= new Date()
          ? `Con esta fecha de fin, ${nombre} se cierra ahora mismo: ya no se podrán generar cupones con ella ni canjear sus QR en tienda.`
          : `Con esta fecha de inicio, ${nombre} deja de aceptarse hasta el ${formatDate(inicio)}: mientras tanto, quien la escriba verá "Palabra incorrecta o vencida".`)
        return
      }

      setSaving(true)
      if (Object.keys(cambios).length > 0) {
        const result = await updateDynamic(editTarget.id, cambios)
        if (!result.success) { setSaving(false); setError(result.error); return }
        // Ya quedó: si el Premio falla, el reintento solo manda el Premio. La base ya dejó
        // pendiente la revisión, así que el reintento la vuelve a marcar.
        setEditTarget({ ...editTarget, ...cambios })
        setPremioGuardado(g => g ? { ...g, revisada: false } : g)
        setAviso('')
      }
      if (premioCambia) {
        const r = await guardarPremioDinamica(editTarget.id, premio)
        if (!r.success) {
          setSaving(false)
          setError(Object.keys(cambios).length > 0
            ? `Los cambios del entrenamiento se guardaron, pero el premio para el control no: ${mensajePremio(r)}`
            : mensajePremio(r))
          return
        }
        setPremioGuardado(r.premio)
      }
      setSaving(false)
      setModal(null)
      return
    }

    if (creaTickets && cuponesN !== null) {
      // La Dinámica, su marca y sus palabras nacen juntas en el servidor; un rechazo no crea nada.
      setSaving(true)
      const r = await crearDinamicaDeTickets({
        inicio: data.starts_at,
        fin: data.ends_at,
        premioTexto: data.prize_label,
        stock: data.physical_stock,
        cupones: cuponesN,
        palabras: origenPalabras === 'pegar' ? pegadas.palabras : null,
      })
      if (!r.success) {
        setSaving(false)
        if (r.reason === 'error') {
          // Sin respuesta no se sabe si se creó, y la RPC no repite: otro intento haría otro entrenamiento
          // con otras palabras. Se recarga la lista para revisarla antes.
          void fetchDynamics()
          setError('No llegó la respuesta del servidor. Antes de intentarlo otra vez, cierra esta ventana y revisa si el entrenamiento de tickets ya está en la lista.')
        } else {
          setError(mensajeDeTickets(r.reason, r.ref))
        }
        return
      }

      const cupones = cuponesN
      setDeTickets(m => new Map(m).set(r.dynamic_id, { dynamic_id: r.dynamic_id, cupones, impresas: 0, canjeadas: 0 }))
      await fetchDynamics()
      const creada = useStore.getState().dynamics.find(d => d.id === r.dynamic_id) ?? null

      if (premioEstado === 'listo') {
        const rp = await guardarPremioDinamica(r.dynamic_id, premio)
        if (!rp.success) {
          // Como en la palabra pública: el modal pasa a editarla y el reintento solo manda el Premio.
          setSaving(false)
          if (creada) {
            setEditTarget(creada)
            setForm(f => ({ ...f, keyword: creada.keyword }))
            setModal('edit')
            setError(`El entrenamiento se creó, pero su premio para el control no se guardó: ${mensajePremio(rp)} Toca «Guardar cambios» para intentarlo otra vez. Sus palabras están en «Ver palabras», en su tarjeta.`)
          } else {
            setModal(null)
            setListError(`El entrenamiento de tickets se creó, pero su premio para el control no se guardó: ${mensajePremio(rp)} Ábrelo desde su tarjeta para intentarlo otra vez; sus palabras están en «Ver palabras».`)
          }
          return
        }
      }
      setSaving(false)
      setModal(null)
      setCopiado('no')
      lecturaPalabras.current++
      setVistaPalabras({
        dynamic: { id: r.dynamic_id, prize_label: data.prize_label, starts_at: data.starts_at, ends_at: data.ends_at },
        estado: 'listo',
        palabras: r.palabras.map(palabra => ({ palabra, estado: 'libre', impresa_en: null, canjeada_en: null })),
        error: '',
      })
      return
    }

    setSaving(true)
    const result = await addDynamic(data)
    if (!result.success) { setSaving(false); setError(result.error); return }

    if (premioEstado === 'listo') {
      const r = await guardarPremioDinamica(result.dynamic.id, premio)
      if (!r.success) {
        // El entrenamiento ya existe: el modal pasa a editarlo y el reintento solo manda el Premio.
        setSaving(false)
        setEditTarget(result.dynamic)
        setModal('edit')
        setError(`El entrenamiento se creó, pero su premio para el control no se guardó: ${mensajePremio(r)} Toca «Guardar cambios» para intentarlo otra vez.`)
        return
      }
    }
    setSaving(false)
    setModal(null)
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setListError('')
    const result = await deleteDynamic(deleteTarget.id)
    setDeleting(false)
    if (!result.success) setListError(result.error)
    setDeleteTarget(null)
    if (result.success && isSuperadmin) cargarRevision()
  }

  const getStatusBadge = (d: Dynamic) => {
    if (isDynamicActive(d)) return { label: 'Activa', dot: 'bg-brand-verde', cls: 'bg-brand-verde/15 text-brand-verde' }
    if (isDynamicExpired(d)) return { label: 'Expirada', dot: 'bg-white/30', cls: 'bg-white/10 text-white/80' }
    if (isDynamicUpcoming(d)) return { label: 'Próxima', dot: 'bg-brand-amarillo', cls: 'bg-brand-amarillo/15 text-brand-amarillo' }
    return { label: 'Desconocido', dot: 'bg-white/30', cls: '' }
  }

  const getCouponCount = (dynamicId: string) =>
    coupons.filter(c => c.dynamic_id === dynamicId).length

  // Activas primero, luego próximas, luego expiradas; dentro de cada grupo,
  // las más recientes primero (dynamics ya llega ordenado así desde fetchDynamics).
  const getStatusGroup = (d: Dynamic): StatusGroupKey => {
    if (isDynamicActive(d)) return 'active'
    if (isDynamicUpcoming(d)) return 'upcoming'
    return 'expired'
  }
  const dynamicGroups: { key: StatusGroupKey; label: string; dot: string; items: Dynamic[] }[] = [
    { key: 'active', label: 'Activas', dot: 'bg-brand-verde', items: dynamics.filter(d => getStatusGroup(d) === 'active') },
    { key: 'upcoming', label: 'Próximas', dot: 'bg-brand-amarillo', items: dynamics.filter(d => getStatusGroup(d) === 'upcoming') },
    { key: 'expired', label: 'Expiradas', dot: 'bg-white/30', items: dynamics.filter(d => getStatusGroup(d) === 'expired') },
  ]
  const visibleDynamicGroups = dynamicGroups.filter(g =>
    (statusFilter === 'all' || statusFilter === g.key) && g.items.length > 0
  )
  const filterOptions: { key: 'all' | StatusGroupKey; label: string }[] = [
    { key: 'all', label: 'Todas' },
    ...dynamicGroups.map(g => ({ key: g.key, label: g.label })),
  ]
  const currentFilterLabel = filterOptions.find(o => o.key === statusFilter)?.label ?? 'Todas'

  const renderDynamicCard = (d: Dynamic) => {
    const badge = getStatusBadge(d)
    const stockLeft = d.physical_stock - d.physical_redeemed
    const stockPct = Math.max(0, (stockLeft / d.physical_stock) * 100)
    // De tickets: TICKETS en lugar de su palabra interna, que nunca se enseña (decisión 177 (4)).
    const tickets = esDeTickets(d)
    const conteo = deTickets.get(d.id)
    const nombre = tickets ? 'el entrenamiento de tickets' : d.keyword

    return (
      <div key={d.id} className="bg-white/5 border border-white/10 rounded-3xl p-5 flex flex-col gap-4">
        {/* Top row */}
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {tickets ? (
                <span className="flex items-center gap-1.5 font-heading text-brand-amarillo text-lg tracking-wider">
                  <ReceiptText className="w-4 h-4" aria-hidden="true" />TICKETS
                </span>
              ) : (
                <span className="font-heading text-brand-amarillo text-lg tracking-wider">
                  {d.keyword}
                </span>
              )}
              <span className={cn('flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded-full', badge.cls)}>
                <span className={cn('w-1.5 h-1.5 rounded-full', badge.dot)} />
                {badge.label}
              </span>
            </div>
            <p className="text-white/85 text-xs font-body mt-1">{d.prize_label}</p>
            {tickets && isSuperadmin && conteo && conteo.cupones !== null && (
              <p className="text-white text-xs font-body font-bold mt-1.5">
                {resumenDeConteo(conteo.cupones, conteo.impresas ?? 0, conteo.canjeadas ?? 0)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => openEdit(d)}
              aria-label={`Editar ${nombre}`}
              className="w-8 h-8 bg-white/10 rounded-xl flex items-center justify-center text-white/75 hover:text-white hover:bg-white/20 transition-all"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setDeleteTarget(d)}
              aria-label={`Eliminar ${nombre}`}
              className="w-8 h-8 bg-white/10 rounded-xl flex items-center justify-center text-white/75 hover:text-red-400 hover:bg-white/20 transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Stock bar */}
        <div>
          <div className="flex items-center justify-between text-xs font-body mb-1.5">
            <span className="text-white/80">Stock físico</span>
            <span className={cn('font-bold', stockLeft === 0 ? 'text-red-400' : 'text-white/80')}>
              {stockLeft}/{d.physical_stock} disponibles
            </span>
          </div>
          <div className="h-2 bg-white/10 rounded-full overflow-hidden">
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                stockLeft === 0 ? 'bg-red-500' : stockPct > 30 ? 'bg-brand-verde' : 'bg-brand-azul'
              )}
              style={{ width: `${stockPct}%` }}
            />
          </div>
        </div>

        {/* Dates + coupon count */}
        <div className="flex items-center gap-4 text-xs text-white/75 font-body flex-wrap">
          <span className="flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {formatDate(d.starts_at)}
            <ArrowRight className="w-3 h-3" />
            {formatDate(d.ends_at)}
          </span>
          <span className="ml-auto flex items-center gap-1 text-brand-amarillo/70">
            <QrCode className="w-3 h-3" />
            {getCouponCount(d.id)} cupones generados
          </span>
        </div>

        {/* «Ver palabras» (Story 5.4): solo el Superadmin */}
        {tickets && isSuperadmin && (
          <button
            type="button"
            onClick={() => abrirPalabras(d)}
            className="min-h-[44px] flex items-center justify-center gap-2 bg-white text-brand-sombra border-2 border-brand-sombra rounded-xl font-heading text-xs uppercase hover:bg-brand-papel transition-colors"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />Ver palabras
          </button>
        )}
      </div>
    )
  }

  const pendientes = pendientesConCupones(revision)

  const abrirDesdeRevision = (id: string) => {
    const d = dynamics.find(x => x.id === id)
    if (d) { openEdit(d); return }
    setListError('Ese entrenamiento ya no está en la lista. Recarga la página.')
  }

  const renderRevisionRow = (d: DinamicaEnRevision) => {
    const pendiente = d.estado === 'pendiente'
    const tickets = esDeTickets({ id: d.id, keyword: d.palabra })
    return (
      <button
        key={d.id}
        type="button"
        onClick={() => abrirDesdeRevision(d.id)}
        aria-label={`Revisar el premio de ${tickets ? 'el entrenamiento de tickets' : d.palabra}`}
        className="w-full text-left bg-white/5 border border-white/10 rounded-3xl p-5 flex items-start gap-3 hover:bg-white/10 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {tickets ? (
              <span className="flex items-center gap-1.5 font-heading text-brand-amarillo text-lg tracking-wider">
                <ReceiptText className="w-4 h-4" aria-hidden="true" />TICKETS
              </span>
            ) : (
              <span className="font-heading text-brand-amarillo text-lg tracking-wider">{d.palabra}</span>
            )}
            <span className={cn(
              'flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded-full',
              pendiente ? 'bg-brand-amarillo/15 text-brand-amarillo' : 'bg-brand-verde/15 text-brand-verde'
            )}>
              <span className={cn('w-1.5 h-1.5 rounded-full', pendiente ? 'bg-brand-amarillo' : 'bg-brand-verde')} />
              {pendiente ? 'Pendiente' : 'Revisada'}
            </span>
          </div>
          <p className="text-white/85 text-xs font-body mt-1">{textoDePremio(d.premio)}</p>
          <p className="text-white/75 text-xs font-body mt-1">
            {pendiente && d.cambiada_en
              ? d.cambiada_por
                ? `Cambió ${d.cambiada_por}, ${formatDate(d.cambiada_en)}`
                : `Cambió el ${formatDate(d.cambiada_en)}`
              : pendiente || !d.revisada_en
              ? `Termina el ${formatDate(d.termina)}`
              : d.revisada_por
                ? `Revisó ${d.revisada_por}, ${formatDate(d.revisada_en)}`
                : `Revisada el ${formatDate(d.revisada_en)}`}
          </p>
        </div>
        <div className="shrink-0 flex flex-col items-end gap-2">
          <span className={cn(
            'flex items-center gap-1 text-xs font-body',
            d.sin_canjear > 0 ? 'text-brand-amarillo/70' : 'text-white/60'
          )}>
            <QrCode className="w-3 h-3" />
            {textoSinCanjear(d.sin_canjear)}
          </span>
          <ChevronRight className="w-4 h-4 text-white/60" />
        </div>
      </button>
    )
  }

  return (
    <div className="min-h-screen bg-brand-azul flex flex-col">
      <AdminHeader title="Panel del equipo" />

      {/* Content */}
      <div className="flex-1 max-w-lg mx-auto w-full px-4 pt-20 pb-24 flex flex-col gap-6">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-heading text-white text-xl uppercase">Entrenamientos</h1>
            <p className="text-white/85 text-xs font-body mt-0.5">Palabras secretas y premios</p>
          </div>
          <button
            id="create-dynamic-btn"
            onClick={openCreate}
            className="flex items-center gap-1.5 bg-brand-amarillo text-brand-sombra font-heading text-xs uppercase tracking-wide px-4 py-2.5 rounded-xl border-2 border-brand-sombra shadow-sticker-white hover:shadow-sticker-lg hover:-translate-x-0.5 hover:-translate-y-0.5 active:shadow-none active:translate-x-1 active:translate-y-1 transition-all"
          >
            <Plus className="w-4 h-4" />Nueva
          </button>
        </div>

        {/* Revisión de premios (H-02, Story 5.2): solo el Superadmin */}
        {isSuperadmin && (
          <div className="bg-white/5 border border-white/10 rounded-3xl p-4 flex flex-col gap-3">
            <div>
              <h2 className="font-heading text-white text-sm uppercase">Premios para el control</h2>
              <p className="text-white/85 text-xs font-body mt-0.5" aria-live="polite">
                {revisionEstado === 'error'
                  ? `No se pudo leer la revisión: ${revisionError}`
                  : revisionEstado === 'cargando' && revision.length === 0
                    ? 'Revisando los entrenamientos…'
                    : pendientes === 0
                      ? 'Todos los entrenamientos con cupones sin canjear ya tienen su premio.'
                      : pendientes === 1
                        ? '1 entrenamiento con cupones sin canjear sigue pendiente.'
                        : `${pendientes} entrenamientos con cupones sin canjear siguen pendientes.`}
              </p>
              {revisionEstado === 'error' && (
                <button
                  type="button"
                  onClick={cargarRevision}
                  className="mt-1 font-body text-xs font-bold text-brand-amarillo underline"
                >
                  Reintentar
                </button>
              )}
            </div>
            <div role="radiogroup" aria-label="Vista" className="grid grid-cols-2 rounded-full border border-white/20 p-0.5">
              {([['entrenamientos', 'Entrenamientos'], ['revision', 'Revisión']] as const).map(([clave, nombre]) => (
                <button
                  key={clave}
                  type="button"
                  role="radio"
                  aria-checked={vista === clave}
                  onClick={() => setVista(clave)}
                  className={cn(
                    'rounded-full px-4 py-1.5 font-body text-xs font-bold transition-colors',
                    vista === clave ? 'bg-white text-brand-azul' : 'text-white/80 hover:text-white'
                  )}
                >
                  {nombre}
                </button>
              ))}
            </div>
          </div>
        )}

        {listError && (
          <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/20 rounded-2xl px-4 py-3">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <p className="text-xs text-red-300 font-body">{listError}</p>
          </div>
        )}

        {/* Dynamics list */}
        {isSuperadmin && vista === 'revision' ? (
          revision.length > 0 ? (
            <div className="flex flex-col gap-3">{revision.map(renderRevisionRow)}</div>
          ) : revisionEstado === 'listo' ? (
            <div className="text-center py-16 text-white/75">
              <Package className="w-12 h-12 mx-auto mb-3 opacity-40" />
              <p className="font-heading">Sin entrenamientos creados</p>
            </div>
          ) : revisionEstado === 'cargando' ? (
            <div className="flex flex-col gap-3">
              {[0, 1].map(i => (
                <div key={i} className="relative overflow-hidden bg-white/5 border border-white/10 rounded-3xl h-24">
                  <div className="absolute inset-0 shimmer opacity-20" />
                </div>
              ))}
            </div>
          ) : null
        ) : !dynamicsLoaded ? (
          <div className="flex flex-col gap-3">
            {[0, 1].map(i => (
              <div key={i} className="relative overflow-hidden bg-white/5 border border-white/10 rounded-3xl h-32">
                <div className="absolute inset-0 shimmer opacity-20" />
              </div>
            ))}
          </div>
        ) : dynamics.length === 0 ? (
          <div className="text-center py-16 text-white/75">
            <Package className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <p className="font-heading">Sin entrenamientos creados</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Status filter */}
            <div className="relative">
              <button
                type="button"
                id="status-filter"
                onClick={() => setFilterOpen(o => !o)}
                aria-haspopup="listbox"
                aria-expanded={filterOpen}
                className="field-input-dark flex items-center justify-between cursor-pointer"
              >
                <span>{currentFilterLabel}</span>
                <ChevronDown className={cn('w-4 h-4 text-white/60 transition-transform', filterOpen && 'rotate-180')} />
              </button>

              {filterOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setFilterOpen(false)} />
                  <div
                    role="listbox"
                    className="absolute left-0 right-0 mt-2 z-20 bg-brand-azul border-2 border-white/20 rounded-2xl shadow-sticker-sm overflow-hidden"
                  >
                    {filterOptions.map(option => (
                      <button
                        key={option.key}
                        type="button"
                        role="option"
                        aria-selected={statusFilter === option.key}
                        onClick={() => { setStatusFilter(option.key); setFilterOpen(false) }}
                        className={cn(
                          'w-full text-left px-4 py-2.5 text-sm font-body transition-colors',
                          statusFilter === option.key ? 'bg-white/15 text-white font-bold' : 'text-white/85 hover:bg-white/10'
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {visibleDynamicGroups.length === 0 ? (
              <div className="text-center py-16 text-white/75">
                <Package className="w-12 h-12 mx-auto mb-3 opacity-40" />
                <p className="font-heading">
                  {statusFilter === 'all'
                    ? 'Ninguna dinámica coincide con el filtro'
                    : `No hay dinámicas ${dynamicGroups.find(g => g.key === statusFilter)?.label.toLowerCase()}`}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {visibleDynamicGroups.map(group => (
                  <div key={group.key} className="flex flex-col gap-3">
                    <h2 className="flex items-center gap-2 font-heading text-xs uppercase tracking-wide text-white/70">
                      <span className={cn('w-1.5 h-1.5 rounded-full', group.dot)} />
                      {group.label}
                    </h2>
                    {group.items.map(renderDynamicCard)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal */}
      <Modal open={!!modal} onClose={() => setModal(null)} loading={saving} labelledBy="dynamic-modal-title">
        <div className="relative bg-brand-papel w-full max-w-lg rounded-3xl max-h-[85vh] overflow-y-auto animate-scale-in">
            {/* Modal header */}
            <div className="sticky top-0 bg-brand-papel border-b border-brand-sombra/10 px-5 py-4 flex items-center justify-between rounded-t-3xl">
              <h2 id="dynamic-modal-title" className="font-heading text-brand-sombra text-lg flex items-center gap-2">
                {modal === 'create' ? <Plus className="w-5 h-5 text-brand-azul" /> : <Pencil className="w-5 h-5 text-brand-azul" />}
                {modal === 'create' ? 'Nuevo entrenamiento' : 'Editar entrenamiento'}
              </h2>
              <button onClick={() => setModal(null)} aria-label="Cerrar" className="text-brand-gris hover:text-brand-sombra transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              {/* Cómo se gana el Cupón (Story 5.4): solo el Superadmin, solo al crear */}
              {modal === 'create' && isSuperadmin && (
                <div className="flex flex-col">
                  <span id="modo-cupon" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                    Cómo se gana el Cupón <span className="text-brand-azul">*</span>
                  </span>
                  <div className="inline-flex self-start rounded-full border border-brand-grisclaro bg-white p-0.5" role="radiogroup" aria-labelledby="modo-cupon">
                    {([['publica', 'Palabra pública'], ['tickets', 'Tickets']] as [ModoCupon, string][]).map(([modo, nombre]) => (
                      <button
                        key={modo}
                        type="button"
                        role="radio"
                        aria-checked={modoCupon === modo}
                        onClick={() => elegirModo(modo)}
                        className={cn(
                          'rounded-full px-4 py-1.5 font-body text-xs font-bold transition-colors',
                          modoCupon === modo ? 'bg-brand-sombra text-white' : 'text-brand-gris hover:text-brand-sombra'
                        )}
                      >
                        {nombre}
                      </button>
                    ))}
                  </div>
                  <p className="font-body text-xs text-brand-gris mt-1.5">{AYUDA_MODO[modoCupon]}</p>
                </div>
              )}

              {/* Al editar una de tickets: fijo, sin su palabra interna */}
              {editandoTickets && (
                <div className="flex flex-col">
                  <span className="font-heading text-brand-sombra text-xs mb-1.5 block">Cómo se gana el Cupón</span>
                  <span className="flex items-center gap-1.5 font-heading text-brand-sombra text-sm tracking-wider">
                    <ReceiptText className="w-4 h-4 text-brand-azul" aria-hidden="true" />Tickets
                  </span>
                  <p className="font-body text-xs text-brand-gris mt-1.5">{AYUDA_MODO.tickets}</p>
                </div>
              )}

              {/* Keyword */}
              {!creandoTickets && !editandoTickets && (
                <div>
                  <label htmlFor="dynamic-keyword" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                    Palabra secreta <span className="text-brand-azul">*</span>
                  </label>
                  <input
                    id="dynamic-keyword"
                    type="text"
                    value={form.keyword}
                    onChange={e => setForm(f => ({ ...f, keyword: e.target.value.toUpperCase() }))}
                    placeholder="Ej. LIMONADA"
                    className="field-input uppercase font-heading tracking-widest text-lg"
                    maxLength={30}
                  />
                </div>
              )}

              {/* Cupones y palabras de los tickets */}
              {creandoTickets && (
                <>
                  <div>
                    <label htmlFor="cupones-en-tickets" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                      Cupones en tickets <span className="text-brand-azul">*</span>
                    </label>
                    <input
                      id="cupones-en-tickets"
                      type="number"
                      inputMode="numeric"
                      min={CUPONES_MINIMO}
                      max={CUPONES_MAXIMO}
                      value={cuponesTexto}
                      onChange={e => cambiarCupones(e.target.value)}
                      className="field-input w-32"
                    />
                    <p className="font-body text-xs text-brand-gris mt-1.5">
                      Cada ticket premiado lleva su propia palabra, de un solo uso. Salen al azar en los cobros con ticket, repartidos hasta el fin del entrenamiento.
                    </p>
                  </div>

                  <div className="flex flex-col">
                    <span id="origen-palabras" className="font-heading text-brand-sombra text-xs mb-1.5 block">Palabras</span>
                    <div className="inline-flex self-start rounded-full border border-brand-grisclaro bg-white p-0.5" role="radiogroup" aria-labelledby="origen-palabras">
                      {([['generar', 'Generarlas'], ['pegar', 'Pegar las de producción']] as [OrigenPalabras, string][]).map(([origen, nombre]) => (
                        <button
                          key={origen}
                          type="button"
                          role="radio"
                          aria-checked={origenPalabras === origen}
                          onClick={() => { setOrigenPalabras(origen); setError('') }}
                          className={cn(
                            'rounded-full px-4 py-1.5 font-body text-xs font-bold transition-colors',
                            origenPalabras === origen ? 'bg-brand-sombra text-white' : 'text-brand-gris hover:text-brand-sombra'
                          )}
                        >
                          {nombre}
                        </button>
                      ))}
                    </div>
                    {origenPalabras === 'generar' ? (
                      <p className="font-body text-xs text-brand-gris mt-1.5">
                        Al crear el entrenamiento se generan {cuponesActuales ?? CUPONES_POR_OMISION} palabras como COMETA482. Solo tú las ves, y las puedes copiar.
                      </p>
                    ) : (
                      <>
                        <p className="font-body text-xs text-brand-gris mt-1.5">
                          Pega las {cuponesActuales ?? CUPONES_POR_OMISION} palabras que te dio heladosmados.com al crear este mismo entrenamiento, con las mismas fechas.
                        </p>
                        <label htmlFor="palabras-pegadas" className="font-heading text-brand-sombra text-xs mb-1.5 mt-3 block">
                          Palabras pegadas
                        </label>
                        <textarea
                          id="palabras-pegadas"
                          rows={5}
                          value={pegadasTexto}
                          onChange={e => { setPegadasTexto(e.target.value.toUpperCase()); setError('') }}
                          spellCheck={false}
                          autoComplete="off"
                          aria-describedby="palabras-pegadas-resumen"
                          className="field-input resize-none font-mono text-sm uppercase"
                        />
                        <p
                          id="palabras-pegadas-resumen"
                          aria-live="polite"
                          className={cn(
                            'flex items-start gap-1.5 font-body text-xs font-bold mt-1.5',
                            resumenPegado.listo ? 'text-brand-sombra' : 'text-red-600'
                          )}
                        >
                          {resumenPegado.listo
                            ? <Check className="w-4 h-4 text-brand-azul shrink-0" aria-hidden="true" />
                            : <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />}
                          {resumenPegado.texto}
                        </p>
                      </>
                    )}
                  </div>
                </>
              )}

              {/* Prize label */}
              <div>
                <label className="font-heading text-brand-sombra text-xs mb-1.5 block">
                  Premio / descripción <span className="text-brand-azul">*</span>
                </label>
                <input
                  type="text"
                  value={form.prize_label}
                  onChange={e => setForm(f => ({ ...f, prize_label: e.target.value }))}
                  placeholder="Paleta de limón gratis"
                  className="field-input"
                />
              </div>

              {/* Premio para el control (Story 5.1): solo el Superadmin */}
              {premioEstado !== 'inactivo' && (
                <fieldset className="flex flex-col gap-3 rounded-2xl border border-brand-sombra/10 bg-white p-4">
                  <legend className="font-heading text-brand-sombra text-xs px-1">
                    Premio para el control <span className="text-brand-azul">*</span>
                  </legend>
                  <p className="font-body text-xs text-brand-gris -mt-1">
                    Lo que se entrega en tienda. Los clientes siguen viendo la descripción de arriba.
                  </p>

                  {premioEstado === 'cargando' && (
                    <p className="flex items-center gap-2 font-body text-xs text-brand-gris">
                      <Loader2 className="w-4 h-4 animate-spin" /> Cargando el catálogo…
                    </p>
                  )}

                  {premioEstado === 'error' && (
                    <div className="flex flex-col gap-2">
                      <p className="font-body text-xs text-red-600">
                        No se pudo cargar el premio: {premioError} El entrenamiento se guarda sin cambiar su premio; si cambias algo, su revisión queda pendiente.
                      </p>
                      <button
                        type="button"
                        onClick={() => cargarPremio(modal === 'edit' && editTarget ? editTarget.id : null)}
                        className="self-start font-body text-xs font-bold text-brand-azul underline"
                      >
                        Reintentar
                      </button>
                    </div>
                  )}

                  {premioEstado === 'listo' && (
                    <>
                      {/* Story 5.3: alguien cambió el entrenamiento después de revisarlo */}
                      {premioGuardado && !premioGuardado.revisada && (
                        <p className="font-body text-xs font-bold text-brand-sombra">
                          Pendiente de revisar: el entrenamiento cambió después de su revisión. Al guardar, el premio queda revisado.
                        </p>
                      )}
                      <div className="inline-flex self-start rounded-full border border-brand-grisclaro bg-white p-0.5" role="radiogroup" aria-label="Tipo de premio">
                        {([['helado', 'Helado'], ['otro', 'Otro']] as [TipoPremio, string][]).map(([tipo, nombre]) => (
                          <button
                            key={tipo}
                            type="button"
                            role="radio"
                            aria-checked={premio.tipo === tipo}
                            onClick={() => cambiarPremio({ tipo })}
                            className={cn(
                              'rounded-full px-4 py-1.5 font-body text-xs font-bold transition-colors',
                              premio.tipo === tipo ? 'bg-brand-sombra text-white' : 'text-brand-gris hover:text-brand-sombra'
                            )}
                          >
                            {nombre}
                          </button>
                        ))}
                      </div>

                      {premio.tipo === 'helado' && (
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="premio-presentacion" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                              Presentación
                            </label>
                            <select
                              id="premio-presentacion"
                              value={premio.presentacion}
                              onChange={e => cambiarPremio({ presentacion: e.target.value })}
                              className="field-input"
                            >
                              <option value="">Elige</option>
                              {premioOpciones.presentaciones.map(o => (
                                <option key={o.clave} value={o.clave}>{o.nombre}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor="premio-sabor" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                              Sabor
                            </label>
                            <select
                              id="premio-sabor"
                              value={premio.sabor}
                              onChange={e => cambiarPremio({ sabor: e.target.value })}
                              className="field-input"
                            >
                              <option value="">Elige</option>
                              <option value={A_ELEGIR}>A elegir (el cliente escoge)</option>
                              {premioOpciones.sabores.map(o => (
                                <option key={o.slug} value={o.slug}>{o.nombre}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}

                      {premio.tipo === 'otro' && (
                        <div>
                          <label htmlFor="premio-costo" className="font-heading text-brand-sombra text-xs mb-1.5 block">
                            Costo en pesos
                          </label>
                          <input
                            id="premio-costo"
                            type="text"
                            inputMode="decimal"
                            value={premio.costo}
                            onChange={e => cambiarPremio({ costo: e.target.value })}
                            placeholder="0.00"
                            className="field-input"
                          />
                        </div>
                      )}
                    </>
                  )}
                </fieldset>
              )}

              {/* Stock */}
              <div>
                <label className="font-heading text-brand-sombra text-xs mb-1.5 block">
                  Stock físico (premios disponibles en mostrador)
                </label>
                <input
                  type="number"
                  min={1}
                  value={form.physical_stock}
                  onChange={e => {
                    setStockTocado(true)
                    setForm(f => ({ ...f, physical_stock: e.target.value === '' ? '' : Number(e.target.value) }))
                  }}
                  className="field-input"
                />
              </div>

              {/* Dates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-heading text-brand-sombra text-xs mb-1.5 block">
                    Inicio <span className="text-brand-azul">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.starts_at}
                    onChange={e => {
                      const value = e.target.value
                      setForm(f => ({ ...f, starts_at: value }))
                      setAviso('')
                      if (modal === 'create' && value.slice(0, 10) < toDatetimeLocalValue(new Date()).slice(0, 10)) {
                        setError('La fecha de inicio no puede ser anterior a hoy')
                      } else {
                        setError('')
                      }
                    }}
                    min={modal === 'create' ? `${toDatetimeLocalValue(new Date()).slice(0, 10)}T00:00` : undefined}
                    className="field-input text-sm"
                  />
                </div>
                <div>
                  <label className="font-heading text-brand-sombra text-xs mb-1.5 block">
                    Fin <span className="text-brand-azul">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.ends_at}
                    onChange={e => { setForm(f => ({ ...f, ends_at: e.target.value })); setAviso('') }}
                    className="field-input text-sm"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-600 font-body">{error}</p>
                </div>
              )}

              {aviso && (
                <div role="alert" className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-600 font-body">
                    {aviso} Si es lo que quieres, toca otra vez el botón.
                  </p>
                </div>
              )}

              <button
                id="save-dynamic-btn"
                onClick={handleSave}
                disabled={saving || faltaPegar}
                className="btn-fresa mt-2"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronRight className="w-4 h-4" />}
                {saving
                  ? 'Guardando...'
                  : modal === 'create' ? 'Crear entrenamiento' : aviso ? 'Guardar de todos modos' : 'Guardar cambios'}
              </button>
            </div>
        </div>
      </Modal>

      {/* Palabras de los tickets (Story 5.4): solo el Superadmin */}
      <Modal open={!!vistaPalabras} onClose={cerrarPalabras} labelledBy="palabras-modal-title">
        {vistaPalabras && (
          <div className="relative bg-brand-papel w-full max-w-lg rounded-3xl max-h-[85vh] overflow-y-auto animate-scale-in">
            <div className="sticky top-0 bg-brand-papel border-b border-brand-sombra/10 px-5 py-4 flex items-center justify-between rounded-t-3xl">
              <h2 id="palabras-modal-title" className="font-heading text-brand-sombra text-lg flex items-center gap-2">
                <ReceiptText className="w-5 h-5 text-brand-azul" aria-hidden="true" />Palabras de los tickets
              </h2>
              <button onClick={cerrarPalabras} aria-label="Cerrar" className="text-brand-gris hover:text-brand-sombra transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              <div>
                <p className="font-subheading text-brand-sombra text-base">{vistaPalabras.dynamic.prize_label}</p>
                <p className="font-body text-xs text-brand-gris mt-0.5">
                  {formatDate(vistaPalabras.dynamic.starts_at)} → {formatDate(vistaPalabras.dynamic.ends_at)}
                </p>
              </div>

              {vistaPalabras.estado === 'cargando' && (
                <p className="flex items-center gap-2 font-body text-xs text-brand-gris">
                  <Loader2 className="w-4 h-4 animate-spin" /> Cargando las palabras…
                </p>
              )}

              {vistaPalabras.estado === 'error' && (
                <div className="flex flex-col gap-2">
                  <p className="font-body text-xs text-red-600">No se pudieron leer las palabras: {vistaPalabras.error}</p>
                  <button
                    type="button"
                    onClick={() => abrirPalabras(vistaPalabras.dynamic)}
                    className="self-start font-body text-xs font-bold text-brand-azul underline"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {vistaPalabras.estado === 'listo' && (
                <>
                  <p className="font-body text-sm font-bold text-brand-sombra">{resumenDePalabras(vistaPalabras.palabras)}</p>
                  <ul className="bg-white border border-brand-sombra/10 rounded-2xl overflow-hidden">
                    {vistaPalabras.palabras.map(p => (
                      <li key={p.palabra} className="flex items-center justify-between gap-2 min-h-[44px] px-3 border-b border-brand-grisclaro/50 last:border-0">
                        <span className="font-mono text-base font-bold tracking-wide text-brand-sombra">{p.palabra}</span>
                        <span className={cn('rounded-full px-2.5 py-0.5 font-body text-xs font-bold whitespace-nowrap', ESTADO_DE_PALABRA[p.estado].cls)}>
                          {p.estado === 'impresa' && p.impresa_en
                            ? `${ESTADO_DE_PALABRA.impresa.texto} · ${formatDia(p.impresa_en)}`
                            : ESTADO_DE_PALABRA[p.estado].texto}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {vistaPalabras.palabras.length > 0 && (
                    <button type="button" onClick={() => copiarPalabras(vistaPalabras.palabras)} className="btn-fresa">
                      {copiado === 'si' ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                      {copiado === 'si' ? 'Copiadas' : `Copiar las ${vistaPalabras.palabras.length}`}
                    </button>
                  )}
                  {copiado === 'error' && (
                    <p role="alert" className="font-body text-xs text-red-600">
                      No se pudieron copiar: selecciónalas en la lista y cópialas a mano.
                    </p>
                  )}
                  <p className="font-body text-xs text-brand-gris">
                    Para que salgan en los tickets: en pruebas.heladosmados.com crea este mismo entrenamiento (mismas fechas), elige Tickets › Pegar las de producción y pégalas. Solo el Superadmin ve esta lista; vuelve a ella con «Ver palabras» en la tarjeta del entrenamiento.
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Delete confirmation modal */}
      <ConfirmDialog
        open={!!deleteTarget}
        tone="danger"
        icon={<Trash2 className="w-6 h-6 text-red-500" />}
        title="¿Eliminar esta dinámica?"
        description={deleteTarget && (
          <>
            Vas a eliminar <span className="font-bold text-brand-azul">{palabraVisible(deleteTarget.keyword, esDeTickets(deleteTarget))}</span>
            {isDynamicActive(deleteTarget) && ' — esta dinámica está activa ahora mismo'}. Esta acción no se puede deshacer.
          </>
        )}
        confirmLabel="Eliminar"
        confirmId="confirm-delete-btn"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
