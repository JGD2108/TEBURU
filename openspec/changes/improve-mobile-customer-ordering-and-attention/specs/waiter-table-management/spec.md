## MODIFIED Requirements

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
