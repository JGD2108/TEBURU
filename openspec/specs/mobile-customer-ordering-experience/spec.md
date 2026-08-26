# mobile-customer-ordering-experience Specification

## Purpose

Ofrece a cada cliente una experiencia de pedido clara, rápida y coherente en teléfonos, desde descubrir un plato hasta revisar sus pedidos y cuenta.

## Requirements

### Requirement: Mobile catalog presents complete dish information

El catálogo de cliente MUST priorizar el uso móvil y mostrar cada plato disponible en una tarjeta vertical con imagen cuando exista, nombre, precio y una acción clara para agregar. Cuando exista una descripción, la tarjeta MUST mostrar un resumen legible de hasta dos líneas. La ausencia de imagen o descripción MUST NOT ocultar el nombre, precio ni acción del plato.

#### Scenario: Customer scans a category on a phone
- **WHEN** un cliente abre una categoría del menú desde un dispositivo móvil
- **THEN** ve tarjetas verticales legibles con nombre y precio para cada plato disponible, y con imagen y resumen de descripción cuando esos datos existan

#### Scenario: Dish has no image or description
- **WHEN** un plato disponible no tiene imagen o descripción publicada
- **THEN** el cliente conserva una tarjeta estable con el nombre, precio y acción para agregar, sin mostrar contenido vacío como si fuera información del plato

#### Scenario: Customer opens a dish detail
- **WHEN** un cliente toca una tarjeta de plato
- **THEN** puede consultar su nombre, descripción completa cuando exista, precio y opciones de personalización antes de agregarlo

### Requirement: Customer order journey preserves dish context

El carrito, los pedidos enviados, el estado de preparación y el resumen de cuenta/división MUST mostrar el nombre, cantidad, precio y estado aplicable de cada plato. La experiencia MUST conservar acciones principales de tamaño táctil y un estado comprensible cuando no existan pedidos o importes.

#### Scenario: Customer reviews cart and submitted orders
- **WHEN** un cliente agrega platos y confirma un pedido
- **THEN** puede distinguir claramente sus artículos del carrito y sus pedidos enviados por nombre, cantidad, precio y estado

#### Scenario: Customer reviews account details
- **WHEN** un cliente abre la cuenta o la división de cuenta
- **THEN** puede relacionar los importes y las opciones de división con los platos y participantes visibles de la mesa

### Requirement: Customer waiter call provides confirmation without repetition

El cliente con una sesión de mesa activa MUST poder solicitar atención del mesero y recibir una confirmación visible. Tras una solicitud exitosa, la interfaz MUST mostrar que el llamado fue enviado y deshabilitar nuevos llamados desde esa vista durante 60 segundos; el servidor MUST mantener la operación idempotente para la mesa y sesión activas.

#### Scenario: Customer sends a waiter call
- **WHEN** un cliente pulsa Llamar al mesero desde una sesión de mesa activa
- **THEN** la mesa queda marcada para atención y el cliente ve una confirmación de que el llamado fue enviado

#### Scenario: Customer attempts a repeated call during cooldown
- **WHEN** el cliente vuelve a abrir o pulsa el control de llamado antes de que termine el intervalo de 60 segundos
- **THEN** la interfaz indica que el llamado ya fue enviado y no emite otra solicitud desde esa vista

#### Scenario: Customer session is no longer active
- **WHEN** un cliente intenta solicitar atención después de que la sesión se cerró o expiró
- **THEN** la solicitud se rechaza sin cambiar el estado de la mesa y la interfaz guía al cliente al acceso de mesa
