## MODIFIED Requirements

### Requirement: Reservations control scheduled table access

El sistema MUST permitir gestionar reservas desde una vista intuitiva con cliente, cantidad de personas, inicio, fin, mesas agrupadas, estado y código exclusivo. El código de reserva MUST generarse al crearla y solo servir para esa reserva y sus mesas. Durante la ventana permitida, el cliente MUST escanear el QR de una mesa reservada e introducir el código de reserva para marcar llegada y abrir la sesión; el código normal de la mesa no MUST permitir el acceso a esa reserva.

#### Scenario: Administrator creates an identifiable reservation
- **WHEN** un administrador abre la vista de reservas, pulsa «Nueva reserva», completa datos y selecciona mesas
- **THEN** la reserva se crea, muestra su horario, mesas, estado y código exclusivo

#### Scenario: Reservation can be created for a currently occupied table
- **WHEN** un administrador reserva una mesa ocupada actualmente para un horario futuro
- **THEN** la reserva se guarda si no existe otro conflicto horario y el sistema indica que la sesión actual debe resolverse antes de la ventana de reserva

#### Scenario: Create a reservation for grouped tables
- **WHEN** un administrador crea una reserva con varias mesas
- **THEN** todas las mesas quedan vinculadas a la reserva y muestran el horario, cliente y cantidad de personas

#### Scenario: Guest validates a reservation at its table
- **WHEN** un cliente escanea el QR de una mesa reservada dentro de la ventana permitida e introduce su código exclusivo
- **THEN** el sistema valida código, reserva, mesa y horario, marca la reserva como llegada y abre la sesión de esa reserva

#### Scenario: QR access during reservation is rejected
- **WHEN** un cliente escanea una mesa durante el horario de una reserva activa sin validar el código exclusivo correcto
- **THEN** el acceso se rechaza y el personal puede consultar que la mesa está reservada

#### Scenario: Reservation code cannot be reused elsewhere
- **WHEN** un cliente usa el código de una reserva en otra mesa, restaurante o reserva
- **THEN** el acceso se rechaza sin abrir sesión ni cambiar el estado de la reserva

#### Scenario: Reservation and session credentials are separated
- **WHEN** el cliente valida correctamente una reserva
- **THEN** el sistema marca la llegada, genera un código de sesión distinto y nunca almacena el código de reserva como código de acceso de la mesa o de la sesión

#### Scenario: Reservation code cannot join an existing session
- **WHEN** un cliente intenta usar el código de reserva directamente para unirse a una sesión ya abierta
- **THEN** el acceso se rechaza porque el código de reserva solo sirve para validar esa reserva durante su ventana

#### Scenario: Session credential expires with the session
- **WHEN** la sesión reservada se cierra o la mesa se libera
- **THEN** su código de sesión queda invalidado y no puede abrir ni recuperar otra sesión

#### Scenario: Invalid reservation attempts are bounded and private
- **WHEN** se presentan códigos inválidos repetidamente o se consulta una mesa no vinculada
- **THEN** el sistema registra y limita los intentos, no revela si existe otra reserva y no expone códigos de acceso de mesas ajenas

#### Scenario: Reservation window starts before the scheduled time
- **WHEN** llega el intervalo configurable de apertura anticipada
- **THEN** el cliente puede validar el QR y código de su reserva según las demás condiciones operativas

#### Scenario: Table becomes operable outside reservation window
- **WHEN** la hora actual está fuera del intervalo reservado
- **THEN** la mesa puede abrirse o recibir acceso por QR según sus demás condiciones operativas

#### Scenario: Occupied table triggers a restaurant warning
- **WHEN** comienza la ventana permitida de una reserva y alguna mesa continúa ocupada
- **THEN** administradores y meseros reciben una advertencia operativa y el sistema no cierra la sesión anterior automáticamente

#### Scenario: No-show releases reservation tables
- **WHEN** termina el tiempo de tolerancia posterior al inicio sin llegada válida
- **THEN** la reserva se marca como no presentada, sus mesas quedan disponibles para otros clientes y el evento queda en historial

#### Scenario: Staff manages the reservation lifecycle
- **WHEN** un administrador de restaurante, administrador de plataforma o mesero autorizado abre una reserva
- **THEN** puede crear, editar, confirmar, marcar llegada, cancelar, marcar no presentada, liberar, reprogramar y consultar su historial; cocina no puede hacerlo

### Requirement: Administrators have an operational table board

El sistema MUST mantener Operación y Reservas como la única vista para gestionar mesas, grupos, pedidos y reservas. La creación de reservas MUST iniciarse claramente desde esa vista y no depender de controles ocultos o de otra pantalla.

#### Scenario: Administrator starts a new reservation
- **WHEN** el administrador abre la sección Reservas y pulsa «Nueva reserva»
- **THEN** se abre un formulario que permite seleccionar horario, cliente, personas y mesas sin tener que descubrir primero una selección oculta

#### Scenario: Administrator filters the floor by operational state
- **WHEN** un administrador selecciona un filtro de estado o mesero
- **THEN** la vista muestra únicamente las mesas coincidentes sin perder su asignación, grupo, sesión ni pedidos relevantes

#### Scenario: Administrator performs bulk table actions
- **WHEN** un administrador selecciona varias mesas compatibles
- **THEN** puede asignar, desasignar, abrir, cerrar o reservar el conjunto con una confirmación previa

#### Scenario: Incompatible bulk action is rejected
- **WHEN** una acción masiva mezcla mesas de grupos incompatibles, reservas activas o estados que no permiten la operación
- **THEN** el sistema explica el conflicto y no aplica cambios parciales

#### Scenario: Operational panel owns detailed table work
- **WHEN** el administrador consulta mesas o pedidos
- **THEN** Operación y Reservas muestra la información detallada y Resumen General no duplica esas tarjetas ni acciones
