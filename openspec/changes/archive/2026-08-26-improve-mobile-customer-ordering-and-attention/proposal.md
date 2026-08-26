## Why

Los clientes hacen sus pedidos desde dispositivos móviles, pero el catálogo actual no garantiza una jerarquía visual que haga visibles el nombre, la descripción y la acción de agregar. Además, el mesero recibe un `401` al intentar apagar un llamado porque la interfaz de personal usa un endpoint reservado a sesiones de cliente.

## What Changes

- Rediseñar la experiencia de pedidos del cliente para móvil con tarjetas verticales que muestren de forma legible imagen, nombre, descripción resumida, precio y una acción principal para agregar.
- Añadir un detalle de plato accesible al tocar una tarjeta, con descripción completa y opciones de personalización antes de agregar.
- Unificar la presentación de información y estados en catálogo, carrito, pedidos enviados y cuenta/división de cuenta.
- Confirmar el llamado al mesero en la interfaz del cliente y aplicar un estado temporal que evite solicitudes repetidas.
- Crear una operación de personal para apagar un llamado que autorice solo al mesero responsable de la mesa o a un administrador del restaurante; conservar el endpoint de cliente exclusivamente para crear llamados.
- Añadir cobertura de regresión para datos de platos incompletos, interacción móvil, permisos y estados de llamado.

## Capabilities

### New Capabilities

- `mobile-customer-ordering-experience`: Experiencia de pedido móvil completa, legible y coherente desde el catálogo hasta la cuenta.

### Modified Capabilities

- `waiter-table-management`: Autoriza el reconocimiento de llamados de mesa para el mesero responsable o un administrador, sin abrir el control a otro personal.

## Impact

- Afecta la pantalla de cliente bajo `/t/[table_id]/menu`, sus estilos y sus estados de catálogo, carrito, pedidos y cuenta.
- Afecta el endpoint de atención de mesa, el panel de meseros y las validaciones de sesión/rol asociadas.
- Reutiliza el catálogo público y los contratos de pedidos existentes; no requiere cambios de esquema previstos.
