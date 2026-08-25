## MODIFIED Requirements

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
