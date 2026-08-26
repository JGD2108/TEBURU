## MODIFIED Requirements

### Requirement: Waiters can see the complete restaurant floor

El sistema MUST mostrar al mesero todas las mesas activas de su restaurante, incluyendo mesas disponibles, ocupadas, asignadas a él, asignadas a otro mesero y mesas con pedidos activos. Para cada mesa con una sesión activa, el sistema MUST mostrar el código de sesión completo al mesero, al administrador del restaurante y al administrador de plataforma dentro del restaurante que tenga seleccionado. La respuesta MUST conservar el aislamiento por restaurante y MUST NOT revelar códigos de mesas inactivas ni de otro restaurante.

#### Scenario: Waiter sees available and occupied tables
- **WHEN** un mesero abre el panel de salón
- **THEN** ve cada mesa de su restaurante con número, capacidad, estado y mesero asignado cuando exista

#### Scenario: Waiter sees active orders for an occupied table
- **WHEN** una mesa ocupada tiene pedidos no entregados ni cancelados
- **THEN** el mesero puede abrir o expandir la mesa y ver cliente, platos, cantidades, notas y estado de cada pedido

#### Scenario: Staff sees each active session code
- **WHEN** un mesero o administrador autorizado consulta el salón de su restaurante
- **THEN** ve el código de sesión completo de cada mesa activa, incluso si la mesa está asignada a otro mesero

#### Scenario: Reservation session code appears at reservation start
- **WHEN** una reserva inicia y activa su sesión de mesa
- **THEN** el personal autorizado del restaurante puede ver el código de esa sesión en el salón

#### Scenario: Future reservation code remains hidden
- **WHEN** la hora de inicio de una reserva todavía no llegó
- **THEN** el salón no muestra un código de sesión anticipado para esa reserva

#### Scenario: Platform administrator is scoped to the selected restaurant
- **WHEN** un administrador de plataforma entra al salón de un restaurante seleccionado
- **THEN** puede ver los códigos de las sesiones activas de ese restaurante y no recibe códigos de otros restaurantes a la vez

#### Scenario: Waiter cannot see another restaurant's floor
- **WHEN** un mesero solicita el salón
- **THEN** la respuesta no incluye mesas, sesiones ni pedidos de otro restaurante
