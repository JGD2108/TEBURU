## Purpose

Permite que los comensales de una mesa activa elijan de forma compartida y verificable quién asumirá el total, sin convertir el sorteo en un cobro automático.

## ADDED Requirements

### Requirement: A table session has one shared payer roulette result

El sistema MUST permitir que cualquier cliente autenticado de una sesión de mesa activa seleccione a todos los clientes registrados o a un subconjunto explícito de ellos, revise la selección y confirme el giro. El servidor MUST elegir aleatoriamente un ganador entre participantes válidos con nombre y persistir una única resolución por sesión, de forma atómica. El resultado MUST incluir el total facturable de pedidos enviados, permanecer visible para todos los clientes de la sesión y para el personal autorizado del restaurante, y MUST NOT crear un cobro ni impedir posteriormente las opciones normales de pago dividido.

#### Scenario: Customer confirms an all-participant roulette
- **WHEN** un cliente de una mesa activa selecciona a todos los participantes con nombre, revisa la confirmación y gira la ruleta sin artículos pendientes en su carrito
- **THEN** el sistema guarda un único ganador aleatorio y el total facturable de la sesión, y todos los clientes y el personal autorizado pueden ver el mismo resultado

#### Scenario: Customer chooses a subset of participants
- **WHEN** un cliente selecciona únicamente algunos clientes registrados y confirma el giro
- **THEN** el ganador pertenece exclusivamente al subconjunto confirmado y el resultado identifica a los participantes del sorteo

#### Scenario: Pending cart blocks the initiating customer
- **WHEN** el cliente que inicia la ruleta tiene artículos todavía sin enviar en su carrito
- **THEN** la interfaz no permite llegar al giro y explica que debe enviar o eliminar esos artículos primero

#### Scenario: Concurrent roulette attempts resolve once
- **WHEN** dos clientes intentan confirmar una ruleta para la misma sesión activa al mismo tiempo
- **THEN** solo una resolución se persiste y ambas vistas reciben el mismo resultado guardado

#### Scenario: Existing result remains authoritative
- **WHEN** cualquier cliente vuelve a abrir la cuenta después de que la sesión ya tiene un resultado de ruleta
- **THEN** puede consultar el ganador y los participantes guardados, pero no puede ejecutar un segundo giro

#### Scenario: Normal payment alternatives remain available
- **WHEN** la ruleta ya escogió un ganador y los clientes deciden pagar de otra manera
- **THEN** pueden seguir solicitando los modos existentes de pago por consumos, partes iguales o monto personalizado

#### Scenario: Foreign or inactive participants are rejected
- **WHEN** un cliente intenta incluir una persona de otra sesión, una sesión cerrada o un participante sin nombre
- **THEN** el sistema rechaza el intento sin crear ni modificar un resultado de ruleta
