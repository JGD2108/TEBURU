## Purpose

Concentra la administración operativa en una fuente de datos coherente y ofrece al administrador de plataforma un reset seguro para restaurar el estado operativo de un restaurante sin borrar su configuración estructural.

## ADDED Requirements

### Requirement: Platform administrators can reset restaurant operations

El sistema MUST mostrar y permitir ejecutar el reset únicamente al administrador de plataforma sobre el restaurante seleccionado. El reset MUST limpiar sesiones abiertas y cerradas, pedidos, platos, clientes de mesa, divisiones de cuenta, asignaciones operativas, llamados, notificaciones, reservas y eventos operativos del restaurante, conservando menú, mesas, grupos, staff, configuración y códigos QR.

#### Scenario: Platform administrator resets a selected restaurant
- **WHEN** el administrador de plataforma confirma el reset del restaurante seleccionado
- **THEN** todos los datos operativos del restaurante se eliminan en una transacción y las mesas quedan disponibles sin alterar menú, mesas, grupos, staff, configuración ni QR

#### Scenario: Restaurant administrator cannot reset data
- **WHEN** un administrador de restaurante intenta ejecutar el reset
- **THEN** el servidor rechaza la operación y no cambia ningún dato

#### Scenario: Reset failure does not partially delete data
- **WHEN** una parte del reset falla
- **THEN** la transacción se revierte y los datos operativos permanecen consistentes

### Requirement: General overview contains metrics only

El resumen general MUST mostrar únicamente métricas agregadas del restaurante seleccionado, sin tarjetas de pedidos, mesas, reservas o acciones que dupliquen la vista operativa.

#### Scenario: Administrator opens the general overview
- **WHEN** un administrador abre Resumen General
- **THEN** ve solo métricas de ocupación, pedidos activos, llamados y personal, sin un listado operativo duplicado

### Requirement: Administrative order projections are consistent with active tables

Las proyecciones administrativas MUST mostrar cada pedido una sola vez, asociado a su sesión y mesa o grupo activo. Los pedidos de sesiones cerradas, sesiones inexistentes o mesas sin sesión activa MUST quedar fuera de las métricas y listados operativos.

#### Scenario: Active order appears in its table group
- **WHEN** existe un pedido activo asociado a una sesión activa
- **THEN** aparece una sola vez dentro de la tarjeta de su mesa o grupo con cliente, platos y estados

#### Scenario: Orphan or closed-session order is excluded
- **WHEN** un pedido no tiene una sesión activa con mesa válida
- **THEN** no aparece en Resumen General ni en el listado operativo de mesas

#### Scenario: Grouped session is rendered once
- **WHEN** una sesión ocupa varias mesas agrupadas
- **THEN** los pedidos se muestran en una sola tarjeta del grupo que identifica todas sus mesas
