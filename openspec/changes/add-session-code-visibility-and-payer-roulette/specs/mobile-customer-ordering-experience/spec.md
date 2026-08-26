## ADDED Requirements

### Requirement: Customers identify themselves before joining a table session

El sistema MUST requerir un nombre no vacío y legible antes de registrar a un cliente mediante el QR o código de una mesa. La identidad registrada MUST estar disponible como participante de la sesión para los pedidos, la cuenta, el pago dividido y la ruleta de pago.

#### Scenario: Customer joins with a name
- **WHEN** una persona escanea el QR de una mesa activa e ingresa un nombre válido
- **THEN** queda registrada como participante identificable de esa sesión y puede acceder al menú y a la cuenta

#### Scenario: Customer omits a name
- **WHEN** una persona intenta entrar a una mesa sin proporcionar un nombre válido
- **THEN** el acceso no se completa y la interfaz solicita ingresar un nombre antes de continuar
