# Manual de uso – Control de nómina y planta

Plastic Center Cali · actualizado el 28 de noviembre de 2026

La plataforma ya no es solo nómina: lleva el control del material en **todo el ciclo de planta**.

```
Camión ─► Picado ─► Lavado ─► Aglutinado ─► Peletizado ─► Extrusión (venta)
```

| Etapa | Dónde se registra | ¿Afecta la nómina? |
|---|---|---|
| Camión (descarga) | Control de planta | No |
| Picado | Registro de producción (por empleado) | Sí, por kilo |
| Lavado | Registro de producción (en pareja con aglutinado) | Sí, por kilo |
| Aglutinado | Registro de producción | Sí, por kilo |
| Peletizado | Control de planta | No |
| Extrusión | Control de planta | No |

Todas las etapas se registran **por fecha y por material** (Policolor, Mono, Termo…), así se puede seguir el mismo material de punta a punta.

### Recorrido por material

No todos los materiales hacen el ciclo completo:

| Material | Recorrido | Destino |
|---|---|---|
| Policolor, Mono | Camión → Picado → Lavado → Aglutinado → Peletizado → Extrusión | Se vende extruido |
| **Termo** | Camión → Picado → Aglutinado | **Se vende como materia prima** (no se lava, no se peletiza ni se extruye) |

Esto se configura por material en **Configuración de tarifas → Materiales** con tres casillas: *Lavado*, *Aglutinado* y **Continúa a peletizado**. Si un material nuevo se vende como materia prima después de aglutinar, desmarca *Continúa a peletizado*.

---

## 1. Antes de empezar (una sola vez)

Aplica en Supabase (SQL Editor) estas cinco migraciones, en este orden:

```
supabase/migrations/20261128120000_movimientos_planta.sql
supabase/migrations/20261128130000_soplado_por_material.sql
supabase/migrations/20261128140000_inventario_planta.sql
supabase/migrations/20261128150000_saldo_inicial_inventario.sql
supabase/migrations/20261128160000_inicio_control_lunes.sql
```

| Migración | Qué hace |
|---|---|
| `movimientos_planta` | Crea la tabla de camión, peletizado y extrusión. Agrega a los materiales la opción **Continúa a peletizado** y la desactiva para Termo (código `T` o nombre "Termo"). El encargado solo puede registrar camión y peletizado del día. |
| `soplado_por_material` | Permite **un soplado por día y por material**. Hasta aplicarla, la base de datos solo acepta un soplado por día. |
| `inventario_planta` | Crea la fecha de inicio del control (por defecto **2026-11-28**) y la tabla de merma, desperdicio y ajustes. |
| `saldo_inicial_inventario` | Arranca el inventario en cero el **2026-11-29** con un saldo inicial: Por picar Mono 556 y Policolor 535 (camión del 28/11); Por aglutinar Termo 16 y Mono Limpio 54. Lo registrado antes no cuenta. |
| `inicio_control_lunes` | Mueve el inicio del control y el saldo inicial al **lunes 2026-11-30**, porque la semana empieza el lunes. El saldo inicial se ve como **Inicio** de esa semana. |

Si no se aplican, la nómina sigue funcionando igual; las secciones nuevas muestran un aviso.

---

## 2. Pestañas del panel de administración

| # | Pestaña | Contenido |
|---|---|---|
| 1 | **Control de proceso** | Consolidado semanal de nómina, resumen por proceso, peletizado y extrusión, control de planta, detalle por empleado, ingreso libre, pagos adicionales y cierre de nómina. Es la pestaña que abre por defecto. |
| 2 | **Gestión de proceso** | Empleados y sus procesos asignados. |
| 3 | **Configuración de tarifas** | Tarifas por proceso y material, catálogo de procesos y de materiales. |
| 4 | **Analítica** | Ciclo del material, balances, nóminas pagadas y detalle del periodo. |

El rol gerencial solo ve las pestañas 1 y 4.

Los bloques largos se abren y cierran con el botón **Mostrar / Ocultar**: consolidado semanal, peletizado y extrusión de la semana, control de planta (ciclo completo), detalle por empleado e ingreso libre.

**Botones:** todos siguen el mismo diseño.

| Botón | Se usa para |
|---|---|
| Verde de la marca (principal) | Guardar, crear y registrar |
| Gris (secundario) | Exportar, navegar, mostrar u ocultar |
| Rojo suave | Eliminar; siempre pide confirmación |
| Verde esmeralda con sombra (éxito) | Solo *Pagar y guardar nómina semanal* |

## 3. Roles

| Rol | Qué puede hacer |
|---|---|
| **Encargado** | Desde el menú de Carga diaria registra picado, lavado y aglutinado, camión y peletizado, **solo del día de hoy**. Puede corregir o eliminar el camión y el peletizado de hoy. No registra extrusión. |
| **Admin** | Todo: registra o corrige cualquier fecha, gestiona empleados, tarifas, consolidado, cierres de nómina y analítica. |
| **Gerencial** | Solo consulta Control de proceso y Analítica. |

---

## 4. Carga diaria (encargado)

Al entrar aparece el **menú principal** con cuatro botones grandes. En celular se ven uno debajo del otro; en tablet y computador, en dos columnas.

| Botón | Para qué sirve |
|---|---|
| **Picado** | Kilos picados por empleado |
| **Lavado y aglutinado** | Aglutinador, lavador y soplado, según el material |
| **Camión** | Kilos descargados del camión |
| **Peletizado** | Kilos peletizados en el día |

Cada pantalla tiene arriba el botón **← Menú principal** para volver. Todo se registra con la fecha de hoy.

**Lo que el encargado no registra** (lo hace el admin desde *Control de proceso*):
- La extrusión.
- Los procesos por kilo que no sean picado ni aglutinado (por ejemplo, Servicio).

### 4.1 Picado
1. Escoge el **empleado**. Solo aparecen empleados activos con un proceso de picado asignado.
2. Escoge el **material** y escribe el **peso**.
3. Pulsa **Registrar peso**. También puedes pulsar *Enter* en el campo de peso.

A la derecha (o debajo, en celular) se ven los registros de hoy del empleado y su total en kg.

### 4.2 Lavado y aglutinado
Son dos procesos en uno. Lo que se pide depende del **material**:

| Material | Qué se pide | Soplado |
|---|---|---|
| Se lava y se aglutina (Policolor, Mono) | Aglutinador, **lavador**, peso y soplado del día de ese material. El mismo peso se asigna a los dos empleados. | Sí, **una vez por día y por material** |
| Solo se aglutina (Termo) | Aglutinador y peso. No se pide lavador. | No |

Detalle del soplado:
- **Al registrar** el primer aglutinado de un material en el día, se pide el soplado de ese material (0 si no hubo). El mismo día puede haber soplado de Policolor y de Mono.
- **Para corregirlo**, en *Actividad reciente* aparece una tarjeta por material ("Soplado de Policolor", "Soplado de Mono"). Cada una se corrige por separado.
- **En el Ingreso libre del admin** funciona igual: la fecha y el material seleccionados indican qué soplado se crea o se corrige.

La lista de aglutinadores solo muestra empleados con un proceso de aglutinado asignado. El lavador se escoge entre los empleados con proceso de lavado.

### 4.3 Camión y Peletizado
Cada pantalla tiene su etapa fija:

1. Escoge el **material** y escribe el **peso**. En Peletizado no aparece Termo, porque se vende como materia prima.
2. Si quieres, agrega una **observación** (placa, remisión, lote…).
3. Pulsa **Registrar camión** o **Registrar peletizado**.

Arriba se ve el total del día. Abajo (o a la derecha en pantallas grandes) están los movimientos de hoy, que puedes **Corregir** o **Eliminar**. Puedes registrar varios camiones o tandas en el mismo día: se suman.

> La base de datos solo le permite al encargado registrar, corregir o eliminar camión y peletizado **del día de hoy**.

### 4.4 Uso en celular y tablet
- **Botones grandes:** los del menú y el de *Registrar* son fáciles de tocar con el dedo.
- **Teclado numérico:** los campos de peso lo abren directamente.
- **Sin zoom:** los campos usan letra de tamaño normal, para que el celular no haga zoom al escribir.

---

## 5. Control de proceso (admin y gerencial)

### 5.1 Tabla del consolidado semanal
- **Columna Proceso** (primera columna): muestra por qué se le paga a cada empleado.
  - Si tiene kilos esa semana, aparecen solo los procesos en los que registró kilos, separados por ` / `.
  - Si es de nómina fija (Encargado, Extrusionador, Peletizador), aparece solo ese concepto.
  - Si no tiene kilos, aparecen sus procesos por kilo asignados.
- **Ordenar**: clic en el título de una columna. El primer clic ordena ascendente ▲, el segundo descendente ▼ y el tercero vuelve al orden original. "Acción" no se ordena.
- **Acciones**: *Nota* (observación para el comprobante) e *Imprimir*, uno al lado del otro.

### 5.2 Resumen diario por proceso
Es un bloque aparte, debajo del consolidado semanal, con su propio botón **Mostrar / Ocultar**.

- **Arriba, tres tarjetas lado a lado:** **Picado**, **Lavado** y **Aglutinado**. Cada una muestra su tabla por material y día, y en el encabezado el total en kg y el total a pagar. Las columnas de los días van abreviadas (`Lun 23/11`). En pantallas pequeñas las tarjetas se apilan y la tabla se desplaza hacia los lados.
- **Abajo, plegables con la flecha:** **Lavado y aglutinado**, **Servicio** y cualquier otro proceso por kilo. Muestran el total aunque estén cerrados, y al abrirlos aparece la tabla completa con el día y la fecha (`Lunes (2026-11-23)`).

### 5.3 Ciclo completo y Control de planta (lado a lado)

En pantallas anchas las dos tarjetas quedan juntas, y en pantallas pequeñas se apilan:

| Lado | Tarjeta | Qué muestra |
|---|---|---|
| Izquierda | **Ciclo completo** (solo admin) | El formulario de captura de camión, peletizado y extrusión. Es el mismo de la carga diaria, pero el admin puede escoger **cualquier fecha** para registrar o corregir datos atrasados. |
| Derecha | **Control de planta** | Peletizado y extrusión de la semana: tabla por material y por día (con fecha), con totales. Solo incluye los materiales que continúan a peletizado. |

Lo que se registre a la izquierda se refleja de inmediato a la derecha y en Analítica. Nada de esto afecta la nómina. El rol gerencial solo ve Control de planta, a todo el ancho.

Todas las pestañas usan el mismo ancho de pantalla.

### 5.4 Ingreso libre de kilos y Detalle por empleado (lado a lado)
En pantallas anchas las dos tarjetas quedan juntas: **Ingreso libre de kilos** a la izquierda y **Detalle por empleado** a la derecha. Se pueden tener las dos abiertas para comparar lo que se registra con lo que ya tiene el empleado. En pantallas pequeñas se apilan una debajo de la otra. El rol gerencial solo ve Detalle por empleado, a todo el ancho.

En **Detalle por empleado**, cada registro tiene **Guardar cambios** y **Eliminar** (con confirmación). Al eliminar, el registro desaparece del consolidado, la analítica y el ingreso libre.

---

## 6. Analítica

Escoge el **periodo** (día, semana o mes) y la **fecha de referencia**.

### 6.1 Ciclo del material
Una tarjeta por etapa con los kilos **registrados** en el periodo: Camión, Picado, Lavado, Aglutinado, Peletizado y Extrusión.

- **Aglutinado** muestra el peso físico registrado, que **incluye el soplado añadido**, y dice cuántos kilos salen como materia prima (Termo).
- Debajo hay una barra por etapa para comparar volúmenes de un vistazo.
- Lo que queda pendiente entre etapas no está aquí: está en *Inventario en proceso*.

### 6.2 Inventario en proceso (balance por material)

Muestra **qué queda en cada punto del proceso** al cierre del periodo y lo **arrastra al periodo siguiente**. Por ejemplo, los +48 kg de Mono picados que no se aglutinaron esta semana aparecen la semana que viene como *Inicio* de "Por aglutinar".

**Los inventarios** (por material):

| Inventario | Entra | Sale |
|---|---|---|
| **Por picar** | Camión | Picado |
| **Por aglutinar** | Picado | Aglutinado − soplado, y merma de aglutinado |
| **Por peletizar** | Aglutinado completo (con soplado) + reproceso | Peletizado, desperdicio y merma de peletizado |
| **Desperdicio por reprocesar** | Desperdicio de peletizado | Reproceso (vuelve a "Por peletizar") |
| **Por extruir** | Peletizado | Extrusión |
| **Vendido como materia prima** | Aglutinado de Termo (y de cualquier material sin *Continúa a peletizado*) | — |

**Cada celda** muestra el saldo final en grande y debajo `Inicio · +entró · −salió`. Si hubo merma o ajustes, también aparecen.

**Fórmula:** `Inicio + entró − salió − merma ± ajustes = saldo final`.

**Reglas:**
1. **Fecha de inicio del control:** todo se acumula desde esa fecha (**lunes 2026-11-30**: el inventario arrancó en cero con un *saldo inicial*, que se ve como *Inicio* de esa semana; lo registrado antes no cuenta). Para ver otra semana se cambia el periodo de Analítica, no esta fecha. El admin la cambia arriba a la derecha (*Inicio del control*).
2. **"Por picar" empieza, para cada material, con su primer camión registrado.** Un material sin camiones muestra *Sin camiones aún*. Un **ajuste** a "Por picar" o "Por extruir" (por ejemplo, el saldo inicial) también lo hace empezar. Lo que se picó antes salió de material que ya estaba en bodega, así que no genera negativos. Igual, **"Por extruir" empieza con el primer peletizado**.
3. **Soplado:** es material que se **añade** en el aglutinado. En nómina se descuenta (no se paga), pero físicamente son kilos que siguen al peletizado y la extrusión. Por eso:
   - de "Por aglutinar" sale *aglutinado − soplado*, que es lo que vino del picado;
   - a "Por peletizar" entra el *aglutinado completo*.
4. **Termo** (y cualquier material sin *Continúa a peletizado*): su aglutinado sale como **vendido como materia prima**; *Por peletizar*, *Desperdicio* y *Por extruir* muestran *No aplica*.
5. **Saldo negativo** (en rojo, "Revisar"): salió más de lo que entró. Falta un registro de la etapa anterior, o es material de antes del inicio del control. Se corrige registrando el dato que falta o con un **ajuste**.

Con **Exportar CSV** se descarga el inventario con todos sus componentes.

### 6.3 Merma, desperdicio y ajustes (solo admin)
Está dentro de *Inventario en proceso* (botón **Mostrar**). Todos ven la lista del periodo; solo el admin registra y elimina.

| Tipo | Efecto |
|---|---|
| **Merma en aglutinado** | Kilos perdidos al aglutinar. Resta de "Por aglutinar". |
| **Merma en peletizado** | Kilos perdidos al peletizar que no se recuperan. Resta de "Por peletizar". |
| **Desperdicio de peletizado** | El desperdicio que se separa para volverlo a procesar. Pasa de "Por peletizar" a "Desperdicio por reprocesar". |
| **Reproceso de desperdicio** | El desperdicio vuelve a entrar al peletizado. Pasa de "Desperdicio por reprocesar" a "Por peletizar". |
| **Ajuste de inventario** | Suma o resta kilos a cualquier inventario para cuadrarlo con lo que hay físicamente (por ejemplo, después de un conteo). El motivo es obligatorio. |

Los tipos de peletizado solo permiten materiales que continúan a peletizado.

### 6.4 Balance diario
Kilos registrados en cada etapa por día, con el soplado añadido, para encontrar en qué fecha aparece una diferencia.

### 6.5 Nóminas pagadas y Detalle del periodo
Sin cambios.

---

## 7. Reglas de cálculo

- **Soplado en nómina:** es un descuento **por día y por material**. Se resta del pago del aglutinador y del lavador con la tarifa de ese material.
- **Soplado en el control de planta:** son kilos **añadidos** en el aglutinado que siguen al peletizado y la extrusión (ver 6.2, regla 3).
- **Proceso combinado** (por ejemplo "Lavador y Aglutinado"): sus kilos cuentan en Lavado y en Aglutinado, porque el material pasó por las dos etapas.
- **Procesos sin pago por kilo** (Encargado, Peletizador, Extrusionador, Servicio…): siguen pagándose como conceptos en adicionales. Los kilos de peletizado y extrusión se registran en *Control de planta*, no en la nómina.
- **Material Soplado:** es interno y no aparece en Control de planta.
- **Termo y otros materiales de venta como materia prima:** su ciclo termina en Aglutinado. Se registra la descarga del camión, el picado y el aglutinado; no se piden peletizado ni extrusión.
- **Lavado:** se registra en pareja con el aglutinado (mismos kilos), así que no tiene inventario propio entre etapas.

---

## 8. Comprobante de pago impreso

Se imprime desde Control de proceso con el botón de impresora de cada empleado (impresora térmica de 80 mm, 32 columnas).

| Sección | Contenido |
|---|---|
| Encabezado | Título y estado: *Nómina pagada y cerrada* o *PRELIMINAR – semana sin cerrar* |
| Empleado | Nombre en letra grande (igual que el total), procesos, semana y fecha de emisión |
| Producción diaria | Un bloque por día con registros, agrupado por proceso, material y tarifa (`kg x tarifa = valor`). Los días sin registros ocupan una sola línea. En picado se listan los pesajes individuales. El soplado aparece como *Soplado Policolor*, *Soplado Mono*, etc., en negativo. |
| Resumen de la semana | Kilos y valor por proceso y material, días con registros, total de kilos y producción |
| Adicionales y préstamos | Cada concepto con su fecha; subtotal de adicionales y subtotal de préstamos |
| Total | Producción, neto de adicionales y el **TOTAL A PAGAR en letra grande** |
| Observación | Al final, solo si se escribió una nota con el botón *Nota*. Si no hay nota, el comprobante termina en el total. |

Para empleados de nómina fija de planta, el comprobante dice *Nómina fija de planta* y no suma producción por kilo, igual que el consolidado.

**Aviso de tarifa en $0:** antes de imprimir, si alguna operación del empleado no tiene tarifa configurada (saldría `kg x $ 0`), aparece un aviso con la lista de procesos y materiales afectados. Puedes cancelar, configurar la tarifa en *Configuración de tarifas* y volver a imprimir, o pulsar **Imprimir de todas formas**.

## 9. Mejoras sugeridas (no implementadas)

Requieren tu decisión antes de construirlas:

1. **Proveedor y placa del camión** como campos propios (hoy se pueden escribir en *Observación*).
2. **Alertas de merma**: avisar cuando la merma de un periodo supere un porcentaje que definas (por ejemplo, más del 5 % del aglutinado).
3. **Precio de venta en extrusión y en materia prima** para calcular ingresos frente al costo de nómina por kilo.
4. **Columna Proceso en el CSV del consolidado** (hoy no se agregó para no cambiar el formato que ya usas).
