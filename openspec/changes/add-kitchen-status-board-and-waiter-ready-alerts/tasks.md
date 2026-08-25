## 1. Tablero de cocina

- [x] 1.1 Revisar y ajustar los nombres visuales de los carriles a `Pedido recibido`, `En preparación` y `Listo`.
- [x] 1.2 Mejorar las tarjetas KDS para destacar mesa y plato, manteniendo cantidad, cliente, notas, prioridad, estación y tiempo.
- [x] 1.3 Confirmar que las transiciones y acciones masivas sigan siendo por `order_item` y no esperen a que el pedido completo esté listo.
- [x] 1.4 Añadir agrupación o filtros visuales por mesa/pedido sin perder el orden por prioridad y tiempo.

## 2. Alertas internas al mesero

- [x] 2.1 Definir la proyección de un plato listo con `order_item_id`, `order_id`, mesa, nombre del plato y mesero responsable.
- [x] 2.2 Conectar el panel del mesero a Realtime y al polling existente para detectar transiciones a `ready` sin duplicar alertas.
- [x] 2.3 Implementar bandeja y contador de alertas pendientes con aviso visual y sonido opcional no bloqueante.
- [x] 2.4 Reconstruir alertas pendientes al cargar desde platos listos no entregados y asociarlas al mesero responsable actual.
- [x] 2.5 Retirar o marcar la alerta al confirmar la entrega, manteniendo las demás alertas independientes.

## 3. Seguridad y experiencia

- [x] 3.1 Aplicar aislamiento por restaurante y mesero responsable en la proyección de alertas.
- [x] 3.2 Mantener el panel usable mientras existen alertas pendientes y no enviar notificaciones externas con el panel cerrado.
- [x] 3.3 Añadir estados vacíos, errores de sincronización y recuperación visual del contador sin bloquear la operación.

## 4. Verificación

- [x] 4.1 Añadir pruebas de transición individual, tablero, deduplicación y alerta por plato listo.
- [x] 4.2 Añadir pruebas de persistencia hasta confirmar entrega, ownership, restauración y no envío externo.
- [x] 4.3 Ejecutar typecheck, lint, pruebas enfocadas, validación OpenSpec, actualización de Graphify y revisión de diferencias.
