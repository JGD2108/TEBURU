## Why

Los pedidos creados desde una mesa no muestran de forma confiable el nombre del plato en la mesa, el administrador, el mesero ni la cocina. Además, la pantalla de cocina puede quedar desactualizada cuando Realtime no está disponible, impidiendo que el personal identifique qué pidió cada mesa y cuándo debe atenderlo.

## What Changes

- Conservar en cada línea de pedido una instantánea del nombre del plato al momento de confirmar la orden.
- Usar el nombre histórico como fuente principal o respaldo en las vistas de mesa, administrador, mesero, historial y cocina.
- Mantener la cantidad, precio, notas, mesa y cliente asociados a cada comanda visible para cocina.
- Hacer que la actualización de nuevas comandas y cambios de estado en cocina tenga un mecanismo Realtime verificable y un polling de respaldo de corta duración.
- Añadir pruebas para nombres de platos, pedidos recién creados y actualización de estados en cocina.

## Capabilities

### New Capabilities

- `order-item-display-and-kitchen-sync`: Conservación y visualización consistente de las líneas de pedido, junto con la recepción y actualización oportuna de comandas en cocina.

### Modified Capabilities

<!-- No existing capability spec currently defines this behavior. -->

## Impact

- Base de datos: migración de `order_items` para almacenar el nombre histórico del plato.
- Creación de pedidos: captura del nombre junto con el precio vigente.
- APIs de pedidos, salón, historial y KDS: consultas con respaldo histórico y validación de datos completos.
- Interfaces de mesa, administrador, mesero y cocina.
- Supabase Realtime y pruebas de integración/componentes.
