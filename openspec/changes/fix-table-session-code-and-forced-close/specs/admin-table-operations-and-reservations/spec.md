## MODIFIED Requirements

### Requirement: Table sessions open through QR or staff action

El sistema MUST ocupar una mesa y crear una sesión activa cuando un cliente escanea su QR o cuando un administrador o mesero la abre manualmente. Cada sesión MUST generar un código visible al personal autorizado en Operación y Reservas para cada mesa de la sesión, y el cliente MUST introducir ese código para entrar a la sesión correcta. La respuesta pública del escaneo QR MUST NOT revelar el código de sesión.

#### Scenario: Client scans an available table QR
- **WHEN** un cliente escanea el QR de una mesa disponible
- **THEN** la mesa se ocupa, se crea o actualiza la sesión, y el código de acceso aparece para administradores y meseros autorizados en Operación y Reservas sin exponerse en la respuesta pública del QR

#### Scenario: Staff opens a table manually
- **WHEN** un administrador o mesero autorizado abre una mesa disponible
- **THEN** la mesa queda ocupada con una sesión activa y un código que el personal autorizado puede consultar y entregar al cliente

#### Scenario: Client joins with the session code
- **WHEN** un cliente introduce el código correcto de la mesa escaneada
- **THEN** entra a la sesión activa de esa mesa y puede continuar el flujo de pedido

#### Scenario: Client uses the wrong code
- **WHEN** un cliente introduce un código incorrecto
- **THEN** el acceso se rechaza sin cambiar la sesión ni la mesa, y puede volver a intentarlo

#### Scenario: Staff regenerates a session code
- **WHEN** un administrador solicita regenerar el código de una sesión activa
- **THEN** el código anterior deja de ser válido, el nuevo código se muestra al personal autorizado para todas las mesas de la sesión y la sesión conserva sus pedidos

#### Scenario: Multiple guests scan the same QR
- **WHEN** varios clientes escanean el QR de una misma mesa activa
- **THEN** se les dirige a la misma sesión y se conserva un único código de acceso

### Requirement: Administrators have an operational table board

El sistema MUST mantener Operación y Reservas como la única vista para gestionar mesas, grupos, pedidos y reservas. La creación de reservas MUST iniciarse claramente desde esa vista y no depender de controles ocultos o de otra pantalla. La vista administrativa MUST NOT solicitar notificaciones que estén reservadas para meseros.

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

#### Scenario: Administrative floor does not request waiter notifications
- **WHEN** un administrador abre Salón y Mesas o Operación y Reservas
- **THEN** la interfaz no solicita el recurso de notificaciones exclusivo de meseros ni registra un error de autorización por esa causa

### Requirement: Normal and forced closure preserve order accountability

El sistema MUST impedir el cierre normal de una mesa mientras existan platos no entregados. Solo administradores y superadministradores MUST poder iniciar un cierre forzado, que requiere aprobar cada plato pendiente individualmente antes de liberar la mesa. El cierre forzado MUST completar de forma atómica la entrega administrativa de los platos aprobados, el cierre de la sesión, la liberación de todas las mesas del grupo y el evento de auditoría; si no puede completarse, MUST conservar el estado operativo previo y devolver un motivo accionable.

#### Scenario: Normal closure requires delivered dishes
- **WHEN** un mesero o administrador intenta cerrar una mesa con platos pendientes
- **THEN** el cierre se rechaza y la mesa conserva su sesión activa

#### Scenario: Administrator force-closes item by item
- **WHEN** un administrador inicia un cierre forzado
- **THEN** revisa y aprueba cada plato pendiente individualmente, y solo al finalizar se puede cerrar la sesión y liberar la mesa

#### Scenario: Forced close completes the entire group atomically
- **WHEN** un administrador confirma un cierre forzado con todos los platos pendientes aprobados y un motivo válido
- **THEN** los platos quedan registrados como entregados administrativamente, los pedidos y la sesión se cierran, todas las mesas del grupo quedan disponibles y se registra una única auditoría de cierre forzado

#### Scenario: Forced close failure keeps the table operable
- **WHEN** cualquier actualización necesaria para el cierre forzado falla
- **THEN** la sesión, pedidos, platos y mesas permanecen en su estado previo, y el administrador recibe un error que identifica la operación rechazada sin exponer detalles internos

#### Scenario: Waiter cannot force-close
- **WHEN** un mesero intenta iniciar un cierre forzado
- **THEN** la operación se rechaza y la sesión permanece activa

### Requirement: Table operations are auditable and notify responsibility changes

El sistema MUST registrar asignaciones, reasignaciones, desasignaciones, aperturas, regeneraciones de código, reservas, cierres y cierres forzados con actor, fecha, restaurante, mesa o grupo y motivo cuando aplique. Una reasignación MUST notificar internamente al mesero anterior y al nuevo mientras su panel esté abierto; las notificaciones de asignación MUST solicitarse solo desde una sesión de mesero autorizada.

#### Scenario: Reassignment notifies both waiters
- **WHEN** una mesa cambia de un mesero a otro
- **THEN** ambos meseros reciben un aviso interno que identifica la mesa, el cambio y su nueva responsabilidad

#### Scenario: Operation appears in audit history
- **WHEN** una operación administrativa de mesa termina correctamente
- **THEN** aparece en el historial con el actor, momento, operación, alcance y resultado

#### Scenario: Platform administrator performs a tenant operation
- **WHEN** un superadministrador opera un restaurante sin pertenecer a su tabla de personal
- **THEN** la operación conserva su identidad autenticada en la auditoría sin crear una referencia de personal inválida ni impedir la transacción

#### Scenario: Failed operation is not recorded as successful
- **WHEN** una operación falla o es rechazada
- **THEN** no se registra como cambio exitoso ni deja asignaciones, sesiones o reservas parcialmente modificadas

#### Scenario: Unauthorized notification request is avoided
- **WHEN** una vista administrativa carga datos operativos
- **THEN** no intenta consultar notificaciones destinadas únicamente a un mesero, mientras un mesero autenticado conserva acceso a sus propias notificaciones
