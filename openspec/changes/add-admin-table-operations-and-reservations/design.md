## Context

El proyecto ya tiene `tables`, `sessions`, `session_tables`, asignación de meseros, activación con código y checkout transaccional, pero las reglas están repartidas entre paneles y rutas. El administrador ya puede asignar desde overview/gestión de mesas; el mesero puede tomar mesas sin responsable. El nuevo flujo debe unificar esas operaciones sin romper el control por restaurante ni la propiedad de sesiones agrupadas.

## Goals / Non-Goals

**Goals:**

- Unificar la autoridad de administrador de restaurante, superadministrador y mesero sobre el ciclo de mesa.
- Mantener una sola sesión, código y responsabilidad para cada grupo de mesas.
- Hacer que QR, apertura manual, reservas, asignaciones, cierres, notificaciones e historial usen reglas consistentes.
- Preservar el cierre normal por entrega y añadir un cierre forzado administrativo por plato.

**Non-Goals:**

- Cambiar el catálogo, los pedidos del cliente o el flujo de cocina.
- Enviar SMS, correo o push; los avisos de reasignación serán internos al panel abierto.
- Limitar los intentos del código, según la decisión explícita del producto.
- Permitir que un mesero fuerce el cierre de una mesa.

## Decisions

### 1. Servicio transaccional único para operaciones de mesa

Las rutas de overview, gestión de mesas, salón, apertura y checkout deben delegar en un servicio compartido de operaciones de mesa. Ese servicio validará restaurante, rol, grupo, reserva y estado, bloqueará las filas de mesas y sesión en un orden estable, y aplicará cambios a todo el grupo dentro de una transacción.

Se elige este enfoque sobre mantener SQL independiente por panel porque evita que una reasignación actualice `tables` pero no `sessions`, o que una acción masiva deje cambios parciales.

### 2. Sesión creada por QR o personal con código visible al staff

El escaneo del QR identificará la mesa y solicitará una apertura idempotente. Si está disponible y fuera de una reserva activa, se crea una sesión y un código; si ya está ocupada, se reutiliza la sesión y el mismo código. La apertura manual usa la misma operación. El cliente no entra hasta presentar el código que le entrega el personal; un código incorrecto no cambia la sesión y puede volver a intentarse.

Regenerar código invalidará el anterior y conservará la sesión y sus pedidos. El cierre revocará el acceso y dejará el código inutilizable.

### 3. Reservas por grupo y ventana de tiempo

Las reservas tendrán una entidad propia con restaurante, mesas, cliente, personas, inicio, fin y estado. Una tabla puente permitirá reservar un grupo. La validación de apertura consultará solapamientos activos usando el horario del restaurante; fuera de la ventana la mesa vuelve a ser operable.

Se prefiere una entidad de reserva sobre guardar solo un flag en `tables` porque permite historial, varias mesas, modificaciones y conflictos explicables.

### 4. Tablero separado por intención

La experiencia se dividirá en:

- Operación en vivo: estados, pedidos, mesero, grupo y acciones rápidas.
- Gestión de mesas: crear, asignar, desasignar, abrir, liberar y acciones masivas.
- Reservas e historial: agenda, auditoría y detalle de operaciones.

La misma proyección de mesa alimentará las tres vistas, con filtros por estado, mesero, grupo y pedidos pendientes. Las acciones masivas primero validarán todo el conjunto y luego harán commit único.

### 5. Cierre normal y cierre forzado por plato

El checkout normal seguirá rechazando mesas con platos no entregados. El cierre forzado será una operación administrativa explícita: mostrará los platos pendientes y exigirá una aprobación individual antes de marcar cada uno como resuelto/entregado. Solo después podrá cerrar la sesión, revocar invitados y liberar el grupo. Cada aprobación guardará actor, hora y motivo del cierre forzado.

Se elige la aprobación individual sobre un botón de "cerrar todo" para conservar trazabilidad y evitar ocultar platos que cocina o mesero todavía no han confirmado.

### 6. Notificaciones internas y auditoría

Las reasignaciones generarán eventos dirigidos al mesero anterior y al nuevo. El panel abierto los recibirá por Realtime con polling de respaldo y los reconstruirá desde eventos pendientes mientras la sesión del panel continúe abierta. No se usarán notificaciones del navegador, correo o push.

Un registro de auditoría append-only conservará operaciones de mesa, actor, restaurante, grupo, datos antes/después, resultado, motivo y timestamp. Los eventos fallidos no se registrarán como éxitos.

## Risks / Trade-offs

- [Riesgo] Dos administradores operan el mismo grupo simultáneamente → Bloqueo de filas, validación completa y commit atómico; devolver conflicto sin cambios parciales.
- [Riesgo] Un QR se escanea varias veces → Apertura idempotente por mesa/sesión y reutilización del código activo.
- [Riesgo] El QR se escanea durante una reserva → Validación de ventana antes de crear sesión y mensaje operativo claro.
- [Riesgo] Intentos ilimitados del código permiten adivinación → Se conserva la decisión de producto; se debe auditar intentos y evitar revelar si la mesa existe, sin introducir un límite funcional no aprobado.
- [Riesgo] Reasignación de grupo deja mesas con responsables distintos → Toda operación recibe un grupo canónico y actualiza `tables`, `sessions` y relaciones juntas.
- [Riesgo] Cierre forzado deja pedidos ambiguos → Aprobación por `order_item`, motivo obligatorio y auditoría antes de liberar.

## Migration Plan

1. Añadir tablas de reservas, mesas reservadas y auditoría, junto con índices por restaurante, grupo y ventana de tiempo.
2. Extender el contrato de sesiones/códigos y crear el servicio transaccional común sin cambiar todavía las pantallas.
3. Migrar las rutas existentes de asignación, activación y checkout al servicio común.
4. Añadir las proyecciones, notificaciones internas y paneles separados.
5. Desplegar con validación de aislamiento por restaurante, concurrencia, reservas y recuperación de sesiones.

La reversión de UI puede ocultar las nuevas acciones, pero las migraciones deben conservar reservas y auditoría. Los estados de mesas y sesiones existentes deben seguir siendo compatibles con el nuevo servicio.
