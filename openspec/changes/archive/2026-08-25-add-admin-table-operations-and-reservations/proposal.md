## Why

La operación de mesas todavía separa funciones entre administrador y mesero, y no cubre de forma completa el ciclo de una mesa ocupada por QR, su asignación, reservas, grupos y cierre. Los administradores del restaurante y de plataforma necesitan controlar el salón con reglas consistentes, mientras que los meseros deben poder tomar o liberar mesas sin perder la seguridad de la sesión.

## What Changes

- Permitir que el administrador del restaurante y el superadministrador asignen, reasignen y desasignen meseros de cualquier mesa, incluso ocupada.
- Permitir que los meseros se asignen o retiren de mesas, respetando grupos de mesas y notificando al responsable anterior y al nuevo.
- Ocupar una mesa cuando un cliente escanea su QR o cuando el personal la abre manualmente, generando un código de acceso visible al personal.
- Mantener el código como clave de entrada a la sesión, compartirlo con el cliente y permitir regenerarlo desde el panel.
- Rechazar el acceso por QR durante el horario de una reserva.
- Añadir reservas con cliente, cantidad de personas, inicio, fin y varias mesas agrupadas.
- Añadir estados y vistas operativas para disponibles, ocupadas, reservadas, sin asignar y con pedidos pendientes.
- Permitir acciones masivas de asignación, desasignación, apertura, cierre y reservas, siempre con confirmación.
- Mantener el cierre normal condicionado a que todos los platos hayan sido entregados.
- Permitir cierre forzado únicamente a administradores y superadministradores, con aprobación individual de cada plato pendiente.
- Registrar asignaciones, reasignaciones, aperturas, cierres, reservas y cierres forzados en un historial auditable.

## Capabilities

### New Capabilities

- `admin-table-operations-and-reservations`: Control administrativo del ciclo de vida de mesas, códigos QR, reservas, grupos, acciones masivas, notificaciones y auditoría.

### Modified Capabilities

- `waiter-table-management`: Amplía la gestión de mesas para permitir reasignación administrativa, desasignación voluntaria del mesero, notificaciones de cambios y reglas completas para mesas agrupadas.

## Impact

- Paneles de administrador, superadministrador y mesero.
- APIs de mesas, sesiones, asignaciones, activación, checkout, reservas y administración.
- Modelo de sesiones, códigos de acceso, grupos de mesas, reservas y eventos de auditoría.
- Flujo público de entrada por QR y validación del código de mesa.
- Notificaciones internas de asignación y cambios de responsabilidad.
- Historial operativo y pruebas de permisos, concurrencia, reservas, QR, cierres y acciones masivas.
