import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { formatLocalDate } from '../lib/dateUtils';
import { AppHeader } from '../components/AppHeader';
import { CatalogoMaterial, CatalogoProceso, Empleado, Material, Proceso, RegistroDiario } from '../types';
import { useAuth } from '../hooks/useAuth';
import { Icon } from '../components/ui/Icon';
import { LoadingScreen } from '../components/ui/LoadingScreen';
import { Toast } from '../components/ui/Toast';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { empleadoTieneEtapa, esProcesoPicado, etapaDelProceso, procesosPrincipalesEmpleado } from '../lib/productionFlow';
import { formatWeight, parseWeight } from '../lib/weight';
import { ControlPlantaPanel } from '../components/ControlPlantaPanel';

type EmpleadoRow = Omit<Empleado, 'procesos_asignados'> & {
  empleado_procesos?: Array<{ proceso: Proceso }>;
};

function normalizeEmpleado(row: EmpleadoRow): Empleado {
  const asignados = row.empleado_procesos?.map((item) => item.proceso) ?? [];
  return {
    ...row,
    procesos_asignados: asignados.length ? asignados : [row.proceso_habitual]
  };
}

function esMaterialSoplado(material: CatalogoMaterial) {
  const nombre = material.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const codigo = material.codigo.trim().toLowerCase();
  return nombre === 'soplado' || codigo === 'soplado';
}

/** Material real al que pertenece un ajuste de soplado. */
function materialDelSoplado(ajuste: RegistroDiario) {
  return ajuste.material_referencia ?? ajuste.material;
}

type Vista = 'menu' | 'picado' | 'lavado' | 'camion' | 'peletizado';

const OPCIONES_MENU: Array<{ vista: Exclude<Vista, 'menu'>; titulo: string; descripcion: string; icono: 'scissors' | 'droplet' | 'truck' | 'layers' }> = [
  { vista: 'picado', titulo: 'Picado', descripcion: 'Kilos picados por empleado', icono: 'scissors' },
  { vista: 'lavado', titulo: 'Lavado y aglutinado', descripcion: 'Aglutinador, lavador y soplado según el material', icono: 'droplet' },
  { vista: 'camion', titulo: 'Camión', descripcion: 'Kilos descargados del camión', icono: 'truck' },
  { vista: 'peletizado', titulo: 'Peletizado', descripcion: 'Kilos peletizados en el día', icono: 'layers' }
];

export function CargaDiariaPage() {
  const { profile, loading, signOut, user } = useAuth();
  const navigate = useNavigate();
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [catalogoProcesos, setCatalogoProcesos] = useState<CatalogoProceso[]>([]);
  const [catalogoMateriales, setCatalogoMateriales] = useState<CatalogoMaterial[]>([]);
  const [fecha] = useState(formatLocalDate(new Date()));
  const [empleadoId, setEmpleadoId] = useState('');
  const [proceso, setProceso] = useState<Proceso>('Picador');
  const [material, setMaterial] = useState<Material>('Poli');
  const [empleadoPareadoId, setEmpleadoPareadoId] = useState('');
  const [valor, setValor] = useState('');
  const [sopladoKg, setSopladoKg] = useState('0');
  const [ajustesSoplado, setAjustesSoplado] = useState<RegistroDiario[]>([]);
  const [savingSoplado, setSavingSoplado] = useState(false);
  /** Valores de corrección del soplado, por material de referencia. */
  const [sopladoEdit, setSopladoEdit] = useState<Record<string, string>>({});
  const [registros, setRegistros] = useState<RegistroDiario[]>([]);
  const [editingRegistroId, setEditingRegistroId] = useState<string | null>(null);
  const [editPesoDraft, setEditPesoDraft] = useState('');
  const [editMaterialDraft, setEditMaterialDraft] = useState<Material>('');
  const [savingRegistroId, setSavingRegistroId] = useState('');
  const [confirmDeleteRegistro, setConfirmDeleteRegistro] = useState<RegistroDiario | null>(null);
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [vista, setVista] = useState<Vista>('menu');

  useEffect(() => {
    supabase.from('procesos').select('nombre,paga_por_kilo').order('nombre').then(({ data }) => data && setCatalogoProcesos(data as CatalogoProceso[]));
    supabase.from('materiales').select('*').order('nombre').then(({ data }) => setCatalogoMateriales((data as CatalogoMaterial[]) ?? []));
    supabase
      .from('empleados')
      .select('*, empleado_procesos(proceso)')
      .eq('activo', true)
      .order('nombre', { ascending: true })
      .then(({ data }) => {
        if (data) {
          setEmpleados((data as EmpleadoRow[]).map(normalizeEmpleado));
        }
      });
  }, []);

  useEffect(() => {
    if (!empleadoId || !fecha) {
      setRegistros([]);
      return;
    }
    supabase
      .from('registros_diarios')
      .select('*')
      .eq('empleado_id', empleadoId)
      .eq('fecha', fecha)
      .then(({ data }) => {
        setRegistros((data as RegistroDiario[]) ?? []);
      });
  }, [empleadoId, fecha]);

  useEffect(() => {
    supabase
      .from('registros_diarios')
      .select('*')
      .eq('fecha', fecha)
      .eq('es_ajuste_soplado', true)
      .order('proceso')
      .then(({ data }) => {
        const ajustes = (data as RegistroDiario[]) ?? [];
        setAjustesSoplado(ajustes);
        setSopladoKg('0');
        setSopladoEdit(Object.fromEntries(ajustes.map((ajuste) => [materialDelSoplado(ajuste), Math.abs(ajuste.peso_kg ?? 0).toString()])));
      });
  }, [fecha]);

  const totalKilos = useMemo(
    () => registros.reduce((sum, item) => sum + (item.peso_kg ?? 0), 0),
    [registros]
  );
  const registrosProduccion = useMemo(
    () => registros.filter((item) => !item.es_ajuste_soplado),
    [registros]
  );

  const procesos = useMemo(() => catalogoProcesos.filter((item) => item.paga_por_kilo).map((item) => item.nombre), [catalogoProcesos]);
  const materialDisplayNames = useMemo(
    () => Object.fromEntries(catalogoMateriales.map((item) => [item.codigo, item.nombre])) as Record<string, string>,
    [catalogoMateriales]
  );

  /** Proceso de nómina que corresponde a la pantalla: Picado o Aglutinado (el lavador se asigna como pareja). */
  const procesoEsDeLaVista = useMemo(
    () => (item: string) => procesos.includes(item) && (vista === 'picado' ? esProcesoPicado(item) : vista === 'lavado' && etapaDelProceso(item) === 'aglutinado'),
    [procesos, vista]
  );
  /** Empleados que pueden registrar en la pantalla actual. */
  const empleadosVista = useMemo(
    () => empleados.filter((empleado) => procesosPrincipalesEmpleado(empleado).some(procesoEsDeLaVista)),
    [empleados, procesoEsDeLaVista]
  );
  const procesosDisponibles = useMemo(
    () => {
      const empleado = empleadosVista.find((item) => item.id === empleadoId);
      return empleado ? procesosPrincipalesEmpleado(empleado).filter(procesoEsDeLaVista) : [];
    },
    [empleadoId, empleadosVista, procesoEsDeLaVista]
  );

  // Al cambiar de pantalla se selecciona el primer empleado válido y su proceso.
  useEffect(() => {
    if (vista !== 'picado' && vista !== 'lavado') return;
    if (!empleadosVista.some((empleado) => empleado.id === empleadoId)) setEmpleadoId(empleadosVista[0]?.id ?? '');
  }, [empleadoId, empleadosVista, vista]);
  useEffect(() => {
    if (!procesosDisponibles.includes(proceso)) setProceso(procesosDisponibles[0] ?? '');
  }, [proceso, procesosDisponibles]);

  function abrirVista(destino: Vista) {
    setVista(destino);
    setValor('');
    setErrorMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const etapaActual = etapaDelProceso(proceso);
  const materialSeleccionado = useMemo(
    () => catalogoMateriales.find((item) => item.codigo === material),
    [catalogoMateriales, material]
  );
  const codigoSoplado = useMemo(
    () => catalogoMateriales.find(esMaterialSoplado)?.codigo ?? '',
    [catalogoMateriales]
  );
  const materialesDisponibles = useMemo(() => catalogoMateriales.filter((item) => {
    if (esMaterialSoplado(item)) return false;
    if (etapaActual === 'lavado') return item.requiere_lavado;
    if (etapaActual === 'aglutinado') return item.requiere_aglutinado;
    return true;
  }), [catalogoMateriales, etapaActual]);
  const requiereRegistroPareado = Boolean(
    etapaActual
    && materialSeleccionado?.requiere_lavado
    && materialSeleccionado?.requiere_aglutinado
  );
  const etapaPareada = etapaActual === 'lavado' ? 'aglutinado' : etapaActual === 'aglutinado' ? 'lavado' : null;
  const procesoPareado = useMemo(
    () => catalogoProcesos.find((item) => etapaDelProceso(item.nombre) === etapaPareada)?.nombre ?? '',
    [catalogoProcesos, etapaPareada]
  );
  const empleadosPareados = useMemo(
    () => empleados.filter((empleado) => empleado.id !== empleadoId && empleadoTieneEtapa(empleado, 'lavado')),
    [empleadoId, empleados]
  );
  // El soplado es único por día y por material: Policolor y Mono pueden tener cada uno el suyo.
  const ajusteSopladoRegistrado = ajustesSoplado.some((ajuste) => materialDelSoplado(ajuste) === material);
  /** Un soplado por material (los registros del lavador y del aglutinador comparten el mismo valor). */
  const sopladosDelDia = useMemo(() => {
    const porMaterial = new Map<string, RegistroDiario>();
    ajustesSoplado.forEach((ajuste) => {
      if (!porMaterial.has(materialDelSoplado(ajuste))) porMaterial.set(materialDelSoplado(ajuste), ajuste);
    });
    return Array.from(porMaterial.entries()).map(([materialRef, ajuste]) => ({ material: materialRef, kilos: Math.abs(ajuste.peso_kg ?? 0) }));
  }, [ajustesSoplado]);
  const materialesControlPlanta = useMemo(
    () => catalogoMateriales.filter((item) => !esMaterialSoplado(item)),
    [catalogoMateriales]
  );

  useEffect(() => {
    const codigosDisponibles = materialesDisponibles.map((item) => item.codigo);
    if (codigosDisponibles.length && !codigosDisponibles.includes(material)) {
      setMaterial(codigosDisponibles[0]);
    }
  }, [material, materialesDisponibles]);

  useEffect(() => {
    if (!requiereRegistroPareado) {
      setEmpleadoPareadoId('');
      return;
    }
    setEmpleadoPareadoId(empleadosPareados[0]?.id ?? '');
  }, [empleadoId, empleadosPareados, requiereRegistroPareado]);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!empleadoId || !valor) return;
    if (requiereRegistroPareado && (!procesoPareado || !empleadoPareadoId)) {
      setErrorMessage(`Asigna un empleado al proceso ${procesoPareado || etapaPareada || 'complementario'} antes de registrar.`);
      return;
    }
    if (requiereRegistroPareado && empleadoPareadoId === empleadoId) {
      setErrorMessage('El Aglutinador y el Lavador deben ser empleados diferentes.');
      return;
    }
    if (requiereRegistroPareado && !ajusteSopladoRegistrado && !codigoSoplado) {
      setErrorMessage('No se encontró el material interno Soplado. Aplica la migración antes de registrar.');
      return;
    }
    const peso = parseWeight(valor);
    if (peso === null || peso <= 0) {
      setErrorMessage('Ingresa un peso mayor que cero y con máximo dos decimales.');
      return;
    }
    const cantidadSoplado = parseWeight(sopladoKg || '0');
    if (cantidadSoplado === null || cantidadSoplado < 0) {
      setErrorMessage('La cantidad de soplado debe ser positiva y tener máximo dos decimales.');
      return;
    }
    setSaving(true);
    setErrorMessage('');

    const newEntry = {
      empleado_id: empleadoId,
      fecha,
      proceso,
      material,
      peso_kg: peso,
      cantidad_bultos: null,
      creado_por: profile?.id ?? '',
      es_ajuste_soplado: false,
      material_referencia: null
    };

    const entries: Array<Omit<RegistroDiario, 'id'>> = requiereRegistroPareado ? [
      newEntry,
      { ...newEntry, empleado_id: empleadoPareadoId, proceso: procesoPareado }
    ] : [newEntry];

    if (requiereRegistroPareado && !ajusteSopladoRegistrado) {
      entries.push(
        { ...newEntry, material: codigoSoplado, material_referencia: material, peso_kg: -cantidadSoplado, es_ajuste_soplado: true },
        { ...newEntry, empleado_id: empleadoPareadoId, proceso: procesoPareado, material: codigoSoplado, material_referencia: material, peso_kg: -cantidadSoplado, es_ajuste_soplado: true }
      );
    }

    const { data, error } = await supabase
      .from('registros_diarios')
      .insert(entries)
      .select();
    if (!error && data) {
      setValor('');
      setSuccessMessage(requiereRegistroPareado ? 'Lavado y aglutinado registrados para ambos empleados.' : 'Registro exitoso');
      setTimeout(() => setSuccessMessage(''), 3000);
      const nuevosDelEmpleado = (data as RegistroDiario[]).filter((item) => item.empleado_id === empleadoId);
      if (nuevosDelEmpleado.length) setRegistros((current) => [...current, ...nuevosDelEmpleado]);
      const ajustesCreados = (data as RegistroDiario[]).filter((item) => item.es_ajuste_soplado);
      if (ajustesCreados.length) {
        setAjustesSoplado((current) => [...current, ...ajustesCreados]);
        setSopladoEdit((current) => ({ ...current, [material]: cantidadSoplado.toString() }));
        setSopladoKg('0');
      }
    } else {
      console.error('Error al registrar la carga diaria:', error);
      setErrorMessage(error?.message
        ? `No se pudo registrar: ${error.message}`
        : 'No se pudo registrar. Intenta nuevamente.');
      setTimeout(() => setErrorMessage(''), 4000);
    }

    setSaving(false);
  }

  async function handleActualizarSoplado(materialRef: string) {
    const cantidad = parseWeight(sopladoEdit[materialRef] || '0');
    if (cantidad === null || cantidad < 0) {
      setErrorMessage('La cantidad de soplado debe tener máximo dos decimales.');
      return;
    }
    setSavingSoplado(true);
    setErrorMessage('');
    // Solo se corrige el soplado del material indicado (lavador y aglutinador).
    const { data, error } = await supabase
      .from('registros_diarios')
      .update({ peso_kg: -cantidad })
      .eq('fecha', fecha)
      .eq('es_ajuste_soplado', true)
      .eq('material_referencia', materialRef)
      .select();
    if (!error && data) {
      const actualizados = data as RegistroDiario[];
      setAjustesSoplado((current) => current.map((ajuste) => actualizados.find((item) => item.id === ajuste.id) ?? ajuste));
      setRegistros((current) => current.map((registro) => actualizados.find((item) => item.id === registro.id) ?? registro));
      setSuccessMessage(`Soplado de ${materialDisplayNames[materialRef] ?? materialRef} actualizado para lavado y aglutinado.`);
      setTimeout(() => setSuccessMessage(''), 3000);
    } else {
      setErrorMessage('No se pudo actualizar el soplado del día.');
    }
    setSavingSoplado(false);
  }

  function iniciarEdicionRegistro(registro: RegistroDiario) {
    setEditingRegistroId(registro.id);
    setEditPesoDraft(String(registro.peso_kg ?? 0));
    setEditMaterialDraft(registro.material);
    setErrorMessage('');
  }

  async function handleGuardarEdicionRegistro(registro: RegistroDiario) {
    const nuevoPeso = parseWeight(editPesoDraft);
    if (nuevoPeso === null || nuevoPeso <= 0) {
      setErrorMessage('Ingresa un peso mayor que cero y con máximo dos decimales.');
      return;
    }
    setSavingRegistroId(registro.id);
    setErrorMessage('');
    const { data, error } = await supabase
      .from('registros_diarios')
      .update({ peso_kg: nuevoPeso, material: editMaterialDraft || registro.material })
      .eq('id', registro.id)
      .select()
      .single();

    if (!error && data) {
      const actualizado = data as RegistroDiario;
      setRegistros((current) => current.map((item) => (item.id === actualizado.id ? actualizado : item)));
      setEditingRegistroId(null);
      setSuccessMessage('Registro actualizado correctamente.');
      setTimeout(() => setSuccessMessage(''), 3000);
    } else {
      setErrorMessage(error?.message ? `No se pudo actualizar: ${error.message}` : 'No se pudo actualizar el registro.');
    }
    setSavingRegistroId('');
  }

  async function handleEliminarRegistro(registro: RegistroDiario) {
    setSavingRegistroId(registro.id);
    setErrorMessage('');
    const { error } = await supabase
      .from('registros_diarios')
      .delete()
      .eq('id', registro.id);

    if (!error) {
      setRegistros((current) => current.filter((item) => item.id !== registro.id));
      if (editingRegistroId === registro.id) setEditingRegistroId(null);
      setConfirmDeleteRegistro(null);
      setSuccessMessage('Registro eliminado correctamente.');
      setTimeout(() => setSuccessMessage(''), 3000);
    } else {
      setErrorMessage(error?.message ? `No se pudo eliminar: ${error.message}` : 'No se pudo eliminar el registro.');
    }
    setSavingRegistroId('');
  }

  async function handleSignOut() {
    await signOut?.();
    navigate('/login');
  }

  if (loading) {
    return <LoadingScreen label="Cargando operación diaria" />;
  }

  const fechaLarga = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${fecha}T12:00:00`));
  const opcionActual = OPCIONES_MENU.find((opcion) => opcion.vista === vista);
  const esVistaLavado = vista === 'lavado';
  const nombreRol = esVistaLavado ? 'Aglutinador' : 'Empleado';
  const mostrarMensaje = (tipo: 'success' | 'error', mensaje: string) => {
    if (tipo === 'success') {
      setSuccessMessage(mensaje);
      setTimeout(() => setSuccessMessage(''), 3000);
    } else {
      setErrorMessage(mensaje);
    }
  };

  return (
    <div className="app-bg">
      <AppHeader
        title="Carga diaria"
        subtitle="Registra rápidamente el peso por empleado, proceso y material."
        role={profile?.rol}
        email={user?.email ?? profile?.email}
        onSignOut={handleSignOut}
      />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {successMessage && <Toast type="success" message={successMessage} onClose={() => setSuccessMessage('')} />}
        {errorMessage && <Toast type="error" message={errorMessage} onClose={() => setErrorMessage('')} />}
        <ConfirmDialog
          open={Boolean(confirmDeleteRegistro)}
          title="Eliminar registro"
          description={
            confirmDeleteRegistro
              ? `¿Eliminar ${confirmDeleteRegistro.proceso} · ${materialDisplayNames[confirmDeleteRegistro.material] ?? confirmDeleteRegistro.material} (${formatWeight(confirmDeleteRegistro.peso_kg ?? 0)} kg)?`
              : ''
          }
          confirmLabel="Eliminar"
          variant="danger"
          busy={Boolean(savingRegistroId)}
          onCancel={() => !savingRegistroId && setConfirmDeleteRegistro(null)}
          onConfirm={() => {
            if (confirmDeleteRegistro) void handleEliminarRegistro(confirmDeleteRegistro);
          }}
        />

        {vista === 'menu' ? (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="eyebrow">Operación de planta</p>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">¿Qué vas a registrar?</h2>
                <p className="mt-1 text-sm text-slate-400">Elige una opción. Todo se registra con la fecha de hoy.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="/plantilla-semanal.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary inline-flex items-center gap-2"
                  title="Abrir plantilla semanal en blanco para imprimir o guardar en PDF"
                >
                  <Icon name="printer" className="h-4 w-4" />
                  <span>Plantilla semanal</span>
                </a>
                <div className="card flex items-center gap-3 px-4 py-3">
                  <Icon name="calendar" className="h-5 w-5 text-sky-400" />
                  <span className="text-sm font-semibold capitalize text-white">{fechaLarga}</span>
                </div>
              </div>
            </div>
            <nav className="grid gap-4 sm:grid-cols-2" aria-label="Menú de carga diaria">
              {OPCIONES_MENU.map((opcion) => (
                <button
                  key={opcion.vista}
                  type="button"
                  onClick={() => abrirVista(opcion.vista)}
                  className="card group flex min-h-[120px] w-full items-center gap-4 p-5 text-left transition hover:border-brand-500/60 hover:bg-slate-900 active:scale-[.99] sm:min-h-[150px] sm:p-6"
                >
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/25 transition group-hover:bg-brand-500 group-hover:text-white sm:h-16 sm:w-16">
                    <Icon name={opcion.icono} className="h-7 w-7 sm:h-8 sm:w-8" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xl font-semibold text-white">{opcion.titulo}</span>
                    <span className="mt-1 block text-sm text-slate-400">{opcion.descripcion}</span>
                  </span>
                  <Icon name="chevronRight" className="h-6 w-6 shrink-0 text-slate-500 transition group-hover:translate-x-1 group-hover:text-white" />
                </button>
              ))}
            </nav>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => abrirVista('menu')} className="btn-secondary">
              <Icon name="chevronLeft" className="h-5 w-5" /> Menú principal
            </button>
            <div className="flex items-center gap-3">
              {opcionActual && (
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                  <Icon name={opcionActual.icono} className="h-5 w-5" />
                </span>
              )}
              <div>
                <h2 className="text-xl font-semibold text-white sm:text-2xl">{opcionActual?.titulo}</h2>
                <p className="text-xs capitalize text-slate-400">{fechaLarga}</p>
              </div>
            </div>
          </div>
        )}

        {(vista === 'picado' || vista === 'lavado') && (
          <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
            <form onSubmit={handleSave} className="card p-5 sm:p-7">
              <div className="mb-6">
                <h3 className="text-xl font-semibold text-white">{esVistaLavado ? 'Registrar lavado y aglutinado' : 'Registrar picado'}</h3>
                <p className="mt-1 text-sm text-slate-500">
                  {esVistaLavado
                    ? 'Si el material se lava, el mismo peso se asigna al aglutinador y al lavador, y se pide el soplado del día de ese material.'
                    : 'Registra el peso picado por el empleado.'}
                </p>
              </div>
              {empleadosVista.length === 0 ? (
                <p role="alert" className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-300">
                  No hay empleados activos con el proceso de {esVistaLavado ? 'Aglutinado' : 'Picado'} asignado. Pide al administrador que lo configure en Gestión de proceso.
                </p>
              ) : (
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="space-y-2">
                  <span className="text-sm text-slate-300">{nombreRol}</span>
                  <select value={empleadoId} onChange={(event) => setEmpleadoId(event.target.value)} className="field text-base">
                    {empleadosVista.map((empleado) => <option key={empleado.id} value={empleado.id}>{empleado.nombre}</option>)}
                  </select>
                  {procesosDisponibles.length === 1 && <span className="block text-xs text-slate-500">Proceso: {procesosDisponibles[0]}</span>}
                </label>

                {procesosDisponibles.length > 1 && (
                  <label className="space-y-2">
                    <span className="text-sm text-slate-300">Proceso</span>
                    <select value={proceso} onChange={(event) => setProceso(event.target.value as Proceso)} className="field text-base">
                      {procesosDisponibles.map((item) => <option key={item} value={item}>{item}</option>)}
                    </select>
                  </label>
                )}

                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Material</span>
                  <select value={material} onChange={(event) => setMaterial(event.target.value as Material)} className="field text-base">
                    {materialesDisponibles.map((item) => <option key={item.codigo} value={item.codigo}>{item.nombre}</option>)}
                  </select>
                </label>

                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Peso (kg)</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={valor}
                    onChange={(event) => setValor(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleSave(event as any);
                      }
                    }}
                    className="field text-xl font-semibold"
                    placeholder="0,00"
                    required
                  />
                </label>

                {esVistaLavado && !requiereRegistroPareado && materialSeleccionado && (
                  <div className="card-muted flex items-start gap-3 p-4 text-sm text-slate-300 sm:col-span-2">
                    <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" />
                    <span>{materialSeleccionado.nombre} no se lava: solo se registra al aglutinador, sin lavador ni soplado.</span>
                  </div>
                )}

                {requiereRegistroPareado && (
                  <div className="card-muted space-y-4 p-4 sm:col-span-2">
                    <div className="flex items-start gap-3">
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                        <Icon name="droplet" className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">{materialSeleccionado?.nombre} se lava y se aglutina</p>
                        <p className="mt-1 text-xs leading-5 text-slate-400">El mismo peso se asignará automáticamente al aglutinador y al lavador.</p>
                      </div>
                    </div>
                    <label className="block space-y-2">
                      <span className="text-sm text-slate-300">Lavador ({procesoPareado || 'proceso no configurado'})</span>
                      <select
                        value={empleadoPareadoId}
                        onChange={(event) => setEmpleadoPareadoId(event.target.value)}
                        disabled={empleadosPareados.length <= 1}
                        className="field text-base"
                        required
                      >
                        {empleadosPareados.length === 0 && <option value="">No hay empleados disponibles</option>}
                        {empleadosPareados.map((empleado) => <option key={empleado.id} value={empleado.id}>{empleado.nombre}</option>)}
                      </select>
                      <span className="block text-xs text-slate-500">{empleadosPareados.length > 1 ? 'Selecciona quién realizó el lavado.' : empleadosPareados.length === 1 ? 'El único Lavador disponible fue asignado automáticamente.' : 'Se necesita otro empleado Lavador diferente del Aglutinador.'}</span>
                    </label>
                    {!ajusteSopladoRegistrado ? (
                      <label className="block space-y-2">
                        <span className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-300">
                          Soplado de {materialSeleccionado?.nombre ?? 'este material'} hoy
                          <span className="badge-warning">Una vez por día y material</span>
                        </span>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            value={sopladoKg}
                            onChange={(event) => setSopladoKg(event.target.value)}
                            className="field pr-12 text-lg font-semibold"
                            aria-describedby="soplado-help"
                          />
                          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-slate-500">kg</span>
                        </div>
                        <span id="soplado-help" className="block text-xs leading-5 text-slate-500">Se descontará del Lavador y del Aglutinador con la tarifa de {materialSeleccionado?.nombre ?? 'este material'}. Si no hubo gasto, deja 0.</span>
                      </label>
                    ) : (
                      <div className="flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                        <Icon name="check" className="h-4 w-4 shrink-0" /> El soplado de {materialSeleccionado?.nombre ?? 'este material'} de hoy ya fue registrado. Puedes corregirlo en Actividad reciente.
                      </div>
                    )}
                    {!procesoPareado && <p role="alert" className="text-xs font-medium text-rose-300">No existe un proceso de lavado en el catálogo. Pide al administrador que lo cree en Gestión de proceso.</p>}
                    {procesoPareado && empleadosPareados.length === 0 && <p role="alert" className="text-xs font-medium text-amber-300">No hay un empleado activo asignado a {procesoPareado}. Pide al administrador que lo configure.</p>}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving || !empleadoId || !proceso || materialesDisponibles.length === 0 || (requiereRegistroPareado && (!procesoPareado || !empleadoPareadoId))}
                  className="btn-primary py-4 text-base sm:col-span-2"
                >
                  {saving ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Guardando...</> : <><Icon name="plus" className="h-5 w-5" /> Registrar peso</>}
                </button>
              </div>
              )}
            </form>

            <aside className="card overflow-hidden">
              <div className="border-b border-slate-800 p-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-lg font-semibold text-white">Actividad reciente</h3>
                  <span className="badge-success">{registrosProduccion.length} registros</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">Registros de hoy del {nombreRol.toLowerCase()} seleccionado.</p>
                <p className="mt-3 text-3xl font-bold text-white">{formatWeight(totalKilos)} <span className="text-sm font-medium text-slate-500">kg hoy</span></p>
              </div>
              <div className="max-h-[430px] space-y-2 overflow-y-auto p-3">
                {esVistaLavado && sopladosDelDia.map((soplado) => (
                  <div key={soplado.material} className="rounded-xl border border-amber-500/20 bg-amber-500/[.07] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-amber-200">Soplado de {materialDisplayNames[soplado.material] ?? soplado.material}</p>
                        <p className="mt-0.5 text-xs text-slate-500">Descuento del día aplicado a lavado y aglutinado</p>
                      </div>
                      <span className="font-bold text-amber-300">-{formatWeight(soplado.kilos)} kg</span>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={sopladoEdit[soplado.material] ?? ''}
                          onChange={(event) => setSopladoEdit((current) => ({ ...current, [soplado.material]: event.target.value }))}
                          className="field py-2 pr-10 text-base"
                          aria-label={`Corregir soplado de ${materialDisplayNames[soplado.material] ?? soplado.material}`}
                        />
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">kg</span>
                      </div>
                      <button type="button" onClick={() => void handleActualizarSoplado(soplado.material)} disabled={savingSoplado} className="btn-secondary btn-sm">
                        {savingSoplado ? 'Guardando…' : 'Corregir'}
                      </button>
                    </div>
                  </div>
                ))}
                {registrosProduccion.length === 0 ? (
                  <div className="py-12 text-center"><Icon name="file" className="mx-auto h-8 w-8 text-slate-700" /><p className="mt-3 text-sm text-slate-500">Aún no hay registros</p></div>
                ) : (
                  registrosProduccion.map((registro) => {
                    const isEditing = editingRegistroId === registro.id;
                    const busy = savingRegistroId === registro.id;
                    return (
                      <div key={registro.id} className="rounded-xl border border-transparent bg-slate-950/50 p-3 transition hover:border-slate-800">
                        {isEditing ? (
                          <div className="space-y-2">
                            <p className="text-xs font-semibold text-slate-300">{registro.proceso}</p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <select
                                value={editMaterialDraft}
                                onChange={(event) => setEditMaterialDraft(event.target.value)}
                                className="field py-1.5 text-sm"
                                aria-label="Material"
                              >
                                {materialesDisponibles.map((item) => (
                                  <option key={item.codigo} value={item.codigo}>
                                    {item.nombre}
                                  </option>
                                ))}
                                {!materialesDisponibles.some((item) => item.codigo === editMaterialDraft) && editMaterialDraft && (
                                  <option value={editMaterialDraft}>
                                    {materialDisplayNames[editMaterialDraft] ?? editMaterialDraft}
                                  </option>
                                )}
                              </select>
                              <div className="relative">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={editPesoDraft}
                                  onChange={(event) => setEditPesoDraft(event.target.value)}
                                  className="field py-1.5 pr-9 text-sm"
                                  aria-label="Peso en kilogramos"
                                />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">kg</span>
                              </div>
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingRegistroId(null)}
                                disabled={busy}
                                className="btn-secondary btn-sm"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleGuardarEdicionRegistro(registro)}
                                disabled={busy}
                                className="btn-primary btn-sm"
                              >
                                {busy ? 'Guardando…' : 'Guardar'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-slate-200">{registro.proceso}</p>
                              <p className="text-xs text-slate-500">{materialDisplayNames[registro.material] ?? registro.material}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <p className="font-bold text-white">
                                {formatWeight(registro.peso_kg ?? 0)} <span className="text-xs font-normal text-slate-500">kg</span>
                              </p>
                              <button
                                type="button"
                                onClick={() => iniciarEdicionRegistro(registro)}
                                disabled={Boolean(savingRegistroId)}
                                className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                                title="Editar registro"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRegistro(registro)}
                                disabled={Boolean(savingRegistroId)}
                                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-xs font-medium text-rose-300 transition hover:border-rose-400/60 hover:bg-rose-500/20"
                                title="Eliminar registro"
                              >
                                Eliminar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          </section>
        )}

        {(vista === 'camion' || vista === 'peletizado') && (
          <ControlPlantaPanel
            key={vista}
            materiales={materialesControlPlanta}
            fecha={fecha}
            fechaEditable={false}
            usuarioId={profile?.id ?? null}
            etapas={[vista === 'camion' ? 'recepcion' : 'peletizado']}
            pantallaCompleta
            onMensaje={mostrarMensaje}
          />
        )}
      </main>
    </div>
  );
}
