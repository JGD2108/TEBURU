## Why

El personal necesita consultar el código de acceso de cualquier mesa activa dentro del restaurante que opera, incluidos los servicios de reserva cuando llega su hora. Los comensales también necesitan una forma compartida y justa de decidir quién pagará el total, sin sustituir las opciones normales de pago dividido.

## What Changes

- Mostrar el código de sesión completo en todas las mesas activas para meseros, administradores de restaurante y administradores de plataforma dentro del restaurante seleccionado.
- Exponer el código de las sesiones creadas desde una reserva solo a partir del inicio efectivo de esa reserva.
- Requerir un nombre de cliente al entrar por QR para que los participantes de la mesa se identifiquen de forma consistente.
- Reemplazar la demostración local de ruleta por una ruleta de pago persistente: cualquier cliente de la mesa puede seleccionar a todos o a un subconjunto de participantes, confirmar la selección y ejecutar un único sorteo aleatorio por sesión.
- Impedir iniciar la ruleta mientras haya artículos sin enviar en el carrito, mostrar el ganador a clientes y personal, y conservar la posibilidad de solicitar pago dividido después del resultado.

## Capabilities

### New Capabilities

- `table-payer-roulette`: Sorteo compartido y persistente para asignar el pago total a un participante seleccionado de una mesa activa.

### Modified Capabilities

- `waiter-table-management`: Visibilidad autorizada y contextual de códigos de sesión para todas las mesas activas.
- `mobile-customer-ordering-experience`: Identidad obligatoria al unirse a una mesa y flujo de pago que integra la ruleta sin eliminar el pago dividido.

## Impact

- Afecta las rutas de sesión, escaneo, cuenta y pago dividido; el salón del personal y la interfaz móvil del cliente.
- Requiere persistir el sorteo y sus participantes, aplicar aislamiento por restaurante/sesión y evitar condiciones de carrera al girar.
- Añade pruebas de autorización, reserva, concurrencia, selección de participantes y experiencia móvil.
