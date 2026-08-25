## Context

Actualmente `order_items` conserva `menu_item_id` y `unit_price`, mientras que las pantallas reconstruyen el nombre mediante consultas al catálogo. El KDS consulta `order_items` con un JOIN al menú y usa Realtime con un polling de respaldo de 60 segundos. La propuesta y la especificación definen el comportamiento esperado; este documento fija la estrategia técnica.

## Goals / Non-Goals

**Goals:**

- Hacer que el nombre de cada plato sea inmutable dentro del historial del pedido.
- Mantener compatibilidad con pedidos existentes durante la migración.
- Entregar comandas nuevas y cambios de estado al KDS con latencia operativa acotada.
- Mantener los filtros por estación, control de versión y aislamiento por restaurante.

**Non-Goals:**

- Rediseñar el menú, las estaciones o el flujo de publicación de platos.
- Cambiar las reglas de precios, impuestos, pagos o división de cuenta.
- Introducir una cola externa o reemplazar Supabase Realtime.

## Decisions

### 1. Snapshot del nombre en `order_items`

Agregar una columna no nula después de una migración compatible, poblarla para pedidos existentes desde `menu_items` y capturarla en la misma transacción que crea el pedido. Se elige este enfoque frente a depender siempre del JOIN porque los pedidos son históricos y deben seguir siendo legibles aunque el catálogo cambie.

Durante la transición, las consultas usarán el nombre almacenado y un fallback controlado al nombre del catálogo para datos antiguos o casos de migración parcial. La creación de nuevos pedidos no permitirá líneas sin nombre.

### 2. Contrato uniforme de respuesta

Las APIs de pedidos, salón, historial y KDS expondrán un campo normalizado para el nombre del plato. Las pantallas consumirán ese campo de forma consistente, evitando que cada interfaz dependa de alias distintos como `item`, `menu_item` o `menu_items.name`.

### 3. Realtime más polling corto

El KDS conservará sus suscripciones a `order_items` y tablas de estaciones, verificará que `order_items` esté en la publicación Realtime y reducirá el polling de respaldo a 10 segundos. El polling no sustituye la señal de conexión: la interfaz seguirá mostrando si está en vivo, conectando o sin conexión.

### 4. Compatibilidad y seguridad

La migración se ejecutará en dos fases lógicas: añadir/poblar la columna y luego imponer la captura para nuevas órdenes. Todas las consultas conservarán los filtros por `restaurant_id`; las actualizaciones de KDS seguirán usando control optimista por `version`.

## Risks / Trade-offs

- [Riesgo] Pedidos antiguos podrían no tener nombre durante el despliegue → Poblar la columna con una migración y usar fallback temporal al catálogo; registrar cualquier fila irreconciliable.
- [Riesgo] Polling cada 10 segundos aumenta consultas cuando Realtime está activo → Mantener una sola consulta ligera, detenerla cuando la pantalla se desmonta y conservar Realtime como canal principal.
- [Riesgo] Cambios de alias pueden romper consumidores existentes → Añadir el campo normalizado sin retirar inmediatamente los alias usados por las pantallas hasta completar las pruebas.
- [Riesgo] Eventos Realtime duplicados pueden causar recargas repetidas → Agrupar eventos con un temporizador corto y mantener la carga idempotente.
