## Why

El panel administrativo mezcla responsabilidades y presenta datos inconsistentes: el resumen general repite pedidos que no corresponden a mesas activas, el flujo de reservas no ofrece una creación ni gestión clara, y el reset operativo no funciona ni está limitado al administrador de plataforma. Esta corrección debe dejar una sola fuente operativa para mesas, grupos, pedidos y reservas, con reglas claras para llegada, no presentación y conflictos de horario.

## What Changes

- Hacer funcional el reset operativo para que solo el administrador de plataforma pueda ejecutarlo sobre el restaurante seleccionado.
- Limpiar toda la operación del restaurante, excepto menú, mesas, grupos, staff, configuración y QR.
- Reducir Resumen General a métricas, sin listados duplicados de mesas o pedidos.
- Convertir Operación y Reservas en el centro único para gestionar mesas, grupos, pedidos y reservas.
- Hacer visible e intuitiva la creación y administración de reservas desde la propia vista de reservas.
- Generar un código exclusivo por reserva y validar QR, código, mesas y ventana horaria antes de abrir la sesión.
- Añadir tolerancias generales del restaurante para apertura anticipada y no presentación.
- Advertir al restaurante cuando una reserva entra en su ventana y sus mesas siguen ocupadas, sin cerrar la sesión automáticamente.
- Liberar automáticamente una reserva no presentada para que otro cliente pueda usar sus mesas.
- Unificar la consulta de pedidos por mesa o grupo y ocultar pedidos sin mesa activa del resumen.

## Capabilities

### New Capabilities

- `admin-operations-and-data-reset`: Reset operativo exclusivo de plataforma, métricas del resumen y consistencia de pedidos mostrados en administración.

### Modified Capabilities

- `admin-table-operations-and-reservations`: Gestión intuitiva de reservas, códigos exclusivos, llegada, tolerancias, conflictos y liberación por no presentación.

## Impact

- Paneles `OverviewPanel`, `TableOperationsPanel`, `SettingsPanel` y componentes relacionados.
- APIs de overview, reset, mesas, pedidos y reservas.
- Modelo de reservas, códigos de reserva, estados de llegada/no presentación y ajustes por restaurante.
- Consultas de pedidos para garantizar una única proyección por sesión, mesa o grupo.
- Migraciones Supabase y pruebas de permisos, consistencia, reservas y reset.
