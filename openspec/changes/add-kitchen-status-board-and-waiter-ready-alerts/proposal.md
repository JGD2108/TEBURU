## Why

Aunque cocina ya puede cambiar el estado individual de un plato, el flujo necesita una vista operacional más clara para saber qué está recibido, qué se está preparando y qué está listo para retirar. El mesero también necesita enterarse de cada plato listo sin perder la posibilidad de seguir trabajando en el panel.

## What Changes

- Organizar el KDS en tres estados visibles: Pedido recibido, En preparación y Listo.
- Mostrar en cada tarjeta el plato, cantidad, mesa, cliente, notas, prioridad, estación y tiempo transcurrido.
- Mantener el seguimiento por plato, de modo que un plato pueda quedar listo aunque otros platos de la misma mesa sigan en preparación.
- Enviar al mesero una alerta interna cuando un plato pase a Listo, identificando el plato y la mesa.
- Mantener las alertas sin leer hasta que el mesero confirme la entrega.
- Mostrar las alertas como bandeja, contador y aviso visual/sonoro no bloqueante dentro del panel del mesero.
- Evitar notificaciones del navegador o alertas cuando el panel esté cerrado.
- Añadir pruebas de transición, actualización en tiempo real, alertas pendientes y confirmación de entrega.

## Capabilities

### New Capabilities

- `kitchen-status-board-and-waiter-alerts`: Tablero de estados por plato y alertas internas al mesero para platos listos.

### Modified Capabilities

- `order-item-display-and-kitchen-sync`: Las transiciones de cocina y la sincronización de pedidos ahora también deben producir alertas internas para el mesero responsable.

## Impact

- Panel KDS y sus columnas, tarjetas y acciones de transición.
- Panel del mesero y estado de alertas pendientes.
- Eventos Realtime de `order_items` y recarga de pedidos/salón.
- APIs o proyecciones necesarias para asociar plato listo con mesa y mesero responsable.
- Persistencia o estrategia de deduplicación de alertas hasta confirmar entrega.
- Pruebas de componentes, rutas y flujo completo de cocina a mesero.
