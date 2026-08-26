# waiter-table-management Specification

## Purpose

Permite que los meseros administren su salón de forma segura, viendo todas las mesas y tomando responsabilidad únicamente sobre las mesas que no pertenecen a otro mesero.

## Requirements

### Requirement: Waiters can see the complete restaurant floor

El sistema MUST mostrar al mesero todas las mesas activas de su restaurante, incluyendo mesas disponibles, ocupadas, asignadas a él, asignadas a otro mesero y mesas con pedidos activos. La respuesta MUST conservar el aislamiento por restaurante.

#### Scenario: Waiter sees available and occupied tables
- **WHEN** un mesero abre el panel de salón
- **THEN** ve cada mesa de su restaurante con número, capacidad, estado y mesero asignado cuando exista

#### Scenario: Waiter sees active orders for an occupied table
- **WHEN** una mesa ocupada tiene pedidos no entregados ni cancelados
- **THEN** el mesero puede abrir o expandir la mesa y ver cliente, platos, cantidades, notas y estado de cada pedido

#### Scenario: Waiter cannot see another restaurant's floor
- **WHEN** un mesero solicita el salón
- **THEN** la respuesta no incluye mesas, sesiones ni pedidos de otro restaurante

### Requirement: Waiters can self-assign unowned tables

El sistema MUST permitir que un mesero autenticado se asigne una mesa que no tenga mesero responsable y MUST permitirle retirar voluntariamente su propia asignación. La operación MUST ser atómica, respetar el restaurante y aplicar la responsabilidad a todas las mesas de un grupo. Un mesero MUST poder solicitar una reasignación propia aunque la mesa esté ocupada, pero MUST NOT apropiarse directamente de una mesa asignada a otro mesero.

#### Scenario: Waiter assigns an unowned table
- **WHEN** un mesero solicita asignarse una mesa sin `assigned_waiter_id`
- **THEN** la mesa queda asignada a ese mesero y el panel actualiza sus acciones disponibles

#### Scenario: Waiter removes own assignment
- **WHEN** un mesero solicita retirarse de una mesa que tiene asignada
- **THEN** la mesa o grupo queda sin mesero para que otro pueda tomarlo, sin cerrar la sesión activa

#### Scenario: Waiter can take an occupied unowned table
- **WHEN** un mesero solicita asignarse una mesa ocupada sin responsable
- **THEN** la mesa y su sesión activa quedan asociadas al mesero y puede atenderla

#### Scenario: Waiter cannot take another waiter's table
- **WHEN** un mesero solicita asignarse una mesa que pertenece a otro mesero
- **THEN** el sistema rechaza la operación y mantiene intacta la asignación existente

#### Scenario: Repeated self-assignment is idempotent
- **WHEN** el mesero solicita asignarse nuevamente una mesa que ya le pertenece
- **THEN** la operación tiene éxito sin duplicar ni transferir la asignación

### Requirement: Table actions are limited by ownership

Las acciones de activar, atender pedidos, confirmar entrega, reconocer un llamado y liberar MUST estar disponibles para un mesero únicamente en mesas asignadas a él. El administrador del restaurante y el superadministrador conservan permisos para operar cualquier mesa autorizada, pero el cierre forzado permanece reservado a esos administradores. El reconocimiento de un llamado MUST requerir una sesión de personal autorizada y MUST NOT depender de una cookie o sesión de cliente.

#### Scenario: Waiter activates an assigned available table
- **WHEN** un mesero activa una mesa disponible asignada a él
- **THEN** se crea o actualiza la sesión con ese mesero y la mesa queda ocupada con su PIN

#### Scenario: Waiter cannot activate another waiter's table
- **WHEN** un mesero intenta activar una mesa asignada a otro mesero
- **THEN** la operación es rechazada y la mesa no cambia de estado

#### Scenario: Waiter releases only an owned table
- **WHEN** un mesero libera una mesa cuya sesión le pertenece
- **THEN** la sesión se cierra, los accesos de invitados se revocan y la mesa vuelve a estar disponible

#### Scenario: Waiter cannot release another waiter's table
- **WHEN** un mesero intenta liberar una mesa cuya sesión pertenece a otro mesero
- **THEN** el sistema rechaza la operación y conserva la sesión activa

#### Scenario: Waiter acknowledges a call for an owned table
- **WHEN** el mesero asignado reconoce el llamado de una mesa activa que le pertenece
- **THEN** el llamado queda apagado para la mesa o grupo correspondiente sin requerir una sesión de cliente

#### Scenario: Waiter cannot acknowledge another waiter's call
- **WHEN** un mesero intenta apagar el llamado de una mesa asignada a otro mesero
- **THEN** el sistema rechaza la operación y el llamado permanece activo

#### Scenario: Administrator acknowledges a restaurant call
- **WHEN** un administrador autorizado reconoce el llamado de una mesa de su restaurante
- **THEN** el llamado queda apagado sin afectar mesas de otro restaurante

#### Scenario: Waiter cannot force-close a table
- **WHEN** un mesero intenta cerrar forzosamente una mesa con platos pendientes
- **THEN** la operación se rechaza y la sesión permanece activa

### Requirement: Occupied table assignment keeps session ownership consistent

Cuando un administrador o una operación autorizada asigna una mesa ocupada a un mesero, el sistema MUST mantener consistentes `assigned_waiter_id` y el responsable de la sesión activa. La autoasignación de una mesa ocupada MUST actualizar ambos valores dentro de una operación atómica.

#### Scenario: Self-assignment transfers an occupied session
- **WHEN** un mesero se asigna una mesa ocupada sin responsable
- **THEN** la mesa y su sesión activa quedan asociadas al mesero y este puede atender y liberar la mesa

#### Scenario: Administrator reassigns an occupied session
- **WHEN** un administrador reasigna una mesa ocupada a otro mesero válido
- **THEN** la mesa, su sesión y todas las mesas del grupo quedan asociadas al nuevo mesero

#### Scenario: Assignment does not split grouped tables
- **WHEN** una mesa pertenece a un grupo de mesas con una sesión activa
- **THEN** la asignación conserva una única responsabilidad coherente para todas las mesas del grupo
