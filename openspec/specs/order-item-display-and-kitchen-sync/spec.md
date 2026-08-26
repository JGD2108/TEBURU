# order-item-display-and-kitchen-sync Specification

## Purpose

Garantiza que cada pedido conserve y muestre de forma consistente el plato solicitado, y que cocina reciba las nuevas comandas y sus cambios de estado dentro de un plazo operativo confiable.

## Requirements

### Requirement: Order items preserve the ordered dish name

El sistema SHALL conservar el nombre visible del plato en cada línea de pedido cuando la mesa confirma la orden. Las vistas posteriores MUST poder mostrar ese nombre aunque el registro actual del menú sea modificado, desactivado o ya no pueda resolverse mediante una relación directa.

#### Scenario: New order captures the dish name
- **WHEN** un cliente confirma un pedido con uno o más platos disponibles
- **THEN** cada línea del pedido conserva el nombre del plato mostrado al cliente junto con su cantidad, precio unitario y notas

#### Scenario: Historical order remains readable after menu changes
- **WHEN** el nombre, disponibilidad o relación del plato del menú cambia después de crear el pedido
- **THEN** la línea histórica conserva y muestra el nombre que tenía al momento de la compra

### Requirement: All order-facing views display complete dish information

Las vistas de mesa, administrador, mesero, historial y cocina MUST mostrar el nombre del plato para cada línea de pedido, junto con la cantidad y el estado correspondiente. Una falla al resolver el catálogo actual MUST NOT producir una línea sin nombre si existe el nombre conservado en el pedido.

#### Scenario: Table sees its submitted dish
- **WHEN** una mesa consulta sus pedidos enviados
- **THEN** cada pedido muestra el nombre del plato, cantidad, precio y estado de preparación

#### Scenario: Waiter and administrator see active dish names
- **WHEN** un mesero o administrador consulta las mesas ocupadas y sus pedidos activos
- **THEN** cada pedido muestra los nombres de todos sus platos y no solamente el precio o el estado

#### Scenario: Kitchen ticket identifies the dish and table
- **WHEN** cocina consulta una comanda pendiente o en preparación
- **THEN** cada tarjeta muestra mesa, cliente, cantidad, nombre del plato, notas, prioridad y estaciones aplicables

### Requirement: Kitchen receives and reflects order updates promptly

El sistema MUST notificar o detectar la creación de nuevas líneas de pedido y los cambios de estado de cocina sin depender exclusivamente de una recarga manual. Cuando la conexión Realtime no esté disponible, la pantalla de cocina MUST usar un mecanismo de respaldo con una frecuencia máxima de 10 segundos y MUST indicar el estado de conexión al personal. Cuando un plato pase a Listo, el sistema MUST generar o actualizar una alerta interna no bloqueante para el mesero responsable, limitada al restaurante correcto, hasta que confirme la entrega.

#### Scenario: New order appears in kitchen
- **WHEN** una mesa confirma un pedido válido
- **THEN** la comanda aparece en el carril de nuevos de cocina en un máximo de 10 segundos y conserva el nombre del plato

#### Scenario: Kitchen status change propagates to staff views
- **WHEN** cocina cambia una línea a preparación o lista
- **THEN** la mesa, el mesero y el administrador pueden consultar el nuevo estado sin que el pedido pierda el nombre del plato

#### Scenario: Realtime connection is unavailable
- **WHEN** la conexión Realtime falla, expira o se cierra
- **THEN** cocina muestra el estado sin conexión, continúa consultando cambios automáticamente cada 10 segundos o menos y recupera el estado en vivo cuando la conexión vuelve

#### Scenario: Ready item creates a waiter alert
- **WHEN** cocina cambia un plato a Listo
- **THEN** el mesero responsable recibe una alerta interna con la mesa y el nombre del plato, sin bloquear el panel

#### Scenario: Ready alert remains until delivery confirmation
- **WHEN** el mesero aún no confirma la entrega
- **THEN** la alerta permanece sin leer aunque otros platos del pedido todavía estén en preparación

### Requirement: Order and kitchen data remain tenant-safe

Las consultas y actualizaciones MUST limitarse al restaurante de la sesión o del personal autenticado. El nombre histórico y los detalles de una comanda MUST NOT exponerse a otra mesa, restaurante o usuario no autorizado.

#### Scenario: Staff cannot read another restaurant's ticket
- **WHEN** un usuario autenticado solicita comandas de un restaurante distinto al suyo
- **THEN** el sistema rechaza la solicitud o devuelve únicamente un conjunto vacío sin filtrar datos de la otra organización
