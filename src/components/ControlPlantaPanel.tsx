import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { CatalogoMaterial, EtapaPlanta, MovimientoPlanta } from '../types';
import { ETAPAS_PLANTA, materialAplicaEnEtapa, nombreEtapaPlanta } from '../lib/controlPlanta';
import { formatWeight, parseWeight } from '../lib/weight';
import { Icon } from './ui/Icon';

interface ControlPlantaPanelProps {
  /** Materiales del catálogo (el material interno Soplado ya debe venir excluido). */
  materiales: CatalogoMaterial[];
  /** Fecha inicial del registro. */
  fecha: string;
  /** Si es verdadero, el usuario puede escoger cualquier fecha (admin). */
  fechaEditable: boolean;
  usuarioId: string | null;
  /** Se ejecuta después de crear, corregir o eliminar un movimiento. */
  onCambio?: (movimiento: MovimientoPlanta | null) => void;
  onMensaje: (tipo: 'success' | 'error', mensaje: string) => void;
  /** Etapas que este usuario puede registrar. Con una sola, la etapa queda fija. Por defecto: todas. */
  etapas?: EtapaPlanta[];
  /** Pantalla dedicada (encargado): siempre abierta, sin botón Mostrar/Ocultar. */
  pantallaCompleta?: boolean;
}

export function ControlPlantaPanel({ materiales, fecha: fechaInicial, fechaEditable, usuarioId, onCambio, onMensaje, etapas: etapasPermitidas, pantallaCompleta = false }: ControlPlantaPanelProps) {
  // Se memoriza por contenido (no por referencia) para no recargar en cada render.
  const claveEtapas = etapasPermitidas?.join(',') ?? '';
  const etapasVisibles = useMemo(
    () => ETAPAS_PLANTA.filter((item) => !claveEtapas || claveEtapas.split(',').includes(item.key)),
    [claveEtapas]
  );
  const etapaFija = etapasVisibles.length === 1 ? etapasVisibles[0] : null;
  const [fecha, setFecha] = useState(fechaInicial);
  const [etapa, setEtapa] = useState<EtapaPlanta>(etapasVisibles[0]?.key ?? 'recepcion');
  const [material, setMaterial] = useState('');
  const [peso, setPeso] = useState('');
  const [observacion, setObservacion] = useState('');
  const [movimientos, setMovimientos] = useState<MovimientoPlanta[]>([]);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [tablaDisponible, setTablaDisponible] = useState(true);
  const [expandido, setExpandido] = useState(pantallaCompleta);

  useEffect(() => {
    if (!etapasVisibles.some((item) => item.key === etapa)) setEtapa(etapasVisibles[0]?.key ?? 'recepcion');
  }, [etapa, etapasVisibles]);

  useEffect(() => { setFecha(fechaInicial); }, [fechaInicial]);

  // Peletizado y extrusión solo admiten materiales que continúan el ciclo (Termo se vende al aglutinarse).
  const materialesEtapa = useMemo(
    () => materiales.filter((item) => materialAplicaEnEtapa(item, etapa)),
    [etapa, materiales]
  );

  useEffect(() => {
    if (!materialesEtapa.some((item) => item.codigo === material)) setMaterial(materialesEtapa[0]?.codigo ?? '');
  }, [material, materialesEtapa]);

  useEffect(() => {
    if (!fecha) return;
    let cancelado = false;
    setCargando(true);
    supabase
      .from('movimientos_planta')
      .select('*')
      .eq('fecha', fecha)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error) {
          setTablaDisponible(false);
          setMovimientos([]);
        } else {
          setTablaDisponible(true);
          const permitidas = new Set(etapasVisibles.map((item) => item.key));
          const items = ((data as MovimientoPlanta[]) ?? []).filter((item) => permitidas.has(item.etapa));
          setMovimientos(items);
          setEditValues(Object.fromEntries(items.map((item) => [item.id, String(item.peso_kg)])));
        }
        setCargando(false);
      });
    return () => { cancelado = true; };
  }, [fecha, etapasVisibles]);

  const nombresMaterial = useMemo(
    () => Object.fromEntries(materiales.map((item) => [item.codigo, item.nombre])) as Record<string, string>,
    [materiales]
  );

  const totalesPorEtapa = useMemo(
    () => etapasVisibles.map((item) => ({
      ...item,
      total: movimientos.filter((movimiento) => movimiento.etapa === item.key).reduce((sum, movimiento) => sum + Number(movimiento.peso_kg), 0)
    })),
    [movimientos]
  );

  async function handleGuardar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kilos = parseWeight(peso);
    if (kilos === null || kilos <= 0) {
      onMensaje('error', 'Ingresa un peso mayor que cero y con máximo dos decimales.');
      return;
    }
    if (!material) {
      onMensaje('error', 'Selecciona un material.');
      return;
    }
    setGuardando(true);
    const { data, error } = await supabase
      .from('movimientos_planta')
      .insert({ fecha, etapa, material, peso_kg: kilos, observacion: observacion.trim() || null, creado_por: usuarioId })
      .select()
      .single();
    setGuardando(false);
    if (error || !data) {
      onMensaje('error', `No se pudo registrar: ${error?.message ?? 'error desconocido'}`);
      return;
    }
    const nuevo = data as MovimientoPlanta;
    setMovimientos((actual) => [nuevo, ...actual]);
    setEditValues((actual) => ({ ...actual, [nuevo.id]: String(nuevo.peso_kg) }));
    setPeso('');
    setObservacion('');
    onMensaje('success', `${nombreEtapaPlanta(etapa)}: ${formatWeight(kilos)} kg de ${nombresMaterial[material] ?? material} registrados.`);
    onCambio?.(nuevo);
  }

  async function handleCorregir(movimiento: MovimientoPlanta) {
    const kilos = parseWeight(editValues[movimiento.id] ?? '');
    if (kilos === null || kilos <= 0) {
      onMensaje('error', 'El peso debe ser mayor que cero y tener máximo dos decimales.');
      return;
    }
    setGuardando(true);
    const { data, error } = await supabase
      .from('movimientos_planta')
      .update({ peso_kg: kilos })
      .eq('id', movimiento.id)
      .select()
      .single();
    setGuardando(false);
    if (error || !data) {
      onMensaje('error', `No se pudo corregir: ${error?.message ?? 'error desconocido'}`);
      return;
    }
    const actualizado = data as MovimientoPlanta;
    setMovimientos((actual) => actual.map((item) => item.id === actualizado.id ? actualizado : item));
    onMensaje('success', 'Movimiento corregido.');
    onCambio?.(actualizado);
  }

  async function handleEliminar(movimiento: MovimientoPlanta) {
    if (!window.confirm(`¿Eliminar ${formatWeight(Number(movimiento.peso_kg))} kg de ${nombreEtapaPlanta(movimiento.etapa)}? Esta acción no se puede deshacer.`)) return;
    setGuardando(true);
    const { error } = await supabase.from('movimientos_planta').delete().eq('id', movimiento.id);
    setGuardando(false);
    if (error) {
      onMensaje('error', `No se pudo eliminar: ${error.message}`);
      return;
    }
    setMovimientos((actual) => actual.filter((item) => item.id !== movimiento.id));
    onMensaje('success', 'Movimiento eliminado.');
    onCambio?.(null);
  }

  if (!tablaDisponible) {
    return (
      <div className="card p-5 sm:p-6">
        <h3 className="text-xl font-semibold text-white">Control de planta</h3>
        <p className="mt-2 text-sm text-amber-300">
          La tabla de movimientos de planta no está disponible. Aplica la migración
          <code className="mx-1 rounded bg-slate-800 px-1">20261128120000_movimientos_planta.sql</code>
          en Supabase.
        </p>
      </div>
    );
  }

  return (
    <section className="card min-w-0 overflow-hidden">
      <div className="border-b border-slate-800 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">{etapaFija ? 'Control de planta' : 'Ciclo completo'}</p>
            <h3 className="mt-1 text-xl font-semibold text-white">{etapaFija ? etapaFija.label : 'Control de planta: camión, peletizado y extrusión'}</h3>
            <p className="mt-1 text-sm text-slate-400">
              Estos kilos no afectan la nómina; se usan para comparar el material en todo el ciclo.
              {!fechaEditable && ' Solo puedes registrar y corregir movimientos del día de hoy.'}
            </p>
          </div>
          {!pantallaCompleta && (
            <button type="button" className="btn-secondary" aria-expanded={expandido} onClick={() => setExpandido((valor) => !valor)}>
              <Icon name="chevronRight" className={`h-4 w-4 transition-transform ${expandido ? 'rotate-90' : ''}`} />
              {expandido ? 'Ocultar' : 'Mostrar'}
            </button>
          )}
        </div>
        <div className={`mt-4 grid gap-3 ${etapasVisibles.length > 1 ? 'sm:grid-cols-3' : ''}`}>
          {totalesPorEtapa.map((item) => (
            <div key={item.key} className="rounded-xl bg-slate-950/60 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{etapaFija ? `Total ${item.label.toLowerCase()} del día` : item.label}</p>
              <p className="mt-1 text-xl font-bold text-white">{formatWeight(item.total)} <span className="text-xs font-medium text-slate-500">kg</span></p>
            </div>
          ))}
        </div>
      </div>

      {expandido && <div className={`grid gap-6 p-5 sm:p-6 ${pantallaCompleta ? 'lg:grid-cols-[minmax(0,1fr)_minmax(320px,1fr)]' : '2xl:grid-cols-[minmax(0,1fr)_minmax(320px,1fr)]'}`}>
        <form onSubmit={handleGuardar} className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm text-slate-300">Fecha</span>
            <input type="date" value={fecha} onChange={(event) => setFecha(event.target.value)} disabled={!fechaEditable} className="field text-base" required />
          </label>
          {!etapaFija && (
            <label className="space-y-2">
              <span className="text-sm text-slate-300">Etapa</span>
              <select value={etapa} onChange={(event) => setEtapa(event.target.value as EtapaPlanta)} className="field text-base">
                {etapasVisibles.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-2">
            <span className="text-sm text-slate-300">Material</span>
            <select value={material} onChange={(event) => setMaterial(event.target.value)} className="field text-base">
              {materialesEtapa.map((item) => <option key={item.codigo} value={item.codigo}>{item.nombre}</option>)}
            </select>
            {etapa !== 'recepcion' && materialesEtapa.length < materiales.length && (
              <span className="block text-xs text-slate-500">
                No aparecen {materiales.filter((item) => !materialAplicaEnEtapa(item, etapa)).map((item) => item.nombre).join(', ')}: se venden como materia prima después del aglutinado.
              </span>
            )}
          </label>
          <label className="space-y-2">
            <span className="text-sm text-slate-300">Peso (kg)</span>
            <input type="number" min="0.01" step="0.01" inputMode="decimal" value={peso} onChange={(event) => setPeso(event.target.value)} className="field text-lg font-semibold" required />
          </label>
          <label className="space-y-2 sm:col-span-2">
            <span className="text-sm text-slate-300">Observación (opcional)</span>
            <input type="text" maxLength={200} value={observacion} onChange={(event) => setObservacion(event.target.value)} className="field text-base" placeholder="Ej.: placa del camión, remisión, lote…" />
          </label>
          <button type="submit" disabled={guardando || !material} className="btn-primary sm:col-span-2">
            <Icon name="plus" className="h-4 w-4" /> {guardando ? 'Guardando…' : etapaFija ? `Registrar ${etapaFija.label.toLowerCase()}` : 'Registrar movimiento'}
          </button>
        </form>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h4 className="font-semibold text-white">Movimientos del {fecha}</h4>
            <span className="badge-success">{movimientos.length}</span>
          </div>
          <div className="max-h-[380px] space-y-2 overflow-y-auto">
            {cargando ? (
              <p className="py-8 text-center text-sm text-slate-500">Cargando…</p>
            ) : movimientos.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No hay movimientos para esta fecha.</p>
            ) : movimientos.map((movimiento) => (
              <div key={movimiento.id} className="rounded-xl bg-slate-950/50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-200">{nombreEtapaPlanta(movimiento.etapa)}</p>
                    <p className="text-xs text-slate-500">{nombresMaterial[movimiento.material] ?? movimiento.material}{movimiento.observacion ? ` · ${movimiento.observacion}` : ''}</p>
                  </div>
                  <p className="whitespace-nowrap font-bold text-white">{formatWeight(Number(movimiento.peso_kg))} <span className="text-xs font-normal text-slate-500">kg</span></p>
                </div>
                <div className="mt-2 flex flex-nowrap items-center gap-2">
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={editValues[movimiento.id] ?? ''}
                    onChange={(event) => setEditValues((actual) => ({ ...actual, [movimiento.id]: event.target.value }))}
                    className="field min-w-0 flex-1 py-2 text-base"
                    aria-label="Corregir peso"
                  />
                  <button type="button" onClick={() => void handleCorregir(movimiento)} disabled={guardando} className="btn-secondary btn-sm">Corregir</button>
                  <button type="button" onClick={() => void handleEliminar(movimiento)} disabled={guardando} className="btn-danger btn-sm">Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>}
    </section>
  );
}
