## Purpose

Organiza el trabajo de cocina por estados individuales de plato y mantiene informado al mesero responsable cuando un plato específico está listo para entregar.

## ADDED Requirements

### Requirement: Kitchen displays an organized item status board

El sistema MUST mostrar un tablero de cocina con tres estados visibles: Pedido recibido, En preparación y Listo. Cada tarjeta MUST representar un plato individual y mostrar nombre, cantidad, mesa, cliente, notas, prioridad, estación y tiempo transcurrido.

#### Scenario: Kitchen sees a new item in the received lane
- **WHEN** una mesa confirma un plato
- **THEN** cocina ve una tarjeta del plato en `Pedido recibido` con la mesa y el nombre claramente visibles

#### Scenario: Kitchen advances one item independently
- **WHEN** cocina marca un plato como En preparación o Listo
- **THEN** solo ese plato cambia de columna y los demás platos del mismo pedido conservan su propio estado

#### Scenario: Kitchen can identify ready items for pickup
- **WHEN** un plato está en estado Listo
- **THEN** su tarjeta conserva la mesa, el nombre del plato y una indicación clara de que espera retiro

### Requirement: Waiter receives non-blocking ready-item alerts

El sistema MUST mostrar al mesero responsable una alerta interna cuando uno de sus platos pase a Listo. La alerta MUST identificar la mesa y el plato, y MUST permanecer sin leer hasta que el mesero confirme la entrega. La alerta no puede bloquear la navegación ni las demás acciones del panel.

#### Scenario: Waiter is alerted when one item becomes ready
- **WHEN** cocina cambia un plato a Listo
- **THEN** el mesero responsable ve una alerta como `Mesa X · Plato Y listo`, aunque otros platos del mismo pedido aún no estén listos

#### Scenario: Alert remains pending while waiter continues working
- **WHEN** aparece una alerta de plato listo y el mesero navega o realiza otra acción en el panel
- **THEN** la alerta permanece en el contador o bandeja de pendientes y no impide continuar trabajando

#### Scenario: Waiter confirms delivery
- **WHEN** el mesero confirma la entrega del pedido que contiene el plato listo
- **THEN** la alerta correspondiente deja de estar pendiente y el plato queda registrado como entregado

#### Scenario: No browser notification is sent while panel is closed
- **WHEN** un plato pasa a Listo mientras el panel del mesero no está abierto
- **THEN** el sistema no envía una notificación del navegador ni una alerta externa

### Requirement: Ready alerts are scoped to responsible waiters

Las alertas MUST entregarse únicamente al mesero responsable de la mesa o sesión y MUST respetar el restaurante del usuario. Un administrador puede consultar la información operativa según sus permisos, pero una alerta de mesero no puede filtrarse a otro restaurante o mesero.

#### Scenario: Other waiter does not receive the alert
- **WHEN** el plato listo pertenece a una mesa asignada a otro mesero
- **THEN** el mesero no responsable no recibe esa alerta como propia

#### Scenario: Alert follows the current responsible waiter
- **WHEN** la responsabilidad de la mesa cambia antes de que se confirme la entrega
- **THEN** la alerta pendiente queda asociada al responsable actual sin duplicar avisos para el mesero anterior
