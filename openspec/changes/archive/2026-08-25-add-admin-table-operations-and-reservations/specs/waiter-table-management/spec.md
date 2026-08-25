## MODIFIED Requirements

### Requirement: Waiters can self-assign unowned tables

El sistema MUST permitir que un mesero autenticado se asigne una mesa que no tenga mesero responsable y MUST permitirle retirar voluntariamente su propia asignación. La operación MUST ser atómica, respetar el restaurante y aplicar la responsabilidad a todas las mesas de un grupo. Un mesero MUST poder solicitar una reasignación propia aunque la mesa esté ocupada, pero MUST NOT apropiarse directamente de una mesa asignada a otro mesero.

#### Scenario: Waiter assigns an unowned table
- **WHEN** un mesero solicita asignarse una mesa sin `assigned_waiter_id`
- **THEN** la mesa, su sesión activa y las mesas agrupadas quedan asignadas a ese mesero

#### Scenario: Waiter removes own assignment
- **WHEN** un mesero solicita retirarse de una mesa que tiene asignada
- **THEN** la mesa o grupo queda sin mesero para que otro pueda tomarlo, sin cerrar la sesión activa

#### Scenario: Waiter can take an occupied unowned table
- **WHEN** un mesero solicita asignarse una mesa ocupada sin responsable
- **THEN** la mesa y su sesión activa quedan asociadas al mesero y puede atenderla

#### Scenario: Waiter cannot take another waiter's table
- **WHEN** un mesero solicita asignarse una mesa que pertenece a otro mesero
- **THEN** la operación se rechaza y la asignación existente permanece intacta

#### Scenario: Repeated self-assignment is idempotent
- **WHEN** el mesero solicita asignarse nuevamente una mesa que ya le pertenece
- **THEN** la operación tiene éxito sin duplicar ni transferir la asignación

### Requirement: Table actions are limited by ownership

Las acciones de activar, atender pedidos, confirmar entrega y liberar MUST estar disponibles para un mesero únicamente en mesas asignadas a él. El administrador del restaurante y el superadministrador conservan permisos para operar cualquier mesa autorizada, pero el cierre forzado permanece reservado a esos administradores.

#### Scenario: Waiter activates an assigned available table
- **WHEN** un mesero activa una mesa disponible asignada a él
- **THEN** se crea o actualiza la sesión con ese mesero y la mesa queda ocupada con su código

#### Scenario: Waiter cannot activate another waiter's table
- **WHEN** un mesero intenta activar una mesa asignada a otro mesero
- **THEN** la operación se rechaza y la mesa no cambia de estado

#### Scenario: Waiter releases an owned table
- **WHEN** un mesero libera una mesa cuya sesión y grupo le pertenecen
- **THEN** la sesión se cierra, los accesos de invitados se revocan y el grupo vuelve a estar disponible

#### Scenario: Waiter releases only an owned table
- **WHEN** un mesero libera una mesa cuya sesión le pertenece
- **THEN** la sesión se cierra, los accesos de invitados se revocan y la mesa vuelve a estar disponible

#### Scenario: Waiter cannot release another waiter's table
- **WHEN** un mesero intenta liberar una mesa cuya sesión pertenece a otro mesero
- **THEN** el sistema rechaza la operación y conserva la sesión activa

#### Scenario: Waiter cannot force-close a table
- **WHEN** un mesero intenta cerrar forzosamente una mesa con platos pendientes
- **THEN** la operación se rechaza y la sesión permanece activa

### Requirement: Occupied table assignment keeps session ownership consistent

Cuando un administrador, superadministrador o mesero autorizado asigna una mesa ocupada, el sistema MUST mantener consistentes `assigned_waiter_id` y el responsable de la sesión activa. Las mesas agrupadas MUST conservar una única responsabilidad coherente y una reasignación MUST actualizar el grupo completo dentro de una operación atómica.

#### Scenario: Administrator reassigns an occupied session
- **WHEN** un administrador reasigna una mesa ocupada a otro mesero válido
- **THEN** la mesa, su sesión y todas las mesas del grupo quedan asociadas al nuevo mesero

#### Scenario: Waiter self-assigns an occupied unowned session
- **WHEN** un mesero se asigna una mesa ocupada sin responsable
- **THEN** la mesa y su sesión activa quedan asociadas al mesero y este puede atender y liberar la mesa

#### Scenario: Self-assignment transfers an occupied session
- **WHEN** un mesero se asigna una mesa ocupada sin responsable
- **THEN** la mesa y su sesión activa quedan asociadas al mesero y este puede atender y liberar la mesa

#### Scenario: Assignment does not split grouped tables
- **WHEN** una mesa pertenece a un grupo con sesión activa y cambia su responsable
- **THEN** todas las mesas del grupo conservan la misma sesión y responsabilidad
