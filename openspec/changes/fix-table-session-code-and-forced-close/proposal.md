## Why

Después de que un cliente escanea el QR, el código de sesión se persiste pero no se muestra en Operación y Reservas. Además, el panel administrativo produce solicitudes de notificaciones no autorizadas y el cierre forzado puede terminar en un error interno no diagnosticable, lo que interrumpe operaciones de sala críticas.

## What Changes

- Mostrar el código de sesión vigente en cada mesa ocupada dentro de Operación y Reservas, tanto para sesiones creadas por QR como por personal autorizado.
- Asegurar que los contratos de apertura y regeneración comuniquen el código de sesión real solo a personal autorizado, sin exponerlo en la respuesta pública del QR.
- Evitar solicitudes de notificaciones de mesero desde vistas administrativas y conservar las notificaciones para sus destinatarios autorizados.
- Hacer que el cierre forzado valide y procese los platos pendientes de forma consistente, dejando la mesa y auditoría en un estado íntegro y devolviendo un error accionable cuando no pueda completarse.
- Añadir cobertura de pruebas para el flujo QR, la proyección operativa, permisos de notificaciones y cierre forzado.

## Capabilities

### New Capabilities

- Ninguna.

### Modified Capabilities

- `admin-table-operations-and-reservations`: mostrar códigos de sesión autorizados, evitar fallos de notificaciones en la vista administrativa y hacer fiable el cierre forzado.

## Impact

- Rutas de QR, operaciones de mesa, proyección administrativa y notificaciones de mesa.
- Paneles Operación y Reservas, y Salón y Mesas.
- Lógica transaccional de sesiones, pedidos, tablas y eventos de auditoría.
- Pruebas de rutas y flujos de operación de mesas.
