## Context

El KDS ya mantiene estados por `order_items` y actualiza la pantalla mediante Realtime con polling de respaldo. La vista de cocina ya contiene carriles y tarjetas, mientras que el panel del mesero consulta el salón y puede confirmar entregas, pero no mantiene una cola de avisos pendientes para platos listos.

## Goals / Non-Goals

**Goals:**

- Hacer explícito el flujo visual de recibido, preparación y listo por plato.
- Asociar cada plato listo con mesa, pedido y mesero responsable.
- Mostrar alertas internas persistentes y no bloqueantes hasta la confirmación de entrega.
- Evitar duplicados cuando Realtime y polling detecten el mismo cambio.

**Non-Goals:**

- Notificaciones push, correo, SMS o alertas cuando el panel esté cerrado.
- Cambiar la lógica de estaciones, prioridades o SLA del KDS.
- Esperar a que todos los platos de una mesa estén listos para avisar.

## Decisions

### 1. El tablero conserva el modelo por plato

Se mantendrán tres carriles por `order_item`: `pending` se presentará como Pedido recibido, `preparing` como En preparación y `ready` como Listo. Esto permite que cada plato avance de forma independiente y evita ocultar un plato listo detrás del resto del pedido.

### 2. La alerta será interna y no bloqueante

El panel del mesero tendrá un contador y una bandeja de alertas pendientes. El aviso podrá incluir un sonido breve y una tarjeta visual, pero no usará `alert()`, modal obligatorio ni bloqueo de navegación. La alerta se conservará hasta que la acción de confirmar entrega actualice el pedido.

### 3. Dedupe por línea de pedido y transición a listo

Cada alerta se identificará por `order_item_id` y la transición que la produjo. Reprocesar el mismo evento Realtime o polling no creará duplicados. Si cambia el mesero responsable, la proyección debe resolver el responsable actual antes de mostrar la alerta.

### 4. Persistencia proporcional al alcance

Como la alerta solo debe existir mientras el panel está abierto, la primera implementación puede mantener la cola en memoria del panel y reconstruirla desde los platos `ready` no entregados al cargar. Si se necesita conservar alertas después de cerrar o entre dispositivos, se requerirá una tabla de notificaciones en una propuesta posterior.

### 5. Actualización del mesero

El panel del mesero escuchará cambios de `order_items` y recargará el salón de forma agrupada. Al detectar la transición a `ready`, incorporará una alerta solo si la mesa pertenece al mesero actual. La confirmación de entrega eliminará o marcará como leída la alerta asociada.

## Risks / Trade-offs

- [Riesgo] El polling y Realtime generan dos alertas → Dedupe por `order_item_id` y estado ready antes de insertar en la cola.
- [Riesgo] El mesero cambia de mesa o responsable mientras la alerta está abierta → Revalidar ownership al cargar y al confirmar entrega.
- [Riesgo] Muchos platos listos saturan la pantalla → Contador compacto, bandeja ordenada por hora/mesa y acceso directo a la mesa.
- [Riesgo] Recargar la vista borra alertas vistas pero no entregadas → Reconstruir pendientes desde líneas ready con pedido no entregado.

## Migration Plan

No se requiere una migración de esquema para la cola en memoria. Se ampliarán los contratos de lectura del KDS/salón si falta algún dato de mesa o responsable, se conectarán los eventos Realtime y se actualizarán los componentes. La reversión puede retirar la bandeja de alertas sin cambiar los estados existentes de `order_items`.
