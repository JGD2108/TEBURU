## Why

El mesero no puede operar el salón porque la vista solo recibe mesas previamente asignadas, ocultando las mesas disponibles y las ocupadas sin responsable. Además, la asignación propia está reservada al administrador, aunque el flujo operativo requiere que cada mesero pueda tomar una mesa libre y atenderla sin acceder a mesas de otros meseros.

## What Changes

- Mostrar al mesero todas las mesas de su restaurante, indicando si están disponibles, ocupadas o con pedidos activos.
- Permitir que un mesero se asigne de forma segura una mesa sin asignar, sin poder apropiarse de una mesa de otro mesero.
- Mostrar los pedidos activos de una mesa ocupada con cliente, plato, cantidad, notas y estado.
- Permitir activar y liberar mesas únicamente cuando estén sin asignar o asignadas al mesero actual.
- Actualizar el mesero responsable de la sesión cuando una mesa ocupada se asigne al mesero actual.
- Mantener la vista del administrador y sus acciones actuales sin ampliar permisos de meseros sobre otras mesas.
- Añadir pruebas de visibilidad, autoasignación, pedidos activos, transferencia de sesión y restricciones de liberación.

## Capabilities

### New Capabilities

- `waiter-table-management`: Visibilidad del salón y gestión segura de mesas por parte del mesero.

### Modified Capabilities

<!-- No existing capability spec currently defines waiter table management. -->

## Impact

- API del salón y consultas de mesas activas.
- Nuevo flujo autorizado de autoasignación de mesa para meseros.
- Activación y liberación de mesas con comprobación de propietario.
- Panel de mesero y componentes de gestión de mesas.
- Sesiones activas, pedidos visibles y aislamiento por restaurante.
- Pruebas de rutas, permisos y componentes.
